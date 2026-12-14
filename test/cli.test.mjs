import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../rat.mjs', import.meta.url));
const run = (...args) => JSON.parse(execFileSync(process.execPath, [cli, ...args], { stdio: 'pipe' }));
const missing = ['ffmpeg', 'ffprobe'].find(tool => spawnSync(tool, ['-version']).error?.code === 'ENOENT');
const media = { skip: missing && 'requires ' + missing };
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', ...args]);
const notice = 'Dee | No copying or AI recreation without permission.';

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'rat cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return file => join(dir, file);
}

test('PNG and JPEG carry the same ID and notice, and existing files are protected', media, t => {
  const file = workspace(t);
  const input = file('clean.png');
  ffmpeg('-f', 'lavfi', '-i', 'color=gray:s=512x512', '-frames:v', '1', input);
  assert.deepEqual(run('scan', input), { valid: false, id: null, samples: 1, matches: 0, notice: null });
  for (const extension of ['png', 'jpg']) {
    const output = file('marked.' + extension);
    assert.deepEqual(run('mark', input, output, 'Dee'), { id: '446565', notice });
    assert.deepEqual(run('scan', output), { valid: true, id: '446565', samples: 1, matches: 1, notice });
    const bytes = readFileSync(output);
    assert.throws(() => run('mark', input, output, 'XYZ'), /EEXIST/);
    assert.deepEqual(readFileSync(output), bytes);
  }
  assert.throws(() => run('mark', input, file('bad.jpg'), 'Dée'), /printable ASCII/);
});

test('MP4 carries a repeated mark, copyright and bit-identical audio', media, t => {
  const file = workspace(t);
  const input = file('clean.mp4');
  const output = file('marked.mp4');
  ffmpeg('-f', 'lavfi', '-i', 'color=gray:s=640x480:r=6:d=1', '-f', 'lavfi', '-i', 'sine=d=1',
    '-c:v', 'libx264', '-c:a', 'aac', input);
  assert.equal(run('scan', input).valid, false);
  run('mark', input, output, 'Dee');
  assert.deepEqual(run('scan', output), { valid: true, id: '446565', samples: 3, matches: 3, notice });
  const audio = path => ffmpeg('-i', path, '-map', '0:a', '-c:a', 'copy', '-f', 'adts', '-');
  assert.deepEqual(audio(output), audio(input));
});

test('HTML and SVG report escaped metadata separately from pixel detection', t => {
  const file = workspace(t);
  for (const [extension, text] of [['html', '<!doctype html><head><title>Test</title></head>'], ['svg', '<svg width="10"/>']]) {
    const input = file('source.' + extension);
    const output = file('marked.' + extension);
    writeFileSync(input, text);
    assert.deepEqual(run('scan', input), { metadataOnly: true, notice: null });
    const owner = '<"&';
    run('mark', input, output, owner);
    assert.deepEqual(run('scan', output), { metadataOnly: true, notice: owner + notice.slice(3) });
    assert.match(readFileSync(output, 'utf8'), /&lt;&quot;&amp;/);
  }
});
