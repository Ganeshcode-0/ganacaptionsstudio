'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');

const { createBackendApp } = require('../../backend/src/app');
const { createProviderRegistry } = require('../../backend/src/providers/provider-registry');
const { InMemoryEntitlementStore, EntitlementService } = require('../../backend/src/billing/entitlement-service');
const { GanaApiClient } = require('../../js/api-client');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function signHs256(payload, secret) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function makeWavBuffer(durationSec = 1) {
  const dataBytes = Math.max(3200, Math.floor(durationSec * 32000));
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  return buf;
}

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload)
  };
}

async function startTestServer({ providerFetchImpl, configuredProviders, jwtSecret = 'test-secret-key' }) {
  const providerRegistry = createProviderRegistry({
    providers: configuredProviders,
    fetchImpl: providerFetchImpl,
    maxRetries: 0
  });
  const entitlementService = new EntitlementService(new InMemoryEntitlementStore());

  const app = createBackendApp({
    config: {
      mode: 'test',
      nodeEnv: 'test',
      ownerAdminEmail: 'ganacaptionsstudio@gmail.com',
      supabase: { jwtSecret },
      allowedFrontendOrigins: ['http://127.0.0.1']
    },
    providerRegistry,
    entitlementService
  });

  const server = http.createServer(app.handleRequest);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    entitlementService,
    close: () => new Promise(resolve => server.close(resolve))
  };
}

test('Transcription contract: every plan routes to ElevenLabs Scribe and rejects alternate ASR providers', async () => {
  const outboundCalls=[],jwtSecret='owner-test-secret',nowSec=Math.floor(Date.now()/1000);
  const ownerToken=signHs256({sub:'owner-1',email:'ganacaptionsstudio@gmail.com',email_verified:true,exp:nowSec+3600},jwtSecret);
  const customerToken=signHs256({sub:'user-2',email:'customer@example.com',email_verified:true,exp:nowSec+3600},jwtSecret);
  const server=await startTestServer({
    jwtSecret,
    configuredProviders:{groqApiKey:'groq-secret',deepgramApiKey:'dg-secret',chariotApiKey:'chariot-secret',cartesiaApiKey:'cartesia-secret',gnaniApiKey:'gnani-secret',geminiApiKey:'gemini-secret',elevenlabsApiKey:'elevenlabs-secret'},
    providerFetchImpl:async(url,init={})=>{
      const target=String(url),bodyStr=Buffer.isBuffer(init.body)?init.body.toString('utf8'):String(init.body||'');
      outboundCalls.push({url:target,bodyStr});
      assert.match(target,/api\.elevenlabs\.io\/v1\/speech-to-text/);
      assert.match(bodyStr,/scribe_v1/);
      return jsonResponse({text:'Hello from ElevenLabs',words:[
        {text:'Hello',type:'word',start:0,end:0.3},
        {text:'from',type:'word',start:0.3,end:0.6},
        {text:'ElevenLabs',type:'word',start:0.6,end:1.0}
      ]});
    }
  });
  try{
    const ownerCatRes=await fetch(`${server.baseUrl}/api/transcription-options`,{headers:{Authorization:`Bearer ${ownerToken}`}});
    assert.equal(ownerCatRes.status,200);
    const ownerCat=await ownerCatRes.json();
    assert.equal(ownerCat.ownerAdmin,true);
    assert.equal(ownerCat.providers.length,1);
    assert.equal(ownerCat.providers[0].id,'elevenlabs');
    assert.equal(ownerCat.providers[0].configured,true);
    assert.equal(ownerCat.providers[0].defaultModel,'scribe_v1');
    const custCat=await (await fetch(`${server.baseUrl}/api/transcription-options`,{headers:{Authorization:`Bearer ${customerToken}`} })).json();
    assert.equal(custCat.ownerAdmin,false);
    assert.deepEqual(custCat.providers,[]);
    const wav=makeWavBuffer(0.5);
    const customerAlt=await fetch(`${server.baseUrl}/api/transcribe?provider=groq&model=whisper-large-v3-turbo`,{method:'POST',headers:{Authorization:`Bearer ${customerToken}`,'Content-Type':'audio/wav'},body:wav});
    assert.equal(customerAlt.status,403);
    const unauthAlt=await fetch(`${server.baseUrl}/api/transcribe?provider=groq&model=whisper-large-v3`,{method:'POST',headers:{'Content-Type':'audio/wav'},body:wav});
    assert.equal(unauthAlt.status,401);
    const ownerAlt=await fetch(`${server.baseUrl}/api/transcribe?provider=chariot&model=chariot-1-asr-realtime`,{method:'POST',headers:{Authorization:`Bearer ${ownerToken}`,'Content-Type':'audio/wav'},body:wav});
    assert.equal(ownerAlt.status,403);
    const ownerAuto=await fetch(`${server.baseUrl}/api/transcribe?language=en`,{method:'POST',headers:{Authorization:`Bearer ${ownerToken}`,'Content-Type':'audio/wav'},body:wav});
    assert.equal(ownerAuto.status,200);
    const result=await ownerAuto.json();
    assert.equal(result.provider,'elevenlabs');
    assert.equal(result.model,'scribe_v1');
    assert.equal(result.timing_source,'asr_word');
    assert.equal(result.data.segments[0].text,'Hello from ElevenLabs');
    assert.deepEqual(result.data.segments[0].words.map(w=>w.word),['Hello','from','ElevenLabs']);
    assert.equal(outboundCalls.length,1);
    assert.ok(outboundCalls.every(call=>call.url.includes('api.elevenlabs.io')));

    const customerTrial = await fetch(`${server.baseUrl}/api/transcribe?language=en`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerToken}`, 'Content-Type': 'audio/wav' },
      body: makeWavBuffer(110)
    });
    assert.equal(customerTrial.status, 200);
    assert.deepEqual(await server.entitlementService.getTrialUsage('user-2'), {
      usedMinutes: 2, reservedMinutes: 0, remainingMinutes: 0
    });
    assert.equal((await server.entitlementService.getUserEntitlements('user-2')).usage.aiMinutesUsed, 0);

    const customerOverTrial = await fetch(`${server.baseUrl}/api/transcribe?language=en`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerToken}`, 'Content-Type': 'audio/wav' },
      body: makeWavBuffer(0.5)
    });
    assert.equal(customerOverTrial.status, 402);
    assert.equal(outboundCalls.length, 2, 'quota enforcement must stop the provider call after the trial is exhausted');
  }finally{await server.close();}
});

