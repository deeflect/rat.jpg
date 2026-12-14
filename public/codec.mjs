// Each 192px tile has 36 blocks: four sync corners, 24 ID bits and a CRC-8.
const sine = Float32Array.from({ length: 32 }, (_, i) => Math.sin(Math.PI * i / 16));
const basis = Float32Array.from({ length: 1024 }, (_, i) => sine[i % 32] * sine[i >> 5]);
const corners = { 0: 1, 5: -1, 30: -1, 35: 1 };

function crc(id) {
  let c = 0;
  for (const shift of [16, 8, 0]) {
    c ^= (id >>> shift) & 255;
    for (let i = 0; i < 8; i++) c = ((c << 1) ^ (c & 128 ? 7 : 0)) & 255;
  }
  return c;
}

function checkImage({ width, height, data }) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new RangeError('Image dimensions must be positive integers');
  }
  if (!(data instanceof Uint8ClampedArray || data instanceof Uint8Array) || data.length !== width * height * 4) {
    throw new TypeError('Expected four RGBA bytes per pixel');
  }
}

export function embed(image, hex) {
  checkImage(image);
  const { width, height, data } = image;
  if (width < 192 || height < 192) throw new RangeError('Embedding requires at least 192 × 192 pixels');
  if (typeof hex !== 'string' || !/^[\da-f]{6}$/i.test(hex)) {
    throw new TypeError('ID must contain exactly six hexadecimal digits');
  }
  const id = parseInt(hex, 16);
  const payload = (id << 8) | crc(id);
  const out = new Uint8ClampedArray(data);
  let bit = 31;
  const signs = Array.from({ length: 36 }, (_, i) =>
    corners[i] ? corners[i] * 1.35 : ((payload >>> bit--) & 1 ? 1 : -1)
  );

  for (let y = 0; y < height; y += 32) {
    for (let x = 0; x < width; x += 32) {
      const rows = Math.min(32, height - y), cols = Math.min(32, width - x);
      let projection = 0;
      // Partial blocks still carry the signal, but can't estimate a full projection.
      if (rows === 32 && cols === 32) {
        for (let k = 0; k < 1024; k++) {
          const i = ((y + (k >> 5)) * width + x + (k & 31)) * 4;
          projection += (data[i + 2] - (data[i] + data[i + 1]) * 0.5) * basis[k];
        }
      }
      const target = 3.4 * signs[(y / 32 % 6) * 6 + x / 32 % 6];
      const amp = Math.max(-7.5, Math.min(7.5, target - projection / 256));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = ((y + r) * width + x + c) * 4;
          const d = amp * basis[r * 32 + c];
          out[i + 2] = Math.trunc(Math.fround(data[i + 2] + d));
          out[i + 1] = Math.trunc(Math.fround(data[i + 1] - 0.1 * d));
        }
      }
    }
  }
  return out;
}

// Sliding 23px box blur with replicated edges.
function box(input, output, rows, cols, stride, step) {
  for (let j = 0; j < rows; j++) {
    const start = j * step;
    let sum = 11 * input[start];
    for (let i = 0; i <= 11; i++) sum += input[start + i * stride];
    for (let i = 0; i < cols; i++) {
      output[start + i * stride] = Math.round(sum / 23);
      sum += input[start + Math.min(cols - 1, i + 12) * stride] - input[start + Math.max(0, i - 11) * stride];
    }
  }
}

export function decode(image) {
  checkImage(image);
  const { width, height, data } = image;
  if (width < 192 || height < 192) return { valid: false, id: null, score: 0 };

  // Keep twice the chroma in signed storage so saturated colors don't clip.
  const n = width * height;
  const ch = new Int16Array(n), tmp = new Int16Array(n), blur = new Int16Array(n);
  for (let p = 0; p < n; p++) ch[p] = 2 * data[4 * p + 2] - data[4 * p] - data[4 * p + 1];
  box(ch, tmp, height, width, 1, width);
  box(tmp, blur, width, height, width, 1);

  // Fold the bounded residual over one tile, including partial repetitions.
  const tile = new Float64Array(192 * 192), count = new Uint32Array(tile.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y % 192) * 192 + x % 192, k = y * width + x;
      tile[at] += Math.max(-8, Math.min(8, (ch[k] - blur[k]) / 2));
      count[at]++;
    }
  }
  for (let i = 0; i < tile.length; i++) tile[i] /= count[i];

  // The kernel is separable. Correlate both axes for every possible crop offset.
  const row = new Float64Array(tile.length), corr = new Float64Array(tile.length);
  for (let y = 0; y < 192; y++) {
    for (let x = 0; x < 192; x++) {
      let v = 0;
      for (let j = 0; j < 32; j++) v += tile[y * 192 + (x + j) % 192] * sine[j];
      row[y * 192 + x] = v;
    }
  }
  for (let y = 0; y < 192; y++) {
    for (let x = 0; x < 192; x++) {
      let v = 0;
      for (let j = 0; j < 32; j++) v += row[(y + j) % 192 * 192 + x] * sine[j];
      corr[y * 192 + x] = v / 256;
    }
  }

  const best = [];
  for (let y = 0; y < 192; y++) {
    for (let x = 0; x < 192; x++) {
      let sync = 0, energy = 0, bits = 0, aligned = true;
      for (let r = 0; r < 6; r++) {
        for (let c = 0; c < 6; c++) {
          const v = corr[(y + r * 32) % 192 * 192 + (x + c * 32) % 192];
          const sign = corners[r * 6 + c];
          if (sign) {
            sync += v * sign;
            if (v * sign <= 0) aligned = false;
          } else {
            bits = (bits << 1) | (v >= 0);
          }
          energy += Math.abs(v);
        }
      }
      const score = 3 * sync + 0.25 * energy;
      if (best.length === 8 && score <= best[7].score) continue;
      const id = bits >>> 8;
      // A checksum alone accepts random bits. Require a visible peak at all four corners.
      const valid = aligned && sync >= 4 && energy >= 24 && crc(id) === (bits & 255);
      best.push({ score, x, y, id: valid ? id.toString(16).toUpperCase().padStart(6, '0') : null, valid });
      best.sort((a, b) => b.score - a.score);
      if (best.length > 8) best.pop();
    }
  }
  return best.find(item => item.valid) || best[0];
}
