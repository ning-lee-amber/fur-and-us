// Makes the app icons from the licensed watercolour artwork in art/cat.webp.
// The cat is trimmed, centred on white with a margin (so iPhone's rounded corners never cut it), and saved as PNGs.
// Run: node scripts/make-icons.mjs
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../art/cat.webp', import.meta.url));
const out = fileURLToPath(new URL('../public/icons/', import.meta.url));
mkdirSync(out, { recursive: true });

const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };
const MARGIN = 0.12; // empty space on each side, as a share of the icon size

// Cut away the white border around the drawing once, then reuse it for every size.
const trimmed = await sharp(src).flatten({ background: WHITE }).trim({ background: '#ffffff', threshold: 20 }).toBuffer();

for (const [name, size] of [['icon-512.png', 512], ['icon-192.png', 192], ['apple-touch-icon.png', 180]]) {
  const inner = Math.round(size * (1 - 2 * MARGIN));
  const art = await sharp(trimmed).resize(inner, inner, { fit: 'contain', background: WHITE }).toBuffer();
  await sharp({ create: { width: size, height: size, channels: 3, background: WHITE } })
    .composite([{ input: art, gravity: 'center' }])
    .png({ compressionLevel: 9 })
    .toFile(out + name);
  console.log('wrote', name);
}
