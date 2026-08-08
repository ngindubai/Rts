import { tileHash } from '../rng';

/**
 * Seeded value noise with fractal Brownian motion. Deterministic for a
 * given seed: the lattice values come from an integer hash of the
 * lattice coordinates and the seed, never from a stateful RNG.
 */

function latticeValue(ix: number, iy: number, seed: number): number {
  return tileHash(ix, iy, seed) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

export function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);
  const v00 = latticeValue(ix, iy, seed);
  const v10 = latticeValue(ix + 1, iy, seed);
  const v01 = latticeValue(ix, iy + 1, seed);
  const v11 = latticeValue(ix + 1, iy + 1, seed);
  const top = v00 + (v10 - v00) * fx;
  const bottom = v01 + (v11 - v01) * fx;
  return top + (bottom - top) * fy;
}

/** Fractal noise in [0, 1], `octaves` layers, base wavelength `scale` tiles. */
export function fbm(x: number, y: number, seed: number, scale: number, octaves = 4): number {
  let amp = 1;
  let freq = 1 / scale;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * freq, y * freq, seed + o * 1013);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}
