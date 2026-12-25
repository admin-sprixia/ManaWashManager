// The Google Business Profile cover photo: a sunrise over the wet wash bay, the sun coming up
// behind the shop's name, in the brand's indigo with warm morning light.
//   node branding/google-cover/build-google-cover.mjs → google-cover.jpg (2048 × 1152, 16:9)
// Google crops the cover differently on phones and computers, so everything that matters sits in
// the middle band.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { outputDir } from '../lib/output.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = outputDir(HERE);
const W = 2048;
const H = 1152;
const HORIZON = 900;
const SUN = { x: W / 2, y: HORIZON + 10, r: 120 };

// Small seeded random, so the bubbles land in the same places on every build.
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

const rays = Array.from({ length: 28 }, (_, i) => {
  const a = Math.PI + (Math.PI * (i + 0.5)) / 28; // the upper half only
  const spread = 0.018 + rnd() * 0.02;
  const len = 1500;
  const p = (ang) => `${(SUN.x + Math.cos(ang) * len).toFixed(1)},${(SUN.y + Math.sin(ang) * len).toFixed(1)}`;
  const op = (0.03 + rnd() * 0.05).toFixed(3);
  return `<polygon points="${SUN.x},${SUN.y} ${p(a - spread)} ${p(a + spread)}" fill="url(#ray)" opacity="${op}"/>`;
}).join('\n');

const bubbles = Array.from({ length: 46 }, () => {
  // keep the middle (the name) clear: bubbles drift up the left and right thirds
  const side = rnd() < 0.5 ? 0 : 1;
  const x = side ? W * (0.74 + rnd() * 0.25) : W * (0.01 + rnd() * 0.25);
  const y = 80 + rnd() * (HORIZON - 120);
  const r = 6 + rnd() * rnd() * 46;
  const op = (0.25 + rnd() * 0.45).toFixed(2);
  return `<g opacity="${op}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="url(#bubble)" stroke="#E8ECFF" stroke-opacity="0.55" stroke-width="${Math.max(1, r / 14).toFixed(1)}"/>
<ellipse cx="${(x - r * 0.35).toFixed(1)}" cy="${(y - r * 0.4).toFixed(1)}" rx="${(r * 0.28).toFixed(1)}" ry="${(r * 0.16).toFixed(1)}" fill="#FFFFFF" opacity="0.8" transform="rotate(-35 ${(x - r * 0.35).toFixed(1)} ${(y - r * 0.4).toFixed(1)})"/></g>`;
}).join('\n');

// broken glints on the wet floor under the sun: short dashes that spread and fade towards us
const glints = Array.from({ length: 70 }, () => {
  const t = rnd();
  const y = HORIZON + 8 + t * t * (H - HORIZON - 20);
  const spread = 40 + (y - HORIZON) * 1.1;
  const x = SUN.x + (rnd() - 0.5) * 2 * spread * (0.3 + rnd() * 0.7);
  const w = 14 + rnd() * (30 + (y - HORIZON) * 0.35);
  const op = (0.65 * (1 - t) * (0.4 + rnd() * 0.6)).toFixed(2);
  return `<rect x="${(x - w / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${(1.5 + t * 3).toFixed(1)}" rx="2" fill="#FFE7B0" opacity="${op}"/>`;
}).join('\n');

