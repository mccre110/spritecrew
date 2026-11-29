// Each teammate has a profile color, so they're easy to tell apart. New hires get a random one
// (server side); older bots without one get a stable color from their id.
export const PALETTE = ['#7c3aed', '#db2777', '#ea580c', '#ca8a04', '#16a34a', '#0d9488', '#0284c7', '#4f46e5', '#c026d3', '#dc2626', '#65a30d', '#475569'];

const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
export const colorOf = (b) => (/^#[0-9a-f]{6}$/i.test(b?.color || '') ? b.color : PALETTE[hash(b?.id || '') % PALETTE.length]);

// Darken a hex color a little for the gradient's far end.
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v * f));
  return `rgb(${c.join(',')})`;
}
// Light colors need dark initials to stay readable.
const light = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 170;
};
export function avatarStyle(b) {
  const c = colorOf(b);
  return { background: `linear-gradient(135deg, ${c}, ${shade(c, 0.62)})`, color: light(c) ? '#1a1205' : 'white' };
}
