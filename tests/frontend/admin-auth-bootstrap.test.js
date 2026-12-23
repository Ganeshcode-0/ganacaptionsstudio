const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const adminHtml = fs.readFileSync(path.resolve(__dirname, '..', '..', 'admin.html'), 'utf8');

test('Admin page loads its API endpoint and authentication dependencies in order', () => {
  assert.match(
    adminHtml,
    /<meta name="gana-api-base-url" content="https:\/\/ganacaptionsstudio\.onrender\.com"\s*\/>/
  );

  const configIndex = adminHtml.indexOf('src="js/config.js"');
  const apiClientIndex = adminHtml.indexOf('src="js/api-client.js"');
  const authIndex = adminHtml.indexOf('src="js/auth.js"');

  assert.ok(configIndex >= 0, 'Runtime configuration must load');
  assert.ok(apiClientIndex > configIndex, 'API client must load after configuration');
  assert.ok(authIndex > apiClientIndex, 'Auth must load after API client');
  assert.match(adminHtml, /window\.GANA_CONFIG\?\.apiBaseUrl/);
});

test('Admin page exchanges the Google OAuth callback before checking owner/admin access', () => {
  const callbackIndex = adminHtml.indexOf('handleAuthCallbackFromUrl');
  const verifyIndex = adminHtml.indexOf('await verifyAndEnter();');

  assert.ok(callbackIndex >= 0, 'Admin page must process the Supabase OAuth callback');
  assert.ok(verifyIndex > callbackIndex, 'Admin access check must run after OAuth code exchange');
  assert.match(adminHtml, /redirectTo:\s*`\$\{window\.location\.origin\}\/admin\.html`/);
});

test('Admin API requests retry one expired session and use the refreshed bearer token', () => {
  assert.match(adminHtml, /if \(res\.status === 401 && window\.ganaAuth\?\.refreshSession\)/);
  assert.match(adminHtml, /state\.token = window\.ganaAuth\.getAccessToken\(\)/);
  assert.match(adminHtml, /Authorization/);
});
