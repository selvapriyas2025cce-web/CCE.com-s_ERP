import { createHmac, timingSafeEqual } from 'node:crypto';

const exotelHost = () => {
  const host = process.env.EXOTEL_SUBDOMAIN || 'api.exotel.com';
  if (!['api.exotel.com', 'api.in.exotel.com'].includes(host)) {
    throw new TelephonyError('EXOTEL_SUBDOMAIN must be api.exotel.com or api.in.exotel.com', 503);
  }
  return host;
};

export class TelephonyError extends Error {
  constructor(message, statusCode = 502) {
    super(message);
    this.name = 'TelephonyError';
    this.statusCode = statusCode;
  }
}

export function normalizeE164(value) {
  const number = String(value || '').replace(/[^\d+]/g, '');
  if (!/^\+[1-9]\d{7,14}$/.test(number)) {
    throw new TelephonyError('Phone numbers must use E.164 format, for example +14155550123', 400);
  }
  return number;
}

export function providerReadiness(provider) {
  const publicUrl = Boolean(process.env.API_PUBLIC_URL);
  if (provider === 'exotel') {
    return {
      provider,
      credentialsConfigured: Boolean(process.env.EXOTEL_API_KEY && process.env.EXOTEL_API_TOKEN && process.env.EXOTEL_ACCOUNT_SID),
      webhooksConfigured: Boolean(publicUrl && process.env.EXOTEL_WEBHOOK_TOKEN && process.env.EXOTEL_WEBHOOK_ALLOWED_IPS),
      recordingConfigured: Boolean(process.env.AWS_REGION && process.env.S3_RECORDINGS_BUCKET)
    };
  }
  if (provider === 'plivo') {
    return {
      provider,
      credentialsConfigured: Boolean(process.env.PLIVO_AUTH_ID && process.env.PLIVO_AUTH_TOKEN),
      webhooksConfigured: publicUrl,
      recordingConfigured: Boolean(process.env.AWS_REGION && process.env.S3_RECORDINGS_BUCKET)
    };
  }
  return { provider, credentialsConfigured: false, webhooksConfigured: false, recordingConfigured: false };
}

function publicWebhookUrl(provider, event, callId) {
  const base = process.env.API_PUBLIC_URL;
  if (!base) throw new TelephonyError('API_PUBLIC_URL is required for telephony webhooks', 503);
  let origin;
  try {
    origin = new URL(base);
  } catch {
    throw new TelephonyError('API_PUBLIC_URL must be a valid public URL', 503);
  }
  if (origin.protocol !== 'https:' && process.env.NODE_ENV === 'production') {
    throw new TelephonyError('Telephony webhooks require HTTPS in production', 503);
  }
  if (origin.pathname !== '/' || origin.search || origin.hash) {
    throw new TelephonyError('API_PUBLIC_URL must contain only the public API origin', 503);
  }
  const url = new URL(`/api/webhooks/${provider}/${event}`, origin);
  if (callId) url.searchParams.set('callId', String(callId));
  if (provider === 'exotel') {
    if (!process.env.EXOTEL_WEBHOOK_TOKEN) throw new TelephonyError('EXOTEL_WEBHOOK_TOKEN is not configured', 503);
    url.searchParams.set('token', process.env.EXOTEL_WEBHOOK_TOKEN);
  }
  return url.toString();
}

function requireCredentials(provider) {
  if (provider === 'exotel') {
    const { EXOTEL_API_KEY, EXOTEL_API_TOKEN, EXOTEL_ACCOUNT_SID } = process.env;
    if (!EXOTEL_API_KEY || !EXOTEL_API_TOKEN || !EXOTEL_ACCOUNT_SID) {
      throw new TelephonyError('Exotel credentials are not configured on the backend', 503);
    }
    return { key: EXOTEL_API_KEY, token: EXOTEL_API_TOKEN, accountSid: EXOTEL_ACCOUNT_SID };
  }
  if (provider === 'plivo') {
    const { PLIVO_AUTH_ID, PLIVO_AUTH_TOKEN } = process.env;
    if (!PLIVO_AUTH_ID || !PLIVO_AUTH_TOKEN) {
      throw new TelephonyError('Plivo credentials are not configured on the backend', 503);
    }
    return { authId: PLIVO_AUTH_ID, authToken: PLIVO_AUTH_TOKEN };
  }
  throw new TelephonyError('Select Exotel or Plivo before placing a call', 503);
}

