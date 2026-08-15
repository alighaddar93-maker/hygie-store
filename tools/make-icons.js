/* Génère les icônes PNG de l'application sans aucune dépendance externe.
   Fond dégradé vert-sarcelle, croix blanche arrondie (symbole hygiène/soin).
   Usage : node tools/make-icons.js                                        */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c, table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xFFFFFFFF;
  for (const b of buf) crc = table[(crc ^ b) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  let o = 0;
  for (let y = 0; y < size; y++) {
    raw[o++] = 0; // filtre "none"
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y, size);
      raw[o++] = r; raw[o++] = g; raw[o++] = b; raw[o++] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8 bits, RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

// distance signée à un rectangle arrondi centré
function sdRoundRect(px, py, hw, hh, r) {
  const qx = Math.abs(px) - hw + r, qy = Math.abs(py) - hh + r;
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
}
const mix = (a, b, t) => a + (b - a) * t;
const cov = (d, aa) => Math.min(1, Math.max(0, 0.5 - d / aa)); // anti-aliasing

function makePixel(maskable) {
  // maskable : le glyphe est réduit pour tenir dans la zone sûre (80%)
  const pad = maskable ? 0.00 : 0.06;   // marge du fond
  const arm = maskable ? 0.13 : 0.155;  // demi-épaisseur de la croix
  const len = maskable ? 0.30 : 0.36;   // demi-longueur de la croix

  return (x, y, S) => {
    const u = (x + 0.5) / S - 0.5;      // -0.5 .. 0.5
    const v = (y + 0.5) / S - 0.5;
    const aa = 1 / S;

    const bg = sdRoundRect(u, v, 0.5 - pad, 0.5 - pad, maskable ? 0.5 : 0.22);
    const bgA = cov(bg, aa);
    if (bgA <= 0) return [0, 0, 0, 0];

    // dégradé diagonal #12B491 -> #0A6F5A
    const t = Math.min(1, Math.max(0, (u + v + 1) / 2));
    let r = mix(0x14, 0x0A, t), g = mix(0xB4, 0x6F, t), b = mix(0x91, 0x5A, t);

    // croix blanche = union de deux barres arrondies
    const c = Math.min(
      sdRoundRect(u, v, arm, len, arm * 0.62),
      sdRoundRect(u, v, len, arm, arm * 0.62)
    );
    const cA = cov(c, aa);
    r = mix(r, 255, cA); g = mix(g, 255, cA); b = mix(b, 255, cA);

    return [Math.round(r), Math.round(g), Math.round(b), Math.round(bgA * 255)];
  };
}

const out = path.join(__dirname, '..', 'assets', 'icons');
fs.mkdirSync(out, { recursive: true });

const files = [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['icon-maskable-512.png', 512, true]
];
for (const [name, size, maskable] of files) {
  fs.writeFileSync(path.join(out, name), png(size, makePixel(maskable)));
  console.log('✔', name, size + 'px');
}
