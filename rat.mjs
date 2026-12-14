#!/usr/bin/env node
// SPDX-License-Identifier: MIT
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { constants, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { crc32 } from 'node:zlib';
import { embed, decode } from './public/codec.mjs';

const usage = 'Usage: node rat.mjs mark INPUT OUTPUT Dee\n       node rat.mjs scan INPUT';
const rights = ' | No copying or AI recreation without permission.';
const formats = { '.jpg': 'jpeg_pipe', '.jpeg': 'jpeg_pipe', '.png': 'png_pipe', '.mp4': 'mov', '.svg': 'svg', '.htm': 'html', '.html': 'html' };
const format = file => formats[extname(file).toLowerCase()];
const ff = ['-v', 'error', '-nostdin'];
const raw = ['-f', 'rawvideo', '-pix_fmt', 'rgba'];

function markup(input, output, notice) {
  const svg = format(input) === 'svg';
  const text = readFileSync(input, 'utf8');
  const found = svg
    ? text.match(/<metadata id="rat-jpg">([^<]*)<\/metadata>/)
    : text.match(/<meta name="copyright" content="([^"]*)"\s*\/?>/i);
  if (!output) {
    const value = found?.[1].replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&');
    return { metadataOnly: true, notice: value ?? null };
  }
  if (found) throw Error('A rights notice already exists');
  const root = svg ? /<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/ : /<head\b(?:[^>"']|"[^"]*"|'[^']*')*>/i;
  const tag = text.match(root)?.[0];
  if (!tag) throw Error(svg ? 'Missing <svg> element' : 'Missing <head> element');
  const safe = notice.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const meta = svg ? `<metadata id="rat-jpg">${safe}</metadata>` : `<meta name="copyright" content="${safe}">`;
  const insertion = svg && tag.endsWith('/>') ? tag.slice(0, -2) + '>' + meta + '</svg>' : tag + meta;
  writeFileSync(output, text.replace(root, () => insertion), { flag: 'wx' });
  return { metadataOnly: true, notice };
}

// FFmpeg's image muxer drops arbitrary metadata. Add a PNG tEXt or JPEG COM segment.
function annotate(bytes, png, notice) {
  if (!png) {
    const header = Buffer.from([0xff, 0xfe, 0, notice.length + 2]);
    return Buffer.concat([bytes.subarray(0, 2), header, Buffer.from(notice), bytes.subarray(2)]);
  }
  const body = Buffer.from('tEXtCopyright\0' + notice);
  const chunk = Buffer.alloc(body.length + 8);
  chunk.writeUInt32BE(body.length - 4);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(body), body.length + 4);
  return Buffer.concat([bytes.subarray(0, 33), chunk, bytes.subarray(33)]);
}

function jpegNotice(input) {
  const bytes = readFileSync(input);
  if (bytes.readUInt16BE(2) !== 0xfffe) return null;
  const notice = bytes.toString('latin1', 6, 4 + bytes.readUInt16BE(4));
  return notice.endsWith(rights) ? notice : null;
}

async function movie(source, output, frame, rate, id, notice) {
  const reader = spawn('ffmpeg', [...ff, ...source, '-map', '0:v:0', '-fps_mode', 'passthrough', ...raw, '-'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const pixelFormat = frame.width % 2 || frame.height % 2 ? 'yuv444p' : 'yuv420p';
  const writer = spawn('ffmpeg', [...ff, ...raw, '-s', `${frame.width}x${frame.height}`, '-r', rate, '-i', '-',
    ...source, '-map', '0:v', '-map', '1:a?', '-c:a', 'copy', '-c:v', 'libx264', '-crf', '12', '-preset', 'veryfast',
    '-pix_fmt', pixelFormat, '-metadata', 'copyright=' + notice, '-movflags', '+faststart', output], { stdio: ['pipe', 'ignore', 'inherit'] });
  async function* mark(chunks) {
    let offset = 0;
    for await (const chunk of chunks) {
      for (let i = 0; i < chunk.length;) {
        const size = Math.min(frame.data.length - offset, chunk.length - i);
        frame.data.set(chunk.subarray(i, i + size), offset);
        offset += size;
        i += size;
        if (offset === frame.data.length) {
          yield embed(frame, id);
          offset = 0;
        }
      }
    }
    if (offset) throw Error('Incomplete video frame');
  }
  try {
    const [[read], [written]] = await Promise.all([once(reader, 'close'), once(writer, 'close'), pipeline(reader.stdout, mark, writer.stdin)]);
    if (read || written) throw Error('FFmpeg could not process this movie');
  } finally {
    reader.kill();
    writer.kill();
  }
}

async function run([command, file, target, owner, ...extra]) {
  const scan = command === 'scan' && target === undefined;
  const mark = command === 'mark' && target && owner && !extra.length;
  if (!file || !(scan || mark)) throw Error(usage);
  const input = resolve(file);
  const output = target && resolve(target);
  const type = format(input);
  if (!type) throw Error('Use PNG, JPEG, MP4, HTML or SVG');
  if (output && !/^[ -~]{3}$/.test(owner)) throw Error('Use exactly three printable ASCII characters');
  const id = output && Buffer.from(owner).toString('hex').toUpperCase();
  const notice = output && owner + rights;
  const video = type === 'mov';
  if (output && type !== format(output) && !(type.endsWith('_pipe') && format(output)?.endsWith('_pipe'))) throw Error('Unsupported output format');
  if (output && existsSync(output)) throw Error('EEXIST: output already exists');
  if (type === 'svg' || type === 'html') return markup(input, output, notice);
  const source = ['-protocol_whitelist', 'file,pipe', '-f', type, '-i', input];
  const entries = 'stream=width,height,avg_frame_rate,duration:stream_side_data=rotation:format_tags=copyright';
  const { streams: [stream], format: info, frames } = JSON.parse(execFileSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries',
    video ? entries : entries + ':frame_side_data=rotation:frame_tags=Copyright', '-of', 'json', ...source
  ]));
  if (!stream) throw Error('No video or image stream');
  const rate = stream.avg_frame_rate;
  const sideData = stream.side_data_list ?? frames?.[0]?.side_data_list;
  const rotation = sideData?.find(item => item.rotation)?.rotation ?? 0;
  const { width, height } = Math.abs(rotation) === 90 ? { width: stream.height, height: stream.width } : stream;
  if (!width || !height) throw Error('Missing frame dimensions');
  const size = width * height * 4;
  const frame = { width, height, data: new Uint8ClampedArray(size) };
  function load(seconds) {
    const bytes = execFileSync('ffmpeg', [...ff, ...(seconds ? ['-ss', String(seconds)] : []), ...source,
      '-map', '0:v:0', '-frames:v', '1', ...raw, '-'], { maxBuffer: size + 1024 });
    if (bytes.length !== size) return false;
    frame.data.set(bytes);
    return true;
  }
  if (!output) {
    const counts = new Map();
    let samples = 0;
    for (const t of video && stream.duration > 0 ? [0, stream.duration * 0.4, stream.duration * 0.8] : [0]) {
      if (!load(t)) continue;
      samples++;
      const hit = decode(frame);
      if (hit.valid) counts.set(hit.id, (counts.get(hit.id) ?? 0) + 1);
    }
    if (!samples) throw Error('No decodable frames');
    const [best, matches] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
    const valid = matches > samples / 2;
    const metadata = type === 'jpeg_pipe' ? jpegNotice(input) : info.tags?.copyright ?? frames?.[0]?.tags?.Copyright;
    return { valid, id: valid ? best : null, samples, matches, notice: metadata ?? null };
  }
  if (video) {
    const dir = mkdtempSync(join(dirname(output), '.rat-'));
    try {
      const temp = join(dir, 'marked.mp4');
      await movie(source, temp, frame, rate, id, notice);
      copyFileSync(temp, output, constants.COPYFILE_EXCL);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  } else {
    if (!load(0)) throw Error('No decodable image');
    const png = format(output) === 'png_pipe';
    const bytes = execFileSync('ffmpeg', [...ff, ...raw, '-s', `${width}x${height}`, '-i', '-', '-frames:v', '1',
      '-f', 'image2pipe', ...(png ? ['-c:v', 'png'] : ['-c:v', 'mjpeg', '-q:v', '1', '-pix_fmt', 'yuvj444p']), '-'],
      { input: embed(frame, id), maxBuffer: size * 2 + 65536 });
    writeFileSync(output, annotate(bytes, png, notice), { flag: 'wx' });
  }
  return { id, notice };
}

try {
  const args = process.argv.slice(2);
  if (['--help', '-h'].includes(args[0])) console.log(usage);
  else console.log(JSON.stringify(await run(args)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
