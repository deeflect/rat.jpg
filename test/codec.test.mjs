import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { decode, embed } from '../public/codec.mjs';

function image(value = 128, width = 192, height = 192) {
  return { width, height, data: Buffer.alloc(width * height * 4, value) };
}

function assertMark(input, expected) {
  const result = decode(input);
  assert.equal(result.valid, true);
  assert.equal(result.id, expected);
  assert.ok(result.score > 0);
}

test('embedding copies the source, preserves alpha and normalizes the ID', () => {
  const source = image();
  for (let i = 3; i < source.data.length; i += 4) source.data[i] = i % 256;
  const original = Buffer.from(source.data);
  const data = embed(source, '00aBfF');
  assert.ok(data instanceof Uint8ClampedArray);
  assert.deepEqual(source.data, original);
  assert.ok(data.every((v, i) => i % 4 !== 3 || v === original[i]));
  assertMark({ ...source, data }, '00ABFF');
});

test('partial blocks at the right and bottom preserve sync on small images', () => {
  const source = image(0, 223, 223);
  assertMark({ ...source, data: embed(source, 'F57CBF') }, 'F57CBF');
});

test('a crop between block boundaries keeps its mark', () => {
  const source = image(128, 640, 480);
  const marked = embed(source, '446565');
  const crop = image(0, 319, 257);
  for (let y = 0; y < crop.height; y++) {
    const start = ((y + 53) * source.width + 129) * 4;
    crop.data.set(marked.subarray(start, start + crop.width * 4), y * crop.width * 4);
  }
  assertMark(crop, '446565');
});

test('black, white and saturated colors can carry marks without byte wraparound', () => {
  for (const rgba of [[0, 0, 0, 255], [255, 255, 255, 255], [0, 0, 255, 255], [255, 255, 0, 255]]) {
    const source = image(Buffer.from(rgba));
    assertMark({ ...source, data: embed(source, '000000') }, '000000');
  }
});

test('unmarked flat fields and seeded noise fail even with a chance CRC match', () => {
  const noise = image();
  let seed = 50;
  for (let i = 0; i < noise.data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    noise.data[i] = seed >>> 24;
  }
  for (const input of [image(0), image(128), image(255), noise]) {
    assert.equal(decode(input).valid, false);
  }
});

test('flipping a payload block breaks the checksum', () => {
  const source = image();
  const data = embed(source, '446565');
  for (let y = 0; y < 32; y++) {
    for (let x = 32; x < 64; x++) {
      const blue = (y * source.width + x) * 4 + 2;
      data[blue] = 256 - data[blue];
    }
  }
  assert.equal(decode({ ...source, data }).valid, false);
});

test('invalid IDs, malformed RGBA and images smaller than a tile', () => {
  const source = image();
  for (const id of ['12345', '1234567', '12345Z', '0xC0DE', 123456, null]) {
    assert.throws(() => embed(source, id), TypeError);
  }
  for (const bad of [{ width: 0 }, { height: 1.5 }, { data: Buffer.alloc(4) }, { data: new Uint32Array(192 * 192) }]) {
    assert.throws(() => decode({ ...source, ...bad }));
    assert.throws(() => embed({ ...source, ...bad }, '446565'));
  }
  const small = image(128, 191, 192);
  assert.throws(() => embed(small, '446565'), RangeError);
  assert.equal(decode(small).valid, false);
});

const ffmpegMissing = spawnSync('ffmpeg', ['-version']).error?.code === 'ENOENT';
test('the original JPEG, body and tail each say Dee', { skip: ffmpegMissing && 'requires FFmpeg' }, () => {
  for (const [name, width, height] of [['rat', 1536, 1024], ['body', 942, 756], ['tail', 524, 756]]) {
    const path = fileURLToPath(new URL(`../public/${name}.jpg`, import.meta.url));
    const data = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'],
      { maxBuffer: width * height * 4 });
    assertMark({ width, height, data }, '446565');
  }
});
