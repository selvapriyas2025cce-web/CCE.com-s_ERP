import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  escapeXml,
  endProviderCall,
  normalizeE164,
  startProviderCall,
  validatePlivoSignature
} from '../src/services/telephony.js';

test('requires E.164 numbers before starting real calls', () => {
  assert.equal(normalizeE164('+14155550123'), '+14155550123');
  assert.throws(() => normalizeE164('4155550123'), /E\.164 format/);
});

test('rejects call attempts when provider credentials are absent without making a request', async () => {
  const previous = {
    EXOTEL_API_KEY: process.env.EXOTEL_API_KEY,
    EXOTEL_API_TOKEN: process.env.EXOTEL_API_TOKEN,
    EXOTEL_ACCOUNT_SID: process.env.EXOTEL_ACCOUNT_SID
  };
  delete process.env.EXOTEL_API_KEY;
  delete process.env.EXOTEL_API_TOKEN;
  delete process.env.EXOTEL_ACCOUNT_SID;
  let requested = false;
  try {
    await assert.rejects(
      startProviderCall({
        config: { provider: 'exotel', recordingEnabled: true },
        call: {},
        employee: { phone: '+14155550124' },
        phone: '+14155550123',
        fetchImpl: async () => { requested = true; }
      }),
      /credentials are not configured/
    );
    assert.equal(requested, false);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('requires private S3 storage for recorded calls before contacting a provider', async () => {
  const keys = ['EXOTEL_API_KEY', 'EXOTEL_API_TOKEN', 'EXOTEL_ACCOUNT_SID', 'AWS_REGION', 'S3_RECORDINGS_BUCKET'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.EXOTEL_API_KEY = 'test-key';
  process.env.EXOTEL_API_TOKEN = 'test-token';
  process.env.EXOTEL_ACCOUNT_SID = 'test-account';
  delete process.env.AWS_REGION;
  delete process.env.S3_RECORDINGS_BUCKET;
  let requested = false;
  try {
    await assert.rejects(
      startProviderCall({
        config: { provider: 'exotel', recordingEnabled: true },
        call: {},
        employee: { phone: '+14155550124' },
        phone: '+14155550123',
        fetchImpl: async () => { requested = true; }
      }),
      /Configure AWS_REGION and S3_RECORDINGS_BUCKET/
    );
    assert.equal(requested, false);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('hangs up each active Exotel leg through the documented leg action endpoint', async () => {
  const keys = ['EXOTEL_API_KEY', 'EXOTEL_API_TOKEN', 'EXOTEL_ACCOUNT_SID', 'EXOTEL_SUBDOMAIN'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.EXOTEL_API_KEY = 'test-key';
  process.env.EXOTEL_API_TOKEN = 'test-token';
  process.env.EXOTEL_ACCOUNT_SID = 'test-account';
  process.env.EXOTEL_SUBDOMAIN = 'api.exotel.com';
  const requests = [];
  try {
    await endProviderCall({
      call: { provider: 'exotel', providerCallId: 'parent-call' },
      fetchImpl: async (url, options) => {
        requests.push({ url, options });
        return requests.length === 1
          ? new Response(JSON.stringify({ ActiveLegs: [{ Sid: 'leg-one' }, { Sid: 'leg-two' }] }), { status: 200 })
          : new Response('', { status: 200 });
      }
    });
    assert.equal(requests.length, 3);
    assert.equal(requests[0].options.method, 'GET');
    assert.match(requests[0].url, /Calls\/parent-call\/ActiveLegs$/);
    assert.match(requests[1].url, /Calls\/parent-call\/Legs\/leg-one$/);
    assert.match(requests[2].url, /Calls\/parent-call\/Legs\/leg-two$/);
    assert.equal(new URLSearchParams(requests[1].options.body).get('Action'), 'hangup');
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('validates Plivo V3 signatures over URL, sorted parameters, and nonce', () => {
  const url = 'https://api.example.com/api/webhooks/plivo/status?callId=abc';
  const nonce = 'one-time-nonce';
  const authToken = 'test-auth-token';
  const params = { To: '+14155550123', CallUUID: 'provider-call-id', From: '+14155550124' };
  const sortedParams = Object.keys(params).sort().map((key) => `${key}${params[key]}`).join('');
  const signature = createHmac('sha256', authToken)
    .update(`${url}.${sortedParams}.${nonce}`)
    .digest('base64');

  assert.equal(validatePlivoSignature({ url, method: 'POST', nonce, authToken, signature, params }), true);
  assert.equal(validatePlivoSignature({ url, method: 'POST', nonce, authToken, signature, params: { ...params, To: '+14155550000' } }), false);
});

test('escapes XML values inserted into Plivo responses', () => {
  assert.equal(escapeXml(`<number a="&">'`), '&lt;number a=&quot;&amp;&quot;&gt;&apos;');
});
