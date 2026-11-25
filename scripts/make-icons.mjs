// Draws the app icon (a silver tabby curled into a round ball, asleep, in a soft watercolour look) and writes PNGs.
// Original drawing made from simple shapes. Run: node scripts/make-icons.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BG = [255, 244, 233];
const FUR = [206, 202, 184]; // pale silver-beige
const STRIPE = [134, 130, 110]; // grey-olive tabby stripes
const WHITE = [250, 248, 242];
const EAR = [242, 150, 88]; // warm orange inside the ear
const INK = [78, 70, 58];
const NOSE = [236, 140, 120];
const BLUSH = [244, 178, 164];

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

// Soft, uneven "watercolour" tint: low-frequency waves nudge the colour a little.
const wash = (base, x, y, amount = 10) => {
  const n = Math.sin(x * 17 + y * 5) + Math.sin(y * 13 - x * 7) * 0.7 + Math.sin((x + y) * 31) * 0.3;
  return base.map((v) => Math.max(0, Math.min(255, Math.round(v + n * amount))));
};

// The body is one round ball.
const CX = 0.52, CY = 0.54, R = 0.36;
const polar = (x, y) => [Math.hypot(x - CX, y - CY) / R, Math.atan2(y - CY, x - CX)];
const body = (x, y) => polar(x, y)[0] <= 1;

// Tabby stripes wrap around the ball: bands that curve with the curl and fade out in places, like paint.
const stripe = (x, y) => {
  const [r, a] = polar(x, y);
  if (r > 0.96 || r < 0.42) return false;
  const band = Math.sin(a * 10 - r * 7 + Math.sin(r * 9) * 0.6);
  const width = 0.35 + 0.25 * Math.sin(a * 3 + 1);
  const breakUp = Math.sin(r * 13 + a * 2) > -0.55;
  return band > width && breakUp;
};
// Slightly darker rim gives the ball some roundness.
const rim = (x, y) => { const r = polar(x, y)[0]; return r > 0.93 && r <= 1; };

// Head tucked in at the upper left, nose pointing to the middle.
const head = (x, y) => inEllipse(x, y, 0.36, 0.36, 0.15, 0.125, 0.45);
// The tabby "M" on the forehead: three short marks fanning toward the ear.
const headStripe = (x, y) =>
  head(x, y) &&
  (inEllipse(x, y, 0.3, 0.3, 0.045, 0.011, 0.9) ||
    inEllipse(x, y, 0.27, 0.34, 0.05, 0.011, 0.7) ||
    inEllipse(x, y, 0.255, 0.385, 0.045, 0.011, 0.45));
const muzzle = (x, y) => inEllipse(x, y, 0.43, 0.42, 0.06, 0.045, 0.45);
const ear = (x, y) => inTri(x, y, [0.17, 0.33], [0.19, 0.15], [0.31, 0.25]);
const earIn = (x, y) => inTri(x, y, [0.19, 0.305], [0.2, 0.19], [0.28, 0.255]);
// Closed eye: a short curved line.
const eye = (x, y) => {
  const r = Math.hypot(x - 0.375, y - 0.31);
  return Math.abs(r - 0.042) < 0.0065 && y > 0.335 && x > 0.345 && x < 0.415;
};
// Small white front paws tucked under the chin.
const paws = (x, y) => inEllipse(x, y, 0.5, 0.36, 0.05, 0.03, -0.6) || inEllipse(x, y, 0.5, 0.47, 0.055, 0.03, 0.5);
// Tail curling round the top edge, with rings and a darker tip near the head.
const tail = (x, y) => { const [r, a] = polar(x, y); return r > 0.76 && r < 0.98 && a > -2.0 && a < -0.35; };
const tailRing = (x, y) => tail(x, y) && (Math.sin(polar(x, y)[1] * 20) > 0.35 || polar(x, y)[1] < -1.8);
const tailEdge = (x, y) => { const [r, a] = polar(x, y); return Math.abs(r - 0.76) < 0.012 && a > -2.0 && a < -0.35; };
// Pale fur where the belly shows in the middle of the curl.
const fold = (x, y) => inEllipse(x, y, 0.58, 0.49, 0.07, 0.035, 0.6);

const layers = [
  [(x, y) => wash(FUR, x, y), body],
  [(x, y) => wash([188, 184, 166], x, y), rim],
  [(x, y) => wash(STRIPE, x, y, 14), stripe],
  [(x, y) => wash([236, 232, 220], x, y, 5), fold],
  [(x, y) => wash(FUR, x, y), tail],
  [(x, y) => wash(STRIPE, x, y, 14), tailRing],
  [(x, y) => wash([170, 166, 148], x, y, 6), tailEdge],
  [(x, y) => wash(FUR, x, y), ear],
  [(x, y) => wash(EAR, x, y, 8), earIn],
  [(x, y) => wash([214, 210, 193], x, y), head],
  [(x, y) => wash(STRIPE, x, y, 12), headStripe],
  [(x, y) => wash(WHITE, x, y, 4), muzzle],
  [(x, y) => wash(WHITE, x, y, 4), paws],
  [INK, eye],
  [NOSE, (x, y) => inEllipse(x, y, 0.465, 0.39, 0.013, 0.01)],
  [BLUSH, (x, y) => inCircle(x, y, 0.37, 0.43, 0.019)],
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
          for (const [color, hit] of layers) if (hit(x, y)) c = typeof color === 'function' ? color(x, y) : color;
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
