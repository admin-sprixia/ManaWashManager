/** The membership cards' art (branding/membership-card), shared by the splash and the sign-in screens. */

/** The lotus: [angle in degrees, length and half-width as parts of its height], back petals first. */
export const LOTUS_PETALS = [
  [-66, 0.6, 0.2],
  [66, 0.6, 0.2],
  [-44, 0.8, 0.24],
  [44, 0.8, 0.24],
  [-21, 0.94, 0.26],
  [21, 0.94, 0.26],
  [0, 1, 0.27],
] as const;

/** How the petals are painted on the night indigo, everywhere. */
export const LOTUS_PAINT = {
  fill: '#AFC0FF',
  fillOpacity: 0.07,
  stroke: '#C6D2FF',
  strokeOpacity: 0.24,
  strokeWidth: 1.1,
} as const;

/** One petal pointing up from its foot at 0,0. */
export function lotusPetal(len: number, wid: number): string {
  return `M0 0C${wid} ${-len * 0.32} ${wid * 0.62} ${-len * 0.8} 0 ${-len}C${-wid * 0.62} ${-len * 0.8} ${-wid} ${-len * 0.32} 0 0Z`;
}

/** Fine water lines across `w`, between y0 and y1; the middle ones are the brightest. */
export function waterLines(
  w: number,
  y0: number,
  y1: number,
  lines = 6,
): { d: string; opacity: number }[] {
  return Array.from({ length: lines }, (_, i) => {
    const f = i / (lines - 1);
    let d = '';
    for (let x = 0; x <= w + 12; x += 12) {
      const u = x / w;
      const y = y0 + (y1 - y0) * f + 14 * Math.sin(u * Math.PI * 1.7 + f * 1.3) - 10 * u * (1 - f);
      d += `${x === 0 ? 'M' : 'L'}${x} ${y.toFixed(1)}`;
    }
    return { d, opacity: 0.5 + 0.5 * Math.sin(f * Math.PI) };
  });
}

/** The night sky's stars: [x, y] as parts of the screen, size in px, and when each comes out on the splash (ms). */
export const STARS = [
  [0.14, 0.12, 2.4, 100],
  [0.27, 0.075, 1.7, 320],
  [0.8, 0.1, 2.6, 200],
  [0.91, 0.22, 1.8, 460],
  [0.07, 0.31, 1.6, 640],
  [0.62, 0.055, 1.5, 720],
  [0.45, 0.14, 1.4, 540],
  [0.72, 0.19, 1.4, 860],
  [0.2, 0.215, 1.5, 780],
  [0.95, 0.42, 1.7, 580],
  [0.05, 0.52, 1.5, 900],
  [0.93, 0.6, 1.6, 400],
  [0.12, 0.7, 2, 260],
  [0.84, 0.76, 2.2, 160],
  [0.33, 0.79, 1.5, 820],
  [0.63, 0.735, 1.4, 960],
  [0.36, 0.93, 1.7, 500],
  [0.7, 0.95, 1.5, 680],
] as const;
