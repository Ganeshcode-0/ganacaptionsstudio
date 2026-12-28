'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const jsonPath = path.join(root, 'assets/templates/gana-v3-canonical-templates.json');
const enginePath = path.join(root, 'js/canonical-template-engine.js');
const begin = '// BEGIN GENERATED CATALOG FROM assets/templates/gana-v3-canonical-templates.json';
const end = '// END GENERATED CATALOG';
const newline = String.fromCharCode(10);

const templates = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
if (!Array.isArray(templates) || !templates.length) {
  throw new Error('Canonical template JSON must contain a non-empty array.');
}
const ids = new Set();
for (const template of templates) {
  if (!template || typeof template.id !== 'string' || ids.has(template.id)) {
    throw new Error('Every canonical template must have a unique string id.');
  }
  ids.add(template.id);
}
let source = fs.readFileSync(enginePath, 'utf8');
const start = source.indexOf(begin);
const finish = source.indexOf(end, start);
if (start < 0 || finish < 0 || finish <= start) {
  throw new Error('Generated catalog markers are missing from the renderer.');
}
const catalog = begin + newline + '  const STARTING_TEMPLATES = ' +
  JSON.stringify(templates, null, 2).split(newline).join(newline + '  ') +
  ';' + newline + '  ' + end;
source = source.slice(0, start) + catalog + source.slice(finish + end.length);
fs.writeFileSync(enginePath, source);
process.stdout.write('Canonical template catalog generated from JSON.' + newline);
