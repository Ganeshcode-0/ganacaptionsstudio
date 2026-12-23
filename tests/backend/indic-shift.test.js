'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough, Writable } = require('node:stream');
const { IndicShiftService } = require('../../backend/src/indic/indic-shift-service');

function createFakeSpawn({ respond = true } = {}) {
  const children = [];
  const spawnImpl = (command, args, options) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.killed = false;
    child.kill = () => {
      child.killed = true;
      child.emit('exit', 0, null);
      return true;
    };
    child.stdin = new Writable({
      write(chunk, encoding, callback) {
        try {
          const request = JSON.parse(String(chunk).trim());
          if (respond) {
            queueMicrotask(() => child.stdout.write(JSON.stringify({
              id: request.id,
              success: true,
              result: {
                model: request.model,
                tokenizerName: `indic-shift-${request.model}`,
                vocabSize: request.model === '131k' ? 131072 : 262144,
                tokenCount: 3,
                characterCount: Array.from(request.text).length,
                utf8Bytes: Buffer.byteLength(request.text, 'utf8'),
                exactRoundTrip: true,
                tokenIdsPreview: [261, 262, 263],
                tokenIdsTruncated: false
              }
            }) + '\n'));
          }
          callback();
        } catch (error) {
          callback(error);
        }
      },
      final(callback) {
        callback();
        queueMicrotask(() => child.emit('exit', 0, null));
      }
    });
    children.push({ child, command, args, options });
    return child;
  };
  return { spawnImpl, children };
}

test('IndicShiftService validates input before starting the Python worker', async () => {
  const { spawnImpl, children } = createFakeSpawn();
  const service = new IndicShiftService({ spawnImpl, maxCharacters: 5 });

  await assert.rejects(service.analyze({ text: '   ' }), { code: 'INVALID_INPUT' });
  await assert.rejects(service.analyze({ text: '123456' }), { code: 'INVALID_INPUT' });
  await assert.rejects(service.analyze({ text: 'hello', model: '64k' }), { code: 'INVALID_INPUT' });
  assert.equal(children.length, 0);
  await service.close();
});

test('IndicShiftService sends a bounded request and returns tokenizer metrics', async () => {
  const { spawnImpl, children } = createFakeSpawn();
  const service = new IndicShiftService({ spawnImpl });

  const result = await service.analyze({ text: 'మన వీడియో చాలా బాగుంది', model: '262k' });
  assert.equal(result.model, '262k');
  assert.equal(result.tokenizerName, 'indic-shift-262k');
  assert.equal(result.vocabSize, 262144);
  assert.equal(result.tokenCount, 3);
  assert.equal(result.exactRoundTrip, true);
  assert.equal(result.utf8Bytes, Buffer.byteLength('మన వీడియో చాలా బాగుంది', 'utf8'));
  assert.equal(children.length, 1);
  assert.equal(children[0].command, 'python3');
  assert.ok(children[0].args[0].endsWith('indic_shift_worker.py'));
  assert.equal(children[0].options.stdio[0], 'pipe');

  await service.close();
});

test('IndicShiftService reuses one worker for repeated analyses and supports both vocabularies', async () => {
  const { spawnImpl, children } = createFakeSpawn();
  const service = new IndicShiftService({ spawnImpl });

  const first = await service.analyze({ text: 'नमस्ते दुनिया', model: '131k' });
  const second = await service.analyze({ text: 'Hello world', model: '262k' });

  assert.equal(first.vocabSize, 131072);
  assert.equal(second.vocabSize, 262144);
  assert.equal(children.length, 1, 'The Python process should stay alive and reuse its loaded tokenizer cache.');
  await service.close();
});

test('IndicShiftService rejects pending requests when the worker exits', async () => {
  const { spawnImpl, children } = createFakeSpawn({ respond: false });
  const service = new IndicShiftService({ spawnImpl, requestTimeoutMs: 5000 });

  const pending = service.analyze({ text: 'Hello', model: '262k' });
  assert.equal(children.length, 1);
  children[0].child.emit('exit', 1, null);
  await assert.rejects(pending, { code: 'INDIC_SHIFT_UNAVAILABLE' });
  assert.equal(service.child, null);
  await service.close();
});
