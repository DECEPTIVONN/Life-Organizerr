#!/usr/bin/env node
// Validates that every image/media asset in the repository is not corrupted.
// Runs in CI and locally via `npm run media:check`.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const ROOTS = ['public', 'src/assets', 'android/app/src/main/res'];
const EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico']);

function walk(dir, files) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', 'build', 'dist', '.gradle'].includes(entry.name)) continue;
      walk(full, files);
    } else if (EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      files.push(full);
    }
  }
}

function readUInt32BE(buf, offset) {
  return ((buf[offset] << 24) | (buf[offset + 1] << 16) | (buf[offset + 2] << 8) | buf[offset + 3]) >>> 0;
}

function checkPng(buf) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 33 || !buf.subarray(0, 8).equals(sig)) return 'PNG com assinatura inválida';
  let offset = 8;
  let width = 0;
  let height = 0;
  let sawIhdr = false;
  let sawIend = false;
  while (offset + 12 <= buf.length) {
    const length = readUInt32BE(buf, offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buf.length) return `PNG truncado no bloco ${type}`;
    if (type === 'IHDR') {
      if (length < 13) return 'PNG com IHDR inválido';
      width = readUInt32BE(buf, dataStart);
      height = readUInt32BE(buf, dataStart + 4);
      sawIhdr = true;
    }
    if (typeof zlib.crc32 === 'function') {
      const expected = readUInt32BE(buf, dataEnd);
      const actual = zlib.crc32(buf.subarray(offset + 4, dataEnd)) >>> 0;
      if (expected !== actual) return `PNG com CRC inválido no bloco ${type}`;
    }
    offset = dataEnd + 4;
    if (type === 'IEND') {
      sawIend = true;
      break;
    }
  }
  if (!sawIhdr) return 'PNG sem bloco IHDR';
  if (!sawIend) return 'PNG sem bloco IEND';
  if (!width || !height || width > 20000 || height > 20000) return `PNG com dimensões inválidas (${width}x${height})`;
  return null;
}

function checkJpeg(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return 'JPEG sem assinatura SOI';
  if (buf[buf.length - 2] !== 0xff || buf[buf.length - 1] !== 0xd9) {
    if (buf.lastIndexOf(Buffer.from([0xff, 0xd9])) === -1) return 'JPEG sem marcador EOI';
  }
  let offset = 2;
  let dims = null;
  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff) return 'JPEG com marcador inválido';
    while (buf[offset] === 0xff) offset++;
    const marker = buf[offset++];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9) break;
    if (offset + 2 > buf.length) return 'JPEG truncado';
    const length = buf.readUInt16BE(offset);
    if (length < 2 || offset + length > buf.length) return 'JPEG com segmento truncado';
    const isSof = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isSof) {
      if (length < 8) return 'JPEG com SOF inválido';
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      dims = { width, height };
      break;
    }
    if (marker === 0xda) break; // SOS: image data starts; SOF must have appeared before
    offset += length;
  }
  if (!dims) return 'JPEG sem dimensões (SOF)';
  if (!dims.width || !dims.height || dims.width > 20000 || dims.height > 20000) return 'JPEG com dimensões inválidas';
  return null;
}

function checkGif(buf) {
  const header = buf.toString('ascii', 0, 6);
  if (header !== 'GIF87a' && header !== 'GIF89a') return 'GIF com assinatura inválida';
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  if (!width || !height) return 'GIF com dimensões inválidas';
  return null;
}

function checkWebp(buf) {
  if (buf.length < 16 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    return 'WebP com assinatura inválida';
  }
  return null;
}

function checkIco(buf) {
  if (buf.length < 22 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return 'ICO com assinatura inválida';
  const count = buf.readUInt16LE(4);
  if (count < 1) return 'ICO sem imagens';
  let offset = 6;
  for (let i = 0; i < count; i++) {
    const size = buf.readUInt32LE(offset + 8);
    const start = buf.readUInt32LE(offset + 12);
    if (start + size > buf.length) return 'ICO com entrada truncada';
    offset += 16;
  }
  return null;
}

function checkSvg(buf) {
  const text = buf.toString('utf8').trim();
  if (!/<svg[\s>]/i.test(text)) return 'SVG sem elemento <svg>';
  if (!/<\/svg>/i.test(text)) return 'SVG sem fechamento </svg>';
  return null;
}

function checkFile(file) {
  const buf = fs.readFileSync(file);
  if (buf.length === 0) return 'arquivo vazio';
  const ext = path.extname(file).toLowerCase();
  if (ext === '.png') return checkPng(buf);
  if (ext === '.jpg' || ext === '.jpeg') return checkJpeg(buf);
  if (ext === '.gif') return checkGif(buf);
  if (ext === '.webp') return checkWebp(buf);
  if (ext === '.ico') return checkIco(buf);
  if (ext === '.svg') return checkSvg(buf);
  return null;
}

const files = [];
ROOTS.forEach((root) => walk(root, files));
files.sort();

const errors = [];
for (const file of files) {
  try {
    const error = checkFile(file);
    if (error) errors.push(`${file}: ${error}`);
  } catch (err) {
    errors.push(`${file}: falha ao ler (${err.message})`);
  }
}

if (errors.length > 0) {
  console.error(`Falha na verificação de mídia (${errors.length} de ${files.length} arquivos):`);
  for (const error of errors) console.error(' - ' + error);
  process.exit(1);
}

console.log(`Mídia OK: ${files.length} arquivos de imagem válidos em ${ROOTS.join(', ')}.`);
