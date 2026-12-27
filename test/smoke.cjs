'use strict';

// Run with node --test test/smoke.cjs. No game installation or packages needed.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Script } = require('node:vm');

const root = path.resolve(__dirname, '..');
const html = path.join(root, 'EDF6_Map_Viewer_v5.2.html');
const cli = path.join(root, 'edf6-plan-v5.2.cjs');

test('inline scripts parse and the companion CLI can load the editor', () => {
  const source = fs.readFileSync(html, 'utf8');
  for (const [, code] of source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    new Script(code);
  }
  const viewer = require(cli).headless(html);
  assert.equal(viewer.run('window.EDF6Editor.version'), '5.2');
});

// A synthetic big-endian RMPA with a single group and a single spawn.
function oneSpawn() {
  const data = Buffer.alloc(192);
  const section = 48, group = 80, point = 100;
  data.write('\0PMR', 0, 'ascii');
  data.writeUInt32BE(1, 0x20);
  data.writeUInt32BE(section, 0x24);
  data.writeUInt32BE(1, section + 12);
  data.writeUInt32BE(group - section, section + 16);
  data.writeUInt32BE(152 - group, group + 8);
  data.writeUInt32BE(1, group + 12);
  data.writeUInt32BE(point - group, group + 16);
  data.writeFloatBE(1, point + 28);
  data.writeUInt32BE(168 - point, point + 40);
  Buffer.from('Group', 'utf16le').swap16().copy(data, 152);
  Buffer.from('Start', 'utf16le').swap16().copy(data, 168);
  return data;
}

test('context → preview → apply moves a spawn without overwriting files', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edf6-viewer-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const run = (...args) => {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: dir, encoding: 'utf8', timeout: 30000
    });
    if (result.error) throw result.error;
    return result;
  };
  const ok = (...args) => {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const input = path.join(dir, 'source.RMPA');
  const output = path.join(dir, 'moved.RMPA');
  const plan = path.join(dir, 'plan.json');
  const original = oneSpawn();
  fs.writeFileSync(input, original);
  const ctx = ok('context', input);
  assert.equal(ctx.points.length, 1);
  const [spawn] = ctx.points;
  assert.equal(spawn.name, 'Start');
  const to = [3, 4, -5];
  fs.writeFileSync(plan, JSON.stringify({
    schema: 'edf6-plan/1', base: ctx.base,
    operations: [{op: 'move', target: spawn.code, to}]
  }));
  assert.equal(ok('preview', input, plan).moves[0].code, spawn.code);
  assert.equal(fs.existsSync(output), false);
  const apply = ['apply', input, plan, '--out', output];
  assert.equal(ok(...apply).verified, true);
  assert.deepEqual(ok('context', output).points[0].position, to);
  const edited = fs.readFileSync(output);
  const retry = run(...apply);
  assert.equal(retry.status, 1);
  assert.match(retry.stderr, /拒绝覆盖/);
  assert.deepEqual(fs.readFileSync(output), edited);
  assert.deepEqual(fs.readFileSync(input), original);
});
