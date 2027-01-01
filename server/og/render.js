// Link preview images (1/1): an SVG drawn here becomes a PNG with sharp,
// on request (no stored files). sharp's SVG renderer finds fonts through
// fontconfig and can't read the site's .woff/.woff2, so the same fonts sit
// in og/fonts as OTF/TTF (Open Runde from its v1.0.1 release, identical to
// the site's; Gemunu Libre unpacked from the site's .woff). A config file
// written at startup points fontconfig at that folder and nothing else, so
// images look the same everywhere, system fonts or not.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const FONTS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fonts');
const cacheDir = path.join(os.tmpdir(), 'lofy-fontconfig');
const conf = path.join(os.tmpdir(), 'lofy-fonts.conf');
fs.writeFileSync(conf, `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <dir>${FONTS}</dir>
  <cachedir>${cacheDir}</cachedir>
</fontconfig>
`);
// Read by fontconfig when sharp first draws text (not when it loads), so
// any time before the first image.
process.env.FONTCONFIG_FILE = conf;

// The families as fontconfig names them, for font-family in the SVGs.
// When the previews' drawing last changed (yymmdd). It's part of every
// image's version (?v=), so a deploy that changes a layout gives every
// preview a new address, and chat apps fetch the new look instead of
// keeping the old one. Change it with any change to how an image looks.
export const DESIGN = '261231';

// A short version for an image's address: the same 10 characters until
// what it's made from (with DESIGN) changes.
export const versionOf = (...parts) => crypto.createHash('sha256').update(JSON.stringify([DESIGN, ...parts])).digest('base64url').slice(0, 10);

export const SANS = 'Open Runde';
export const WORDMARK = 'Gemunu Libre';

// An SVG string to PNG bytes.
export const toPng = (svg) => sharp(Buffer.from(svg)).png({ compressionLevel: 8 }).toBuffer();

// Text for SVG: &, <, > and quotes escaped.
export const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// How wide a line of text draws, in pixels (Pango, through sharp, with the
// same fonts), for placing what comes after it: SVG can't say "just after
// this text" itself.
// How far a text's first ink sits right of where it's drawn (a glyph's side
// bearing): subtract it to line the ink up with an edge.
export async function inkLeft(text, size, weight = 400, family = SANS) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(size * (text.length + 2))}" height="${size * 2}">
  <text x="${size}" y="${size * 1.5}" font-family="${family}" font-weight="${weight}" font-size="${size}">${esc(text)}</text></svg>`;
  const { info } = await sharp(Buffer.from(svg)).trim({ background: '#00000000', threshold: 0 }).toBuffer({ resolveWithObject: true });
  return -info.trimOffsetLeft - size;
}

export async function textWidth(text, size, weight = 400, family = SANS) {
  const markup = `<span font_family="${family}" font_weight="${weight}" font_size="${Math.round(size * 768)}">${esc(text)}</span>`;
  const { width } = await sharp({ text: { text: markup, dpi: 96, rgba: true } }).metadata();
  return width;
}
