// Draws the phone app's icons: a bottle cap, like the ones Ilse frames paintings with, and the house from the website's
// header. Run it again after a change: node scripts/make-app-icons.mjs. sharp comes with Next.js.
import sharp from 'sharp';

const edge = (r, c) => Array.from({ length: 504 }, (_, i) => { const a = (i / 504) * Math.PI * 2; const d = r * (1 + 0.05 * Math.cos(a * 21)); return `${i ? 'L' : 'M'}${(c + d * Math.cos(a)).toFixed(2)} ${(c + d * Math.sin(a)).toFixed(2)}`; }).join('') + 'Z';
const house = '<path d="M5.2 14.6 15.6 4.4c.4-.4.9-.3 1.3.1l10 10.3"/><path d="M7.6 13.2c-.3 4.4-.2 9-.1 14.1 5.6.3 11.4.2 17-.1.2-4.6.2-9.4-.2-13.9"/><path d="M13.2 27c-.2-3-.2-5.6.1-8.3 1.9-.2 3.7-.2 5.5.1.2 2.8.1 5.4 0 8.200"/><path d="M21.300 8.600c0-1.500 0-2.600.1-3.900h2.500c.1 2.100 0 4.200 0 6.400"/>';
const cap = (r, fill, line, ring) => `<path d="${edge(r, 256)}" fill="${fill}"/>${ring ? `<circle cx="256" cy="256" r="${r * 0.8}" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="${r * 0.045}"/>` : ''}<g transform="translate(256 252) scale(${(r / 32) * 1.06}) translate(-16.2 -16)" fill="none" stroke="${line}" stroke-width="2.300" stroke-linecap="round" stroke-linejoin="round">${house}</g>`;
const svg = (body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${body}</svg>`);

const icon = svg(`<rect width="512" height="512" fill="#fff"/>${cap(196, '#D6009A', '#fff', true)}`);
for (const [name, size] of [['icon-192', 192], ['icon-512', 512], ['apple-touch-icon', 180]]) await sharp(icon).resize(size).png({ palette: true }).toFile(`public/app-icons/${name}.png`);
// Android shows only the shape of this one, in the status bar.
await sharp(svg(`<mask id="m"><rect width="512" height="512" fill="#000"/>${cap(240, '#fff', '#000', false)}</mask><rect width="512" height="512" fill="#fff" mask="url(#m)"/>`)).resize(96).png().toFile('public/app-icons/badge.png');