const scene = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="${HORIZON}" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#060A22"/>
    <stop offset="0.30" stop-color="#0C1442"/>
    <stop offset="0.55" stop-color="#1B2878"/>
    <stop offset="0.74" stop-color="#3A4DB0"/>
    <stop offset="0.86" stop-color="#8A7FC4"/>
    <stop offset="0.94" stop-color="#F0B98A"/>
    <stop offset="1" stop-color="#FFE2B0"/>
  </linearGradient>
  <radialGradient id="glow" cx="${SUN.x}" cy="${SUN.y}" r="900" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#FFF4D6" stop-opacity="0.95"/>
    <stop offset="0.12" stop-color="#FFD58A" stop-opacity="0.65"/>
    <stop offset="0.35" stop-color="#F3A967" stop-opacity="0.25"/>
    <stop offset="1" stop-color="#F3A967" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="sun" cx="0.5" cy="0.5" r="0.5">
    <stop offset="0" stop-color="#FFFFFF"/>
    <stop offset="0.55" stop-color="#FFF6DA"/>
    <stop offset="1" stop-color="#FFD98F"/>
  </radialGradient>
  <radialGradient id="ray" cx="${SUN.x}" cy="${SUN.y}" r="1500" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#FFF1CF" stop-opacity="1"/>
    <stop offset="0.6" stop-color="#FFF1CF" stop-opacity="0.25"/>
    <stop offset="1" stop-color="#FFF1CF" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="floor" x1="0" y1="${HORIZON}" x2="0" y2="${H}" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#3A4DB0"/>
    <stop offset="0.35" stop-color="#1B2878"/>
    <stop offset="1" stop-color="#060A22"/>
  </linearGradient>
  <radialGradient id="reflect" cx="${SUN.x}" cy="${HORIZON}" r="520" gradientUnits="userSpaceOnUse" gradientTransform="translate(${SUN.x} ${HORIZON}) scale(1 0.42) translate(${-SUN.x} ${-HORIZON})">
    <stop offset="0" stop-color="#FFE2B0" stop-opacity="0.75"/>
    <stop offset="1" stop-color="#FFE2B0" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="bubble" cx="0.4" cy="0.35" r="0.7">
    <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.08"/>
    <stop offset="0.75" stop-color="#C4CCF0" stop-opacity="0.12"/>
    <stop offset="1" stop-color="#E8ECFF" stop-opacity="0.35"/>
  </radialGradient>
  <radialGradient id="vignette" cx="0.5" cy="0.45" r="0.75">
    <stop offset="0.6" stop-color="#060A22" stop-opacity="0"/>
    <stop offset="1" stop-color="#060A22" stop-opacity="0.55"/>
  </radialGradient>
  <linearGradient id="mist" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#E8ECFF" stop-opacity="0"/>
    <stop offset="0.6" stop-color="#FFF1DC" stop-opacity="0.22"/>
    <stop offset="1" stop-color="#FFF1DC" stop-opacity="0"/>
  </linearGradient>
  <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="18"/></filter>
  <filter id="blur40" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="40"/></filter>
</defs>
<rect width="${W}" height="${HORIZON}" fill="url(#sky)"/>
<g>${rays}</g>
<rect width="${W}" height="${H}" fill="url(#glow)"/>
<circle cx="${SUN.x}" cy="${SUN.y}" r="${SUN.r + 40}" fill="#FFE7B0" opacity="0.5" filter="url(#soft)"/>
<circle cx="${SUN.x}" cy="${SUN.y}" r="${SUN.r}" fill="url(#sun)"/>
<!-- the wet bay floor -->
<rect y="${HORIZON}" width="${W}" height="${H - HORIZON}" fill="url(#floor)"/>
<rect y="${HORIZON}" width="${W}" height="${H - HORIZON}" fill="url(#reflect)"/>
<g>${glints}</g>
<rect y="${HORIZON - 2}" width="${W}" height="3" fill="#FFF1DC" opacity="0.7"/>
<!-- spray mist rising off the floor -->
<rect y="${HORIZON - 260}" width="${W}" height="320" fill="url(#mist)" filter="url(#blur40)"/>
<g>${bubbles}</g>
<rect width="${W}" height="${H}" fill="url(#vignette)"/>
</svg>`;

const LOGO_W = 1180;
const logo = await sharp(readFileSync(join(HERE, '../sri-mana-wash-logo/sri-mana-wash-horizontal-on-dark.svg')), { density: 300 })
  .resize({ width: LOGO_W })
  .png()
  .toBuffer();
const { height: LOGO_H } = await sharp(logo).metadata();
const LOGO_TOP = 250;

const words = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<defs><filter id="sh" x="-10%" y="-50%" width="120%" height="200%"><feDropShadow dx="0" dy="3" stdDeviation="6" flood-color="#060A22" flood-opacity="0.6"/></filter></defs>
<g filter="url(#sh)" text-anchor="middle">
  <text x="${W / 2}" y="${LOGO_TOP + LOGO_H + 92}" font-family="Avenir Next" font-weight="600" font-size="60" letter-spacing="3" fill="#FFFFFF">Car &amp; Bike Wash · Kovur</text>
  <text x="${W / 2}" y="${LOGO_TOP + LOGO_H + 160}" font-family="Avenir Next" font-weight="500" font-size="40" letter-spacing="6" fill="#E8ECFF">OPEN EVERY DAY · 8 AM – 7 PM</text>
</g>
</svg>`;

const file = join(OUT, 'google-cover.jpg');
await sharp(Buffer.from(scene))
  .composite([
    { input: logo, left: Math.round((W - LOGO_W) / 2), top: LOGO_TOP },
    { input: Buffer.from(words), left: 0, top: 0 },
  ])
  .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
  .toFile(file);
console.log(file);
