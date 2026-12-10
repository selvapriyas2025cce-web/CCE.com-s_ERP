import { timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { Call, CallRecording, Customer, Lead, Notification, User } from '../models/index.js';
import { enqueueCallRecording } from '../services/recordingWorker.js';
import { escapeXml, validatePlivoSignature } from '../services/telephony.js';

const router = Router();
const terminalStatuses = new Set(['completed', 'failed', 'missed', 'rejected']);

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

function verifyExotelRequest(req) {
  const secret = process.env.EXOTEL_WEBHOOK_TOKEN;
  const allowedIps = String(process.env.EXOTEL_WEBHOOK_ALLOWED_IPS || '').split(',').map((ip) => ip.trim()).filter(Boolean);
  const requestIp = String(req.ip || req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  return Boolean(secret && allowedIps.length && safeEqual(req.query.token, secret) && allowedIps.includes(requestIp));
}

function verifyPlivoRequest(req) {
  const authToken = process.env.PLIVO_AUTH_TOKEN;
  const base = process.env.API_PUBLIC_URL;
  if (!authToken || !base) return false;
  let url;
  try {
    url = new URL(req.originalUrl, base).toString();
  } catch {
    return false;
  }
  return validatePlivoSignature({
    method: req.method,
    url,
    nonce: req.get('X-Plivo-Signature-V3-Nonce'),
    authToken,
    signature: req.get('X-Plivo-Signature-V3'),
    params: req.method === 'POST' ? req.body : {}
  });
}

function e164Candidates(value) {
  const raw = String(value || '').trim();
  const digits = raw.replace(/\D/g, '');
  return [...new Set([raw, digits, `+${digits}`].filter(Boolean))];
}

async function findInboundContext(fromNumber) {
  const customer = await Customer.findOne({ phone: { $in: e164Candidates(fromNumber) } });
  const lead = customer ? await Lead.findOne({ customer: customer._id }).sort({ updatedAt: -1 }) : null;
  let employee = lead?.assignedTo ? await User.findOne({ _id: lead.assignedTo, branch: lead.branch, role: 'employee', active: true }) : null;
  if ((!employee || !employee.phone) && process.env.INBOUND_DEFAULT_USER_ID) {
    const fallback = await User.findOne({ _id: process.env.INBOUND_DEFAULT_USER_ID, role: 'employee', active: true });
    const contextBranch = lead?.branch || customer?.branch;
    if (fallback?.phone && (!contextBranch || String(fallback.branch) === String(contextBranch))) employee = fallback;
  }
  const branch = lead?.branch || customer?.branch || employee?.branch;
  return { customer, lead, employee, branch };
}

function applyStatus(call, status, rawStatus, body) {
  if (!status) return false;
  if (terminalStatuses.has(call.status) && !terminalStatuses.has(status)) return false;
  if (call.status === 'answered' && status === 'ringing') return false;
  const changed = call.status !== status;
  call.status = status;
  if (rawStatus) call.providerStatus = String(rawStatus).slice(0, 100);
  const answerTime = body.AnswerTime || body.AnsweredAt || body.answer_time || body.SessionStart;
  if (status === 'answered' && !call.connectedAt) call.connectedAt = answerTime ? new Date(answerTime) : new Date();
  const endTime = body.EndTime || body.end_time || body.DateUpdated;
  if (terminalStatuses.has(status)) call.endedAt = endTime ? new Date(endTime) : new Date();
  const duration = Number(body.ConversationDuration ?? body.Duration ?? body.CallDuration ?? body.call_duration ?? body.DialBLegDuration);
  if (Number.isFinite(duration) && duration >= 0) call.durationSeconds = Math.floor(duration);
  else if (call.connectedAt && call.endedAt) call.durationSeconds = Math.max(0, Math.floor((call.endedAt - call.connectedAt) / 1000));
  return changed;
}

function statusFromExotel(body) {
  const raw = String(body.Status || body.CallStatus || '').toLowerCase();
  if (body.EventType === 'answered' || raw === 'answered') return 'answered';
  if (['queued', 'in-progress', 'initiated'].includes(raw)) return raw === 'queued' ? 'ringing' : 'initiated';
  if (raw === 'completed') return 'completed';
  if (['busy', 'no-answer', 'failed', 'canceled', 'cancelled'].includes(raw)) return 'failed';
  return undefined;
}

function statusFromPlivo(body) {
  const raw = String(body.CallStatus || body.DialStatus || body.Event || '').toLowerCase();
  if (raw === 'ringing' || raw === 'ring') return 'ringing';
  if (raw === 'in-progress' || raw === 'answered' || raw === 'startapp') return 'answered';
  if (raw === 'completed' || raw === 'hangup') return 'completed';
  if (['busy', 'no-answer', 'failed', 'timeout', 'cancelled', 'canceled'].includes(raw)) return 'failed';
  return undefined;
}

async function findCall(provider, req, providerCallId) {
  const localId = String(req.query.callId || req.body.callId || '');
  if (/^[a-f\d]{24}$/i.test(localId)) {
    const localCall = await Call.findOne({ _id: localId, provider });
    if (localCall) return localCall;
  }
  if (providerCallId) {
    return Call.findOne({
      provider,
      $or: [{ providerCallId }, { providerLegIds: providerCallId }]
    });
  }
  return null;
}

async function saveInboundCall({ provider, providerCallId, from, to }) {
  if (!providerCallId) throw Object.assign(new Error('Provider call ID is required'), { statusCode: 400 });
  const { customer, lead, employee, branch } = await findInboundContext(from);
  const update = {
    direction: 'incoming',
    status: employee?.phone ? 'ringing' : 'failed',
    provider,
    providerCallId: String(providerCallId),
    providerStatus: employee?.phone ? 'ringing' : 'no available agent',
    from: String(from || ''),
    to: String(to || ''),
    employee: employee?._id,
    branch,
    lead: lead?._id,
    customer: customer?._id,
    startedAt: new Date(),
    initiatedAt: new Date()
  };
  let call;
  try {
    call = await Call.findOneAndUpdate(
      { provider, providerCallId: String(providerCallId) },
      { $setOnInsert: update },
      { upsert: true, new: true, runValidators: true }
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    call = await Call.findOne({ provider, providerCallId: String(providerCallId) });
    if (!call) throw error;
  }
  return { call, employee, customer, lead, branch };
}

async function storeCallStatus(provider, req, providerCallId, status, rawStatus) {
  let call = await findCall(provider, req, providerCallId);
  if (!call && String(req.body.Direction || req.body.direction || '').toLowerCase().includes('inbound')) {
    const inbound = await saveInboundCall({
      provider,
      providerCallId,
      from: req.body.From || req.body.from || req.body.from_number,
      to: req.body.To || req.body.to || req.body.to_number
    });
    call = inbound.call;
  }
  if (!call) return null;
  const changed = applyStatus(call, status, rawStatus, req.body);
  if (providerCallId && String(call.providerCallId || '') !== String(providerCallId)) {
    call.providerCallId = String(providerCallId);
  }
  if (providerCallId && !call.providerLegIds.includes(String(providerCallId))) call.providerLegIds.push(String(providerCallId));
  if (changed || providerCallId) await call.save();
  if (changed) {
    const event = terminalStatuses.has(call.status) ? 'call:ended' : 'call:update';
    global.io?.to(String(call.employee)).emit(event, call);
  }
  return call;
}

async function recordRecording(call, provider, body) {
  const sourceUrl = body.RecordingUrl || body.RecordUrl || body.recording_url || body.record_url;
  if (!sourceUrl) {
    if (terminalStatuses.has(call.status) && !await CallRecording.exists({ call: call._id })) {
      try {
        await CallRecording.create({
          call: call._id,
          branch: call.branch,
          employee: call.employee,
          provider,
          durationSeconds: call.durationSeconds,
          status: 'failed',
          lastError: 'Provider did not supply a recording URL'
        });
      } catch (error) {
        if (error.code !== 11000) throw error;
      }
    }
    return;
  }
  const durationSeconds = body.RecordingDuration !== undefined
    ? body.RecordingDuration
    : body.RecordingDurationMs !== undefined
      ? Number(body.RecordingDurationMs) / 1000
      : body.recording_duration_ms !== undefined
        ? Number(body.recording_duration_ms) / 1000
        : undefined;
  const parsedDuration = Number(durationSeconds);
  await enqueueCallRecording({
    call,
    provider,
    providerRecordingId: body.RecordingID || body.RecordingSid || body.recording_id,
    sourceUrl: String(sourceUrl),
    durationSeconds: Number.isFinite(parsedDuration) && parsedDuration >= 0 ? parsedDuration : call.durationSeconds
  });
}

router.post('/exotel/status', async (req, res, next) => {
  try {
    if (!verifyExotelRequest(req)) return res.status(403).send('Webhook authentication failed');
    const sid = String(req.body.CallSid || req.body.Sid || '');
    if (!sid) return res.status(400).send('CallSid is required');
    const call = await storeCallStatus('exotel', req, sid, statusFromExotel(req.body), req.body.Status || req.body.CallStatus);
    if (!call) return res.status(404).send('Call not found');
    await recordRecording(call, 'exotel', req.body);
    res.sendStatus(200);
  } catch (error) { next(error); }
});

router.post('/exotel/incoming', async (req, res, next) => {
  try {
    if (!verifyExotelRequest(req)) return res.status(403).send('Webhook authentication failed');
    const sid = String(req.body.CallSid || req.body.Sid || '');
    if (!sid) return res.status(400).send('CallSid is required');
    const inbound = await saveInboundCall({
      provider: 'exotel',
      providerCallId: sid,
      from: req.body.From || req.body.from,
      to: req.body.To || req.body.to
    });
    if (inbound.employee?._id) {
      const notification = await Notification.create({
        user: inbound.employee._id,
        type: 'incoming_call',
        message: `Incoming call from ${inbound.customer?.name || inbound.call.from}`,
        data: { callId: inbound.call._id }
      });
      global.io?.to(String(inbound.employee._id)).emit('notification', notification);
      global.io?.to(String(inbound.employee._id)).emit('incoming_call', inbound.call);
    }
    res.sendStatus(200);
  } catch (error) { next(error); }
});

router.post('/plivo/answer', async (req, res, next) => {
  try {
    if (!verifyPlivoRequest(req)) return res.status(403).send('Webhook authentication failed');
    const callId = String(req.query.callId || '');
    const call = /^[a-f\d]{24}$/i.test(callId) ? await Call.findOne({ _id: callId, provider: 'plivo' }) : null;
    if (!call) return res.status(404).send('Call not found');
    call.status = 'answered';
    call.connectedAt = call.connectedAt || new Date();
    if (req.body.CallUUID) {
      call.providerCallId = call.providerCallId || String(req.body.CallUUID);
      if (!call.providerLegIds.includes(String(req.body.CallUUID))) call.providerLegIds.push(String(req.body.CallUUID));
    }
    await call.save();
    global.io?.to(String(call.employee)).emit('call:update', call);

    const callback = new URL(`/api/webhooks/plivo/status?callId=${encodeURIComponent(callId)}`, process.env.API_PUBLIC_URL).toString();
    const recording = new URL(`/api/webhooks/plivo/recording?callId=${encodeURIComponent(callId)}`, process.env.API_PUBLIC_URL).toString();
    const xml = `<Response>${process.env.S3_RECORDINGS_BUCKET ? `<Record recordSession="true" callbackUrl="${escapeXml(recording)}" callbackMethod="POST" recordChannelType="stereo"/>` : ''}<Dial callerId="${escapeXml(call.from || '')}" callbackUrl="${escapeXml(callback)}" callbackMethod="POST" action="${escapeXml(callback)}" method="POST"><Number>${escapeXml(call.to || '')}</Number></Dial></Response>`;
    res.type('text/xml').send(xml);
  } catch (error) { next(error); }
});

router.post('/plivo/incoming', async (req, res, next) => {
  try {
    if (!verifyPlivoRequest(req)) return res.status(403).send('Webhook authentication failed');
    const inbound = await saveInboundCall({
      provider: 'plivo',
      providerCallId: String(req.body.CallUUID || ''),
      from: req.body.From,
      to: req.body.To
    });
    if (!process.env.AWS_REGION || !process.env.S3_RECORDINGS_BUCKET) {
      inbound.call.status = 'failed';
      inbound.call.providerStatus = 'recording storage unavailable';
      await inbound.call.save();
      return res.type('text/xml').send('<Response><Speak>Call recording is unavailable. Please try again later.</Speak><Hangup/></Response>');
    }
    if (!inbound.employee?.phone) {
      inbound.call.status = 'failed';
      await inbound.call.save();
      return res.type('text/xml').send('<Response><Speak>No agent is available to take your call.</Speak><Hangup/></Response>');
    }
    const callId = String(inbound.call._id);
    const callback = new URL(`/api/webhooks/plivo/status?callId=${encodeURIComponent(callId)}`, process.env.API_PUBLIC_URL).toString();
    const recording = new URL(`/api/webhooks/plivo/recording?callId=${encodeURIComponent(callId)}`, process.env.API_PUBLIC_URL).toString();
    const record = process.env.S3_RECORDINGS_BUCKET
      ? `<Record recordSession="true" callbackUrl="${escapeXml(recording)}" callbackMethod="POST" recordChannelType="stereo"/>`
      : '';
    const xml = `<Response>${record}<Dial callerId="${escapeXml(inbound.call.to || '')}" callbackUrl="${escapeXml(callback)}" callbackMethod="POST" action="${escapeXml(callback)}" method="POST"><Number>${escapeXml(inbound.employee.phone)}</Number></Dial></Response>`;
    if (inbound.employee._id) {
      const notification = await Notification.create({
        user: inbound.employee._id,
        type: 'incoming_call',
        message: `Incoming call from ${inbound.customer?.name || inbound.call.from}`,
        data: { callId: inbound.call._id }
      });
      global.io?.to(String(inbound.employee._id)).emit('notification', notification);
      global.io?.to(String(inbound.employee._id)).emit('incoming_call', inbound.call);
    }
    res.type('text/xml').send(xml);
  } catch (error) { next(error); }
});

router.post('/plivo/status', async (req, res, next) => {
  try {
    if (!verifyPlivoRequest(req)) return res.status(403).send('Webhook authentication failed');
    const providerCallId = String(req.body.CallUUID || req.body.DialBLegUUID || '');
    const call = await storeCallStatus('plivo', req, providerCallId, statusFromPlivo(req.body), req.body.CallStatus || req.body.DialStatus || req.body.Event);
    if (!call) return res.status(404).send('Call not found');
    await recordRecording(call, 'plivo', req.body);
    res.sendStatus(200);
  } catch (error) { next(error); }
});

router.post('/plivo/recording', async (req, res, next) => {
  try {
    if (!verifyPlivoRequest(req)) return res.status(403).send('Webhook authentication failed');
    const callId = String(req.query.callId || '');
    const call = /^[a-f\d]{24}$/i.test(callId) ? await Call.findOne({ _id: callId, provider: 'plivo' }) : null;
    if (!call) return res.status(404).send('Call not found');
    await recordRecording(call, 'plivo', req.body);
    res.sendStatus(200);
  } catch (error) { next(error); }
});

export default router;
