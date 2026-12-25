'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const ignoredDirectories = new Set([
  '.git', 'node_modules', 'dist', 'coverage', '.next', '.cache', 'playwright-report', 'test-results'
]);

function collectJavaScriptFiles(directory, output = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name)) {
        collectJavaScriptFiles(path.join(directory, entry.name), output);
      }
      continue;
    }
    if (entry.isFile() && /\.(?:js|cjs|mjs)$/i.test(entry.name)) {
      output.push(path.join(directory, entry.name));
    }
  }
  return output;
}

const files = collectJavaScriptFiles(root).sort();
if (files.length === 0) {
  console.error('[syntax-check] No JavaScript files were found.');
  process.exit(1);
}

let failures = 0;
for (const file of files) {
  const relative = path.relative(root, file);
  const result = spawnSync(process.execPath, ['--check', file], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true
  });
  if (result.error || result.status !== 0) {
    failures += 1;
    console.error('\n[FAIL] ' + relative);
    if (result.error) console.error(result.error.message);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.stdout) process.stdout.write(result.stdout);
  }
}

if (failures > 0) {
  console.error('\n[syntax-check] ' + failures + ' of ' + files.length + ' JavaScript files failed.');
  process.exit(1);
}

console.log('[syntax-check] Passed: ' + files.length + ' JavaScript files checked individually.');
