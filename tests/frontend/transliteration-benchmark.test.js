const test = require('node:test');
const assert = require('node:assert/strict');
const {
  transliterationEngine,
  TELUGU_TENGLISH_GOLDEN_DATASET,
  buildTenglishRomanizationPrompt
} = require('../../js/transliteration');

test('TransliterationEngine matches all 10 golden Telugu -> Tenglish benchmark pairs exactly', () => {
  assert.equal(TELUGU_TENGLISH_GOLDEN_DATASET.length, 10);
  for (const pair of TELUGU_TENGLISH_GOLDEN_DATASET) {
    const actual = transliterationEngine.toRomanized(pair.telugu);
    assert.equal(actual, pair.tenglish, `Mismatch for "${pair.telugu}": got "${actual}"`);
  }
});

test('buildTenglishRomanizationPrompt embeds rules, 10 few-shot examples, and target Telugu input', () => {
  const prompt = buildTenglishRomanizationPrompt('కొత్త వీడియో');
  assert.ok(prompt.includes('GANA TELUGU-TENGLISH ROMANIZATION ENGINE'));
  assert.ok(prompt.includes('10. Input: సబ్‌స్క్రైబ్ చేయండి, కొత్త వీడియోలు వస్తాయి.'));
  assert.ok(prompt.includes('Input:\nకొత్త వీడియో'));
});
