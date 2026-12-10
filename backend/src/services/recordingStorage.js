import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

let client;

export class RecordingStorageError extends Error {
  constructor(message, statusCode = 503) {
    super(message);
    this.name = 'RecordingStorageError';
    this.statusCode = statusCode;
  }
}

function getS3Config() {
  const bucket = process.env.S3_RECORDINGS_BUCKET;
  const region = process.env.AWS_REGION;
  if (!bucket || !region) throw new RecordingStorageError('AWS_REGION and S3_RECORDINGS_BUCKET must be configured');
  if (!client) client = new S3Client({ region });
  return { bucket, region, client };
}

function validateProviderUrl(provider, source) {
  let url;
  try {
    url = new URL(source);
  } catch {
    throw new RecordingStorageError('Provider returned an invalid recording URL');
  }
  const hostname = url.hostname.toLowerCase();
  const isS3Host = hostname === 's3.amazonaws.com' || /^s3[.-][a-z0-9-]+\.amazonaws\.com$/.test(hostname);
  const allowed = provider === 'exotel'
    ? isS3Host || hostname === 'media.exotel.com'
    : isS3Host || hostname === 'media.plivo.com';
  if (!allowed || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    throw new RecordingStorageError('Provider recording URL host is not allowed');
  }
  url.protocol = 'https:';
  url.username = '';
  url.password = '';
  return url;
}

async function fetchRecording(provider, sourceUrl) {
  const maxBytes = Number(process.env.MAX_RECORDING_BYTES || 52428800);
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new RecordingStorageError('MAX_RECORDING_BYTES must be a positive integer');

  let url = validateProviderUrl(provider, sourceUrl);
  for (let redirects = 0; redirects <= 2; redirects++) {
    const headers = {};
    if (provider === 'plivo' && process.env.PLIVO_RECORDING_HTTP_AUTH === 'true') {
      if (!process.env.PLIVO_AUTH_ID || !process.env.PLIVO_AUTH_TOKEN) {
        throw new RecordingStorageError('Plivo recording authentication is not configured');
      }
      headers.Authorization = `Basic ${Buffer.from(`${process.env.PLIVO_AUTH_ID}:${process.env.PLIVO_AUTH_TOKEN}`).toString('base64')}`;
    }

    let response;
    try {
      response = await fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(60000) });
    } catch (error) {
      throw new RecordingStorageError(`Provider recording download failed: ${error.name}`);
    }
    if (response.status >= 300 && response.status < 400) {
      if (redirects === 2 || !response.headers.get('location')) throw new RecordingStorageError('Provider recording redirected too many times');
      url = validateProviderUrl(provider, new URL(response.headers.get('location'), url).toString());
      continue;
    }
    if (!response.ok || !response.body) throw new RecordingStorageError(`Provider recording download failed (${response.status})`);
    const expectedLength = Number(response.headers.get('content-length') || 0);
    if (expectedLength > maxBytes) throw new RecordingStorageError('Provider recording exceeds the configured size limit');

    const chunks = [];
    let totalBytes = 0;
    const reader = response.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel();
          throw new RecordingStorageError('Provider recording exceeds the configured size limit');
        }
        chunks.push(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }
    const contentType = (response.headers.get('content-type') || '').split(';')[0].toLowerCase();
    const ext = url.pathname.toLowerCase().endsWith('.wav') ? 'wav' : 'mp3';
    const acceptedType = /^audio\/(mpeg|mp3|wav|x-wav|ogg)$/.test(contentType) || contentType === 'application/octet-stream';
    if (!acceptedType) throw new RecordingStorageError('Provider returned a non-audio recording');
    return {
      body: Buffer.concat(chunks, totalBytes),
      contentType: contentType.startsWith('audio/') ? contentType : ext === 'wav' ? 'audio/wav' : 'audio/mpeg',
      ext
    };
  }
  throw new RecordingStorageError('Provider recording could not be downloaded');
}

export async function storeProviderRecording({ provider, sourceUrl, call }) {
  const { bucket, region, client: s3 } = getS3Config();
  const recording = await fetchRecording(provider, sourceUrl);
  const branchId = call.branch ? String(call.branch) : 'unassigned';
  const key = `recordings/${branchId}/${call._id}.${recording.ext}`;
  await s3.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: recording.body,
    ContentLength: recording.body.length,
    ContentType: recording.contentType,
    ContentDisposition: 'inline',
    ServerSideEncryption: 'AES256',
    Metadata: { callid: String(call._id), employeeid: call.employee ? String(call.employee) : '' }
  }));
  return { key, uri: `s3://${bucket}/${key}`, contentType: recording.contentType, region };
}

export async function createRecordingUrl(recording, { download = false } = {}) {
  const { bucket, client: s3 } = getS3Config();
  if (!recording.storageKey || recording.status !== 'ready') {
    throw new RecordingStorageError('Recording is not available yet', 409);
  }
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: recording.storageKey,
    ResponseContentType: recording.contentType || 'audio/mpeg',
    ResponseContentDisposition: download ? 'attachment' : 'inline'
  });
  return getSignedUrl(s3, command, { expiresIn: 300 });
}
