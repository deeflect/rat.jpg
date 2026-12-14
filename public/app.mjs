import { decode, embed } from './codec.mjs';

const $ = id => document.getElementById(id);
const stage = $('stage');
const subtitle = $('subtitle').textContent;
const tagOf = ({ id }) => {
  if (!id) return null;
  const tag = String.fromCharCode(...id.match(/../g).map(byte => parseInt(byte, 16)));
  return /^[ -~]{3}$/.test(tag) ? tag : '#' + id;
};

function pixels(image) {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

async function crop(img, left, width) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = 756;
  canvas.getContext('2d').drawImage($('rat'), -left, -144);
  img.src = canvas.toDataURL('image/jpeg', 0.65);
  await img.decode();
}

async function cut() {
  if (stage.classList.contains('split')) {
    stage.classList.remove('split');
    $('subtitle').textContent = subtitle;
    $('cut').textContent = 'Cut off the tail';
    return;
  }
  $('cut').disabled = $('snip').disabled = true;
  stage.classList.add('cutting');
  try {
    const crops = [$('body'), $('tail')];
    await $('rat').decode();
    await Promise.all([crop(crops[0], 70, 942), crop(crops[1], 1012, 524), new Promise(resolve =>
      setTimeout(resolve, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 250))]);
    const [body, tail] = crops.map(img => tagOf(decode(pixels(img))));
    $('bodyMark').textContent = body ?? 'No tag';
    $('tailMark').textContent = body && tail === body ? 'Also ' + tail : tail ?? 'No tag';
    $('subtitle').textContent = body && body === tail
      ? 'Both halves say “' + body + '”. Even the tail snitched.'
      : 'Body — ' + (body ?? 'no tag') + '. Tail — ' + (tail ?? 'no tag') + '.';
    stage.classList.add('split');
    $('cut').textContent = 'Put him back';
  } catch {
    $('subtitle').textContent = 'Couldn’t scan the pieces. Try again.';
  } finally {
    stage.classList.remove('cutting');
    $('cut').disabled = $('snip').disabled = false;
  }
}
$('cut').onclick = $('snip').onclick = cut;
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('.close').onclick = () => dialog.close();
  dialog.addEventListener('click', e => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
  });
}
$('how').onclick = () => $('about').showModal();
$('own').onclick = $('try').onclick = () => {
  $('about').close();
  $('studio').showModal();
};
const video = document.querySelector('video');
video.querySelector('source:last-of-type').onerror = () => { $('fallback').hidden = false };
$('watch').onclick = () => {
  $('film').showModal();
  video.play().catch(() => {}); // Native controls remain available if autoplay is blocked.
};
$('film').onclose = () => { video.pause(); video.currentTime = 0 };

const hint = $('result').textContent;
const prompt = $('filename').textContent;
let original, source, output;
function reset() {
  if (source) URL.revokeObjectURL(source);
  if (output) URL.revokeObjectURL(output);
  source = output = original = null;
  $('thumb').removeAttribute('src');
  $('thumb').hidden = $('save').hidden = $('mark').disabled = true;
  $('save').removeAttribute('href');
  $('file').value = '';
  $('form').hidden = false;
  $('filename').textContent = prompt;
  $('result').textContent = hint;
}
$('studio').onclose = reset;
async function choose(file) {
  if (!file) return;
  reset();
  if (!['image/png','image/jpeg'].includes(file.type) || file.size > 32 * 1024 ** 2) {
    $('result').textContent = 'Choose a JPEG or PNG up to 32 MB.';
    return;
  }
  const url = source = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  $('result').textContent = 'Looking for a tag…';
  try {
    await image.decode();
    if (url !== source) return;
    const { naturalWidth: w, naturalHeight: h } = image;
    if (w < 192 || h < 192 || w * h > 16e6 || Math.max(w,h) > 16384) {
      $('result').textContent = hint + ' Maximum side of 16,384 pixels.';
      return;
    }
    const data = pixels(image);
    const tag = tagOf(decode(data));
    original = data;
    $('thumb').src = url;
    $('thumb').hidden = false;
    $('filename').textContent = file.name;
    $('result').textContent = tag ? 'Found “' + tag + '” in the pixels.' : 'No readable tag found. Give it one.';
    $('mark').disabled = false;
  } catch {
    if (url === source) $('result').textContent = 'Couldn’t open this image. Try a different file.';
  }
}
$('file').onchange = e => choose(e.target.files[0]);
$('drop').ondragover = e => { e.preventDefault(); $('drop').classList.add('drag') };
$('drop').ondragleave = () => $('drop').classList.remove('drag');
$('drop').ondrop = e => {
  e.preventDefault();
  $('drop').classList.remove('drag');
  choose(e.dataTransfer.files[0]);
};

// Insert a standard Copyright tEXt chunk after the PNG header.
function withNotice(png, tag) {
  const body = new TextEncoder().encode('tEXtCopyright\0' + tag + ' | No copying or AI recreation without permission.');
  const chunk = new Uint8Array(body.length + 8);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, body.length - 4);
  chunk.set(body, 4);
  let crc = -1;
  for (const byte of body) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  view.setUint32(body.length + 4, ~crc);
  return new Blob([png.slice(0, 33), chunk, png.slice(33)], { type: 'image/png' });
}

$('form').onsubmit = async e => {
  e.preventDefault();
  if (!original || $('mark').disabled) return;
  const input = original;
  const tag = $('tag').value;
  const hex = Array.from(tag, c => c.charCodeAt(0).toString(16)).join('').toUpperCase();
  $('mark').disabled = true;
  $('result').textContent = 'Marking and checking your PNG…';
  let url;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = input.width;
    canvas.height = input.height;
    canvas.getContext('2d').putImageData(new ImageData(embed(input, hex), input.width), 0, 0);
    const png = await new Promise(resolve => canvas.toBlob(resolve));
    if (input !== original || !png) throw Error();
    url = URL.createObjectURL(withNotice(png, tag));
    const check = new Image();
    check.src = url;
    await check.decode();
    if (input !== original || decode(pixels(check)).id !== hex) throw Error();
    output = url;
    $('save').href = output;
    $('form').hidden = true;
    $('save').hidden = false;
    $('result').textContent = 'Verified “' + tag + '” in the saved pixels. Rights notice included.';
    $('save').focus();
  } catch {
    if (url) URL.revokeObjectURL(url);
    if (input !== original) return;
    $('mark').disabled = false;
    $('result').textContent = 'That tag didn’t survive. Try a larger image with less texture or transparency.';
  }
};
