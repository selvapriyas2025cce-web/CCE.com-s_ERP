import { CallRecording, Call } from '../models/index.js';
import { RecordingStorageError, storeProviderRecording } from './recordingStorage.js';

let workerStarted = false;
const MAX_ATTEMPTS = 5;

export async function enqueueCallRecording({ call, provider, providerRecordingId, sourceUrl, durationSeconds }) {
  let recording = await CallRecording.findOne({ call: call._id }).select('+providerRecordingUrl');
  if (recording?.status === 'ready' || recording?.status === 'uploading') return recording;
  if (recording?.status === 'pending' && recording.providerRecordingUrl === sourceUrl) return recording;
  const fields = {
    provider,
    providerRecordingId,
    providerRecordingUrl: sourceUrl,
    durationSeconds: Number.isFinite(Number(durationSeconds)) ? Number(durationSeconds) : call.durationSeconds,
    status: 'pending',
    lastError: undefined,
    processingStartedAt: undefined
  };
  if (recording) {
    Object.assign(recording, fields);
    recording.attempts = 0;
    await recording.save();
    return recording;
  }
  try {
    return await CallRecording.create({
      call: call._id,
      branch: call.branch,
      employee: call.employee,
      ...fields
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
    recording = await CallRecording.findOne({ call: call._id }).select('+providerRecordingUrl');
    if (!recording) throw error;
    return recording;
  }
}

async function processNextRecording() {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - 10 * 60 * 1000);
  const recording = await CallRecording.findOneAndUpdate(
    {
      $or: [
        { status: 'pending' },
        { status: 'uploading', processingStartedAt: { $lt: staleBefore } }
      ],
      providerRecordingUrl: { $type: 'string', $ne: '' }
    },
    { $set: { status: 'uploading', processingStartedAt: now }, $inc: { attempts: 1 } },
    { new: true, sort: { createdAt: 1 } }
  ).select('+providerRecordingUrl +storageKey');
  if (!recording) return false;

  const call = await Call.findById(recording.call).select('branch employee');
  try {
    if (!call) throw new RecordingStorageError('Call record is missing');
    const stored = await storeProviderRecording({
      provider: recording.provider,
      sourceUrl: recording.providerRecordingUrl,
      call: { _id: recording.call, branch: call.branch, employee: call.employee }
    });
    recording.storageKey = stored.key;
    recording.recordingUrl = stored.uri;
    recording.contentType = stored.contentType;
    recording.providerRecordingUrl = undefined;
    recording.lastError = undefined;
    recording.status = 'ready';
  } catch (error) {
    recording.lastError = error instanceof RecordingStorageError ? error.message : 'Recording storage failed';
    recording.status = recording.attempts >= MAX_ATTEMPTS ? 'failed' : 'pending';
    console.error('Recording storage attempt failed', { recordingId: String(recording._id), errorName: error.name });
  } finally {
    recording.processingStartedAt = undefined;
    await recording.save();
  }
  return true;
}

export function startRecordingWorker() {
  if (workerStarted) return;
  workerStarted = true;
  const poll = async () => {
    try {
      const processed = await processNextRecording();
      if (processed) {
        setImmediate(poll);
        return;
      }
    } catch (error) {
      console.error('Recording worker failed', { errorName: error.name });
    }
    const timer = setTimeout(poll, 5000);
    timer.unref();
  };
  void poll();
}
