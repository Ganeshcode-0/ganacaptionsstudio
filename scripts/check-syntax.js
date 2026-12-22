#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const scanRoots = ['backend/src', 'js', 'tests', 'scripts'];
const extensions = new Set(['.js', '.cjs', '.mjs']);
const excludedDirectories = new Set(['node_modules', '.git', 'dist', '.wrangler']);
const files = new Set();

function walk(target) {
  if (!fs.existsSync(target)) return;
  const stat = fs.statSync(target);
  if (stat.isFile()) {
    if (extensions.has(path.extname(target))) files.add(target);
    return;
  }
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    if (entry.isDirectory() && excludedDirectories.has(entry.name)) continue;
    walk(path.join(target, entry.name));
  }
}

for (const relativeRoot of scanRoots) walk(path.join(root, relativeRoot));
for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
  if (entry.isFile() && extensions.has(path.extname(entry.name))) {
    files.add(path.join(root, entry.name));
  }
}

const ordered = [...files].sort();
if (ordered.length === 0) {
  console.error('No JavaScript files found for syntax validation.');
  process.exit(1);
}

let failures = 0;
for (const file of ordered) {
  const result = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  if (result.error) {
    console.error(`Failed to run Node syntax check for ${path.relative(root, file)}: ${result.error.message}`);
    failures += 1;
  } else if (result.status !== 0) {
    failures += 1;
  }
}

if (failures > 0) {
  console.error(`Syntax validation failed for ${failures} of ${ordered.length} JavaScript files.`);
  process.exit(1);
}
console.log(`Syntax validation passed for all ${ordered.length} JavaScript files.`);
