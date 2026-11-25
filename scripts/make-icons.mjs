// Draws the app icon (a brown tabby cat curled up asleep, with a small heart) and writes PNGs.
// Run: node scripts/make-icons.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BG = [255, 228, 208];
const FUR = [184, 152, 116];
const FUR_DARK = [96, 72, 52];
const BELLY = [246, 234, 218];
const EAR_IN = [240, 176, 160];
const INK = [62, 42, 30];
const BLUSH = [240, 150, 140];
const HEART = [233, 92, 98];
const CUSHION = [255, 247, 240];

// Shapes in a 0..1 coordinate space; later shapes paint over earlier ones.
const inCircle = (x, y, cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
const inEllipse = (x, y, cx, cy, rx, ry, angle = 0) => {
  const c = Math.cos(angle), s = Math.sin(angle);
  const dx = x - cx, dy = y - cy;
  const u = dx * c + dy * s, v = -dx * s + dy * c;
  return (u / rx) ** 2 + (v / ry) ** 2 <= 1;
};
const inTri = (x, y, [ax, ay], [bx, by], [cx, cy]) => {
  const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by);
  const d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy);
  const d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
};
// Closed sleepy eye: a thin downward-curved arc.
const inEyeArc = (x, y, cx, cy) => {
  const r = Math.hypot(x - cx, y - (cy - 0.03));
  return y > cy - 0.012 && Math.abs(r - 0.035) < 0.008 && Math.abs(x - cx) < 0.033;
};
// Heart from two circles and a triangle.
const inHeart = (x, y, cx, cy, s) =>
  inCircle(x, y, cx - s * 0.5, cy, s * 0.55) ||
  inCircle(x, y, cx + s * 0.5, cy, s * 0.55) ||
  inTri(x, y, [cx - s * 1.02, cy + s * 0.15], [cx + s * 1.02, cy + s * 0.15], [cx, cy + s * 1.3]);

const body = (x, y) => inEllipse(x, y, 0.57, 0.65, 0.29, 0.18);
const tail = (x, y) => inEllipse(x, y, 0.52, 0.8, 0.3, 0.05, -0.06);
const head = (x, y) => inEllipse(x, y, 0.345, 0.57, 0.16, 0.135);
// Tabby stripes: curved bands across the back, kept inside the body.
const bodyStripe = (x, y) =>
  body(x, y) &&
  [0.5, 0.6, 0.7, 0.8].some((cx) => inEllipse(x, y, cx, 0.56, 0.022, 0.13, 0.25));
// Rings on the tail.
const tailRing = (x, y) => tail(x, y) && [0.34, 0.46, 0.58, 0.7].some((cx) => Math.abs(x - cx) < 0.018);
// The tabby "M" on the forehead, plus cheek stripes.
const forehead = (x, y) =>
  head(x, y) &&
  (inEllipse(x, y, 0.345, 0.475, 0.011, 0.04) ||
    inEllipse(x, y, 0.305, 0.48, 0.01, 0.035, 0.35) ||
    inEllipse(x, y, 0.385, 0.48, 0.01, 0.035, -0.35));
const cheeks = (x, y) =>
  head(x, y) &&
  (inEllipse(x, y, 0.2, 0.575, 0.035, 0.008, -0.15) ||
    inEllipse(x, y, 0.2, 0.6, 0.035, 0.008, 0.1) ||
    inEllipse(x, y, 0.49, 0.575, 0.035, 0.008, 0.15) ||
    inEllipse(x, y, 0.49, 0.6, 0.035, 0.008, -0.1));

const layers = [
  [CUSHION, (x, y) => inEllipse(x, y, 0.5, 0.8, 0.42, 0.12)],
  [FUR, body], // curled body
  [FUR_DARK, bodyStripe],
  [FUR, tail], // tail wrapped around the front
  [FUR_DARK, tailRing],
  [FUR_DARK, (x, y) => inEllipse(x, y, 0.26, 0.81, 0.06, 0.042)], // dark tail tip
  [FUR, (x, y) => inTri(x, y, [0.2, 0.47], [0.22, 0.31], [0.33, 0.42]) || inTri(x, y, [0.36, 0.42], [0.47, 0.31], [0.49, 0.47])], // ears
  [EAR_IN, (x, y) => inTri(x, y, [0.225, 0.45], [0.235, 0.35], [0.3, 0.43]) || inTri(x, y, [0.39, 0.43], [0.46, 0.35], [0.465, 0.46])],
  [FUR, head],
  [FUR_DARK, forehead],
  [FUR_DARK, cheeks],
  [BELLY, (x, y) => inEllipse(x, y, 0.345, 0.635, 0.075, 0.045)], // muzzle
  [INK, (x, y) => inEyeArc(x, y, 0.285, 0.555) || inEyeArc(x, y, 0.405, 0.555)],
  [INK, (x, y) => inEllipse(x, y, 0.345, 0.615, 0.015, 0.01)], // nose
  [BLUSH, (x, y) => inCircle(x, y, 0.24, 0.62, 0.022) || inCircle(x, y, 0.45, 0.62, 0.022)],
  [HEART, (x, y) => inHeart(x, y, 0.73, 0.3, 0.065)],
];

function render(size) {
  const SS = 4; // supersampling for smooth edges
  const px = Buffer.alloc(size * size * 3);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const acc = [0, 0, 0];
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (i + (sx + 0.5) / SS) / size;
          const y = (j + (sy + 0.5) / SS) / size;
          let c = BG;
          for (const [color, hit] of layers) if (hit(x, y)) c = color;
          acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2];
        }
      }
      const o = (j * size + i) * 3;
      for (let k = 0; k < 3; k++) px[o + k] = Math.round(acc[k] / (SS * SS));
    }
  }
  return px;
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

function png(size) {
  const px = render(size);
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let j = 0; j < size; j++) {
    raw[j * (size * 3 + 1)] = 0; // filter: none
    px.copy(raw, j * (size * 3 + 1) + 1, j * size * 3, (j + 1) * size * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = new URL('../public/icons/', import.meta.url);
mkdirSync(out, { recursive: true });
for (const [name, size] of [['icon-512.png', 512], ['icon-192.png', 192], ['apple-touch-icon.png', 180]]) {
  writeFileSync(new URL(name, out), png(size));
  console.log('wrote', name);
}