function basicAuthorization(username, password) {
  return `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
}

async function providerResponse(response, provider) {
  const text = await response.text();
  let body = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new TelephonyError(`${provider} returned an invalid response`);
  }
  if (!response.ok) {
    const message = body?.RestException?.Message || body?.error || body?.message;
    throw new TelephonyError(message ? `${provider} rejected the call: ${String(message).slice(0, 240)}` : `${provider} call request failed (${response.status})`);
  }
  return body;
}

export async function startProviderCall({ config, call, employee, phone, fetchImpl = fetch }) {
  const provider = config?.provider;
  const credentials = requireCredentials(provider);
  if (config.recordingEnabled && (!process.env.AWS_REGION || !process.env.S3_RECORDINGS_BUCKET)) {
    throw new TelephonyError('Configure AWS_REGION and S3_RECORDINGS_BUCKET before placing recorded calls', 503);
  }
  const destination = normalizeE164(phone);
  const agentNumber = normalizeE164(employee?.phone);
  const callerId = normalizeE164(config.outgoingNumber);

  if (provider === 'exotel') {
    const statusCallback = publicWebhookUrl('exotel', 'status', call._id);
    const body = new URLSearchParams({
      From: agentNumber,
      To: destination,
      CallerId: callerId,
      CallType: 'trans',
      Record: config.recordingEnabled ? 'true' : 'false',
      StatusCallback: statusCallback,
      StatusCallbackEvents: 'answered terminal',
      StatusCallbackContentType: 'application/json',
      CustomField: String(call._id)
    });
    const url = `https://${exotelHost()}/v1/Accounts/${encodeURIComponent(credentials.accountSid)}/Calls/connect`;
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: basicAuthorization(credentials.key, credentials.token),
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body,
      signal: AbortSignal.timeout(20000)
    });
    const result = await providerResponse(response, 'Exotel');
    const sid = result?.Call?.Sid;
    if (!sid) throw new TelephonyError('Exotel accepted no call identifier');
    call.provider = 'exotel';
    call.providerCallId = String(sid);
    call.providerStatus = String(result.Call.Status || 'queued');
    await call.save();
    return call;
  }

  const answerUrl = publicWebhookUrl('plivo', 'answer', call._id);
  const callbackUrl = publicWebhookUrl('plivo', 'status', call._id);
  const body = new URLSearchParams({
    from: callerId,
    to: agentNumber,
    answer_url: answerUrl,
    answer_method: 'POST',
    ring_url: callbackUrl,
    ring_method: 'POST',
    hangup_url: callbackUrl,
    hangup_method: 'POST'
  });
  const url = `https://api.plivo.com/v1/Account/${encodeURIComponent(credentials.authId)}/Call/`;
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: basicAuthorization(credentials.authId, credentials.authToken),
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body,
    signal: AbortSignal.timeout(20000)
  });
  const result = await providerResponse(response, 'Plivo');
  if (!result.request_uuid) throw new TelephonyError('Plivo accepted no request identifier');
  call.provider = 'plivo';
  call.providerRequestId = String(result.request_uuid);
  call.providerStatus = 'call fired';
  await call.save();
  return call;
}

export async function endProviderCall({ call, fetchImpl = fetch }) {
  const credentials = requireCredentials(call.provider);
  if (call.provider === 'exotel') {
    if (!call.providerCallId) throw new TelephonyError('Exotel has not returned a call identifier yet', 409);
    const accountPath = `/v1/Accounts/${encodeURIComponent(credentials.accountSid)}/Calls/${encodeURIComponent(call.providerCallId)}`;
    const headers = {
      Authorization: basicAuthorization(credentials.key, credentials.token),
      'Content-Type': 'application/x-www-form-urlencoded'
    };
    const activeResponse = await fetchImpl(`https://${exotelHost()}${accountPath}/ActiveLegs`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(15000)
    });
    const activeResult = await providerResponse(activeResponse, 'Exotel');
    const legs = activeResult.ActiveLegs || activeResult.Legs || activeResult.Call?.ActiveLegs || [];
    const legList = Array.isArray(legs) ? legs : Array.isArray(legs.ActiveLeg) ? legs.ActiveLeg : Object.values(legs || {}).flat();
    const legIds = legList.map((leg) => typeof leg === 'string' ? leg : leg?.Sid || leg?.LegSid || leg?.Id).filter(Boolean);
    if (!legIds.length) throw new TelephonyError('Exotel returned no active call legs to hang up', 409);
    for (const legId of legIds) {
      const response = await fetchImpl(`https://${exotelHost()}${accountPath}/Legs/${encodeURIComponent(String(legId))}`, {
        method: 'PUT',
        headers,
        body: new URLSearchParams({ Action: 'hangup' }),
        signal: AbortSignal.timeout(15000)
      });
      await providerResponse(response, 'Exotel');
    }
    return;
  }
  if (!call.providerCallId) throw new TelephonyError('Plivo has not returned a call identifier yet', 409);
  const url = `https://api.plivo.com/v1/Account/${encodeURIComponent(credentials.authId)}/Call/${encodeURIComponent(call.providerCallId)}/`;
  const response = await fetchImpl(url, {
    method: 'DELETE',
    headers: { Authorization: basicAuthorization(credentials.authId, credentials.authToken) },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok && response.status !== 204) {
    await providerResponse(response, 'Plivo');
  }
}

export function validatePlivoSignature({ url, method, nonce, authToken, signature, params = {} }) {
  if (!url || !nonce || !authToken || !signature) return false;
  const sortedParams = Object.keys(params).sort().map((key) => `${key}${String(params[key])}`).join('');
  const message = `${url}.${sortedParams}.${nonce}`;
  const expected = createHmac('sha256', authToken).update(message).digest();
  return String(signature).split(',').some((candidate) => {
    let supplied;
    try {
      supplied = Buffer.from(candidate.trim(), 'base64');
    } catch {
      return false;
    }
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  });
}

export function escapeXml(value) {
  return String(value).replace(/[<>&'"]/g, (character) => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;'
  })[character]);
}
