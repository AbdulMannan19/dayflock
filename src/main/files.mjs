// Pictures and files the person adds to a chat. Pictures are copied into data/files; everything else stays where it is.
import { nativeImage } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PICTURES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const MB = 1024 * 1024;
const TEXT_LIMIT = 200 * 1024;

const kindOf = (name) => { const ext = path.extname(name).toLowerCase(); return PICTURES[ext] ? 'image' : ext === '.pdf' ? 'pdf' : 'file'; };

/** Takes { path } for a file on this computer, or { name, bytes } for something pasted. */
export function takeFile(dir, { path: from, name = path.basename(from ?? 'picture.png'), bytes }) {
  const safe = name.replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/^\.+/, '').slice(-80) || 'file';
  const kind = kindOf(safe);
  if (from) {
    const about = fs.statSync(from);
    if (!about.isFile()) throw new Error(`${name} is a folder. Add single files`);
    if (kind !== 'image') return { name, kind, path: from };
    if (about.size > 25 * MB) throw new Error(`${name} is over 25 MB`);
  } else if (bytes.byteLength > 25 * MB) throw new Error(`${name} is over 25 MB`);
  const home = path.join(dir, 'files');
  fs.mkdirSync(home, { recursive: true });
  const id = `${crypto.randomBytes(6).toString('hex')}-${safe}`;
  const file = path.join(home, id);
  if (from) fs.copyFileSync(from, file); else fs.writeFileSync(file, Buffer.from(bytes));
  return { id, name, kind, path: file };
}

/** A picture as base64, made small enough for a model to read. */
function picture(file) {
  const image = nativeImage.createFromPath(file);
  if (image.isEmpty()) return { type: PICTURES[path.extname(file).toLowerCase()], data: fs.readFileSync(file).toString('base64') };
  const { width, height } = image.getSize();
  const scale = Math.min(1, 1568 / Math.max(width, height));
  const small = scale < 1 ? image.resize({ width: Math.round(width * scale), quality: 'best' }) : image;
  const png = small.toPNG();
  return png.length < 2 * MB ? { type: 'image/png', data: png.toString('base64') } : { type: 'image/jpeg', data: small.toJPEG(88).toString('base64') };
}

/** Opens each file for a model that can't open it itself: { name, image }, { name, pdf } or { name, text }. */
export function readFiles(files) {
  return files.map(({ name, kind, path: file }) => {
    if (kind === 'image') return { name, image: picture(file) };
    const { size } = fs.statSync(file);
    if (kind === 'pdf') return size > 20 * MB ? { name, note: 'This PDF is over 20 MB, too big to read here.' } : { name, pdf: fs.readFileSync(file).toString('base64') };
    if (size > TEXT_LIMIT) return { name, note: `This file is too big to read here (${Math.round(size / 1024)} KB). It is at ${file}` };
    const bytes = fs.readFileSync(file);
    return bytes.includes(0) ? { name, note: `Dayflock can't read this kind of file. It is at ${file}` } : { name, text: bytes.toString('utf8') };
  });
}

/** Files and words together, the way Claude takes them. */
export function forClaude(text, files) {
  const parts = readFiles(files).map((f) => (f.image ? { type: 'image', source: { type: 'base64', media_type: f.image.type, data: f.image.data } }
    : f.pdf ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.pdf } }
      : { type: 'text', text: `<file name="${f.name}">\n${f.text ?? f.note}\n</file>` }));
  const list = files.map((f) => `${f.name} (${f.path})`).join(', ');
  return [...parts, { type: 'text', text: `${text || 'Have a look at this.'}\n\n[Attached: ${list}]` }];
}
