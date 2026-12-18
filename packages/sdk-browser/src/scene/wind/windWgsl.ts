import { wgslFn, wgslStruct } from '../../../../math/src/wgsl/decl.ts'
import { rand3dPcg16 } from '../../../../math/src/wgsl/sampling.ts'
import { fieldLayout } from '../../gpu/core/fieldLayout.ts'

/** Cells the wind's lattice repeats over on each axis, a power of two: the drift held in cells
 *  (`offset`) wraps by it, so it never grows past what a `f32` holds finely, and the noise, hashed
 *  on the cell wrapped by it, does not jump where the drift wraps. */
export const WIND_PERIOD = 256

/** How far the swirls pull the wind's speed above and below its mean: by half, the speed between
 *  half and one and a half times it. */
export const WIND_SWIRL = 0.5

/**
 * THE WIND AT ONE IMAGE (`WindState`), as a shader reads it:
 *  - `direction`: the unit vector on the ground (x, z) the wind blows toward;
 *  - `offset`: how far the swirls drifted along it, in cells of the lattice, wrapped by
 *    `WIND_PERIOD`;
 *  - `speed`: metres per second between gusts;
 *  - `gust`: the gust under way, from 0 to 1, its rise and fall smooth;
 *  - `gustStrength`: the share of `speed` a gust at 1 adds;
 *  - `invScale`: one over the metres across a swirl, a lattice cell's side.
 */
export const WIND_STATE = fieldLayout('WindState', [
  ['direction', 'vec2f'],
  ['offset', 'vec2f'],
  ['speed', 'f32'],
  ['gust', 'f32'],
  ['gustStrength', 'f32'],
  ['invScale', 'f32'],
] as const)

/** A `WindState` as a member of a uniform's structure: aligned to 16 bytes, as WGSL asks of a
 *  structure inside a uniform. */
const STATE_MEMBER = { wgsl: WIND_STATE.name, words: WIND_STATE.words, align: 4 }

/** THE WIND A SHADER READS (`Wind`): the state at this image (`now`) and at the image before
 *  (`prev`), from which a moved vertex finds where it stood and its speed on screen. */
export const WIND = fieldLayout('Wind', [
  ['now', STATE_MEMBER],
  ['prev', STATE_MEMBER],
] as const)

/** The two structures' declarations, the state's first. */
const WIND_STATE_WGSL = wgslStruct(WIND_STATE.name, [], WIND_STATE.wgsl)
export const WIND_WGSL = wgslStruct(WIND.name, [WIND_STATE_WGSL], WIND.wgsl)

/** A cell's value from 0 to 1: the cell wrapped by `WIND_PERIOD`, hashed (`rand3dPcg16`). */
const WIND_HASH_WGSL = wgslFn(
  'windHash',
  [rand3dPcg16],
  `fn windHash(cell:vec2i)->f32{
 return f32(rand3dPcg16(vec3i(cell.x&${WIND_PERIOD - 1},cell.y&${WIND_PERIOD - 1},0)).x)/65535.0;
}`,
)

/** The value noise of the wind's swirls at `c`, in lattice cells, from 0 to 1: the four corners'
 *  values blended by the quintic fade, smooth in its first two derivatives. */
const WIND_NOISE_WGSL = wgslFn(
  'windNoise',
  [WIND_HASH_WGSL],
  `fn windNoise(c:vec2f)->f32{
 let i=vec2i(floor(c));let f=c-floor(c);
 let u=f*f*f*(f*(f*6.0-15.0)+10.0);
 let a=windHash(i);let b=windHash(i+vec2i(1,0));
 let d=windHash(i+vec2i(0,1));let e=windHash(i+vec2i(1,1));
 return mix(mix(a,b,u.x),mix(d,e,u.x),u.y);
}`,
)

/**
 * THE WIND AT A POINT (`windAt`): the air's velocity in metres per second on the ground (x, z)
 * at `p`, metres on the ground, by the wind `s`: along its direction, at its speed raised by the
 * gust under way, pulled up or down by the swirls — a value noise of cells `1 / invScale` metres
 * across that drifts along the direction (`offset`). Continuous in `p` and, as the state
 * advances, in time. A still wind reads no swirl: `direction · speed`, the same words as the whole
 * product, whose other factors are positive. Its TypeScript twin is `windAt.fixture.ts`.
 */
export const WIND_AT_WGSL = wgslFn(
  'windAt',
  [WIND_STATE_WGSL, WIND_NOISE_WGSL],
  `fn windAt(p:vec2f,s:WindState)->vec2f{
 if(s.speed==0.0){return s.direction*s.speed;}
 let n=windNoise(p*s.invScale-s.offset);
 return s.direction*(s.speed*(1.0+s.gustStrength*s.gust)*(1.0+${WIND_SWIRL}*(2.0*n-1.0)));
}`,
)