test('Transcription contract: ElevenLabs failures stop without falling back to configured alternatives', async () => {
  const jwtSecret='err-test-secret';
  const ownerToken=signHs256({sub:'owner-1',email:'ganacaptionsstudio@gmail.com',email_verified:true,exp:Math.floor(Date.now()/1000)+3600},jwtSecret);
  let mode='http401';const outbound=[];
  const server=await startTestServer({
    jwtSecret,
    configuredProviders:{elevenlabsApiKey:'el-key',deepgramApiKey:'dg-key',groqApiKey:'groq-key'},
    providerFetchImpl:async url=>{outbound.push(String(url));if(mode==='http401')return jsonResponse({detail:'Invalid ElevenLabs credentials'},401);return{ok:true,status:200,text:async()=>'NOT_JSON_RESPONSE'};}
  });
  try{
    const wav=makeWavBuffer(0.5);
    const errRes=await fetch(`${server.baseUrl}/api/transcribe`,{method:'POST',headers:{Authorization:`Bearer ${ownerToken}`,'Content-Type':'audio/wav'},body:wav});
    assert.equal(errRes.status,401);
    const errJson=await errRes.json();
    assert.equal(errJson.success,false);
    assert.equal(errJson.error.code,'PROVIDER_AUTH_FAILED');
    mode='malformed';
    const badRes=await fetch(`${server.baseUrl}/api/transcribe`,{method:'POST',headers:{Authorization:`Bearer ${ownerToken}`,'Content-Type':'audio/wav'},body:wav});
    assert.equal(badRes.status,502);
    const badJson=await badRes.json();
    assert.equal(badJson.success,false);
    assert.equal(badJson.error.code,'PROVIDER_MALFORMED_RESPONSE');
    assert.equal(outbound.length,2);
    assert.ok(outbound.every(url=>url.includes('api.elevenlabs.io')));
  }finally{await server.close();}
});

test('AuthManager + GanaApiClient refresh expired token and retry raw audio upload with refreshed bearer', async () => {
  const authSource = fs.readFileSync(path.join(__dirname, '../../js/auth.js'), 'utf8');
  const storageMap = new Map();
  const mockStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k)
  };
  const sandbox = {
    GANA_CONFIG: { supabaseUrl: 'https://example.supabase.co', supabasePublishableKey: 'anon-key' },
    localStorage: mockStorage,
    sessionStorage: mockStorage,
    URLSearchParams,
    TextEncoder,
    Buffer,
    console
  };
  const apiClient = new GanaApiClient({
    baseUrl: 'https://api.example.test',
    fetchImpl: async (url, init = {}) => {
      if (String(url).endsWith('/api/auth/refresh')) {
        return jsonResponse({
          success: true,
          data: { access_token: 'fresh-token-456', refresh_token: 'refresh-789' }
        });
      }
      if (String(url).includes('/api/transcribe')) {
        if (init.headers.Authorization === 'Bearer expired-token-123') {
          return jsonResponse({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Token expired' } }, 401);
        }
        assert.equal(init.headers.Authorization, 'Bearer fresh-token-456');
        return jsonResponse({ success: true, provider: 'elevenlabs', model: 'scribe_v1', data: { segments: [] } });
      }
      return jsonResponse({}, 404);
    }
  });
  sandbox.ganaApiClient = apiClient;
  vm.createContext(sandbox);
  vm.runInContext(authSource, sandbox);

  mockStorage.setItem('gana_auth_session_v1', JSON.stringify({
    accessToken: 'expired-token-123',
    refreshToken: 'refresh-123',
    user: { email: 'ganacaptionsstudio@gmail.com' }
  }));
  const auth = new sandbox.AuthManager({ apiClient, storage: mockStorage, sessionStorage: mockStorage });
  const res = await apiClient.request('/api/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'audio/wav' },
    body: Buffer.from('RIFF....WAVEfmt '),
    rawBody: true,
    auth: true
  });
  assert.equal(res.success, true);
  assert.equal(auth.getAccessToken(), 'fresh-token-456');
});
