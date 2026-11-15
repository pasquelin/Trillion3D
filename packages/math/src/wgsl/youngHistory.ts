import { luminance } from './color.ts'
import { wgslFn } from './decl.ts'

/*
 * THE YOUNG HISTORY'S FILTER LAW, one for every denoiser that spreads a pixel whose history is young over its neighbours: the screen
 * probes' young history and their integration's tonemap, the reflections' last filter of both surfaces and the traced translucency's
 * (`REFLECTION_YOUNG_FILTER_WGSL`), whose composition is the reference's spatial filter's — the pixel's own sample weighing one, a quiet
 * pixel's neighbours by the share's square, a disc of taps seeded per 2 × 2 block, `heavy` the share alone, their radiance pre-exposed
 * already — where the probes weigh their own by its images and turn their taps by the noise; the denoiser of the reflections' texels
 * tonemaps by `weightedTonemap` too (`reflectionDenoised`):
 * - `weightedTonemap`, `weightedUntonemap`: a radiance `c` tonemapped by `heavy`, c / (1 + heavy · L(c)), and back, held off the pole: one
 *   bright sample of a neighbour does not light the pixel; `heavy` carries the exposure where the radiance is not exposed, and how young the
 *   history is where the tonemap fades with it;
 * - `youngShare`: how young a history of `frames` images is against the `settled` it is settled at, 1 − frames / settled, one at none and
 *   nothing once settled; the neighbours weigh its square, so that the filter fades out as the history's own samples grow;
 * - `youngRadius`, `youngTaps`: the reach of the neighbours, `tile / √(frames + 1)`, and how many are read, `most / (frames + 1)` held to
 *   [`least`, `most`];
 * - `edgeWeight`: what a neighbour on the pixel's surface weighs, 2^(scale · away²) · across², `away` its distance to the pixel's plane
 *   over the depth (`scale` a negative exponent), `across` how far its normal agrees with the pixel's (one along it, nothing past the
 *   half angle).
 */

export const weightedTonemap = wgslFn(
  'weightedTonemap',
  [luminance],
  'fn weightedTonemap(c:vec3f,heavy:f32)->vec3f{return c/(1.0+heavy*luminance(c));}',
)

export const weightedUntonemap = wgslFn(
  'weightedUntonemap',
  [luminance],
  'fn weightedUntonemap(c:vec3f,heavy:f32)->vec3f{return c/max(1.0-heavy*luminance(c),1e-4);}',
)

export const youngShare = wgslFn(
  'youngShare',
  [],
  'fn youngShare(frames:f32,settled:f32)->f32{return 1.0-saturate(frames/settled);}',
)

export const youngRadius = wgslFn(
  'youngRadius',
  [],
  'fn youngRadius(tile:f32,frames:f32)->f32{return tile/sqrt(frames+1.0);}',
)

export const youngTaps = wgslFn(
  'youngTaps',
  [],
  'fn youngTaps(most:f32,least:f32,frames:f32)->u32{return u32(clamp(ceil(most/(frames+1.0)),least,most));}',
)

export const edgeWeight = wgslFn(
  'edgeWeight',
  [],
  'fn edgeWeight(scale:f32,away:f32,across:f32)->f32{return exp2(scale*away*away)*across*across;}',
)
