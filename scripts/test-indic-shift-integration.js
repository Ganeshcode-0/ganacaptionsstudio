'use strict';

const assert = require('node:assert/strict');
const { IndicShiftService } = require('../backend/src/indic/indic-shift-service');

async function main() {
  const service = new IndicShiftService({
    requestTimeoutMs: 30_000,
    maxPendingRequests: 2
  });

  const samples = [
    { text: 'మన వీడియో చాలా బాగుంది', model: '131k' },
    { text: 'mana video chaala baagundi', model: '262k' }
  ];

  try {
    for (const sample of samples) {
      const result = await service.analyze(sample);
      assert.equal(result.model, sample.model);
      assert.equal(result.exactRoundTrip, true);
      assert.ok(result.tokenCount > 0);
      assert.equal(result.characterCount, Array.from(sample.text).length);
      assert.equal(result.utf8Bytes, Buffer.byteLength(sample.text, 'utf8'));
      console.log(
        `${sample.model}: real Node → Python worker → Indic Shift round-trip passed (${result.tokenCount} tokens)`
      );
    }
  } finally {
    await service.close();
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
