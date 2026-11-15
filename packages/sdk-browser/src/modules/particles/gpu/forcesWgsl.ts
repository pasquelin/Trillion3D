// The forces of a particle's step (`particlesWgsl.ts`), one fragment a module: a step compiles the
// fragments of the modules its emitter uses and no other (`moduleSet.ts`).
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { mixWord } from '../../../../../math/src/wgsl/sampling.ts'
import { rotateByQuaternion } from '../../../../../math/src/wgsl/quaternion.ts'

/** A point of the emitter's frame in the particles' frame: turned by the emitter and placed at it
 *  (a local-space pool's step stands at zero, unturned). */
export const EMITTER_POINT_WGSL = wgslBlock(
  'EMITTER_POINT_WGSL',
  [rotateByQuaternion],
  `
fn emitterPoint(p: vec3f, s: Step) -> vec3f { return s.stands + rotateByQuaternion(s.orientation, p); }`,
)

/** The lattice's period, in cells: the field repeats past it, so its drift can be wrapped on the
 *  processor and never loses the GPU's precision (`stepWords.ts`). */
export const CURL_PERIOD = 256

/**
 * The curl of three gradient noises, each the lattice's gradients interpolated by the quintic fade
 * (Perlin 2002) with its derivative taken exactly: `curl(x)` at a point of lattice units, the
 * noises' seed `seed`. A divergence-free field, so particles swirl in eddies and never gather
 * (Bridson 2007). Each corner's hash (`mixWord`, over its cell and the seed) gives the three noises'
 * gradients, ten bits a component.
 */
export const CURL_NOISE_WGSL = wgslBlock(
  'CURL_NOISE_WGSL',
  [mixWord],
  `
fn latticeGradient(word: u32) -> vec3f {
 return vec3f(f32(word & 1023u), f32((word >> 10u) & 1023u), f32((word >> 20u) & 1023u)) * (2.0 / 1023.0) - 1.0;
}
fn curlNoise(x: vec3f, seed: u32) -> vec3f {
 let cell = floor(x);
 let f = x - cell;
 let fade = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
 let slope = 30.0 * f * f * (f * (f - 2.0) + 1.0);
 var g0 = vec3f(0.0);
 var g1 = vec3f(0.0);
 var g2 = vec3f(0.0);
 for (var c = 0u; c < 8u; c++) {
  let corner = vec3u(c & 1u, (c >> 1u) & 1u, c >> 2u);
  let at = (bitcast<vec3u>(vec3i(cell)) + corner) & vec3u(${CURL_PERIOD - 1}u);
  let key = mixWord(seed ^ (at.x * 73856093u) ^ (at.y * 19349663u) ^ (at.z * 83492791u));
  let words = vec3u(mixWord(key), mixWord(key ^ 0x85ebca6bu), mixWord(key ^ 0xc2b2ae35u));
  let d = f - vec3f(corner);
  let on = corner == vec3u(1u);
  let w3 = select(1.0 - fade, fade, on);
  let dw3 = select(-slope, slope, on);
  let w = w3.x * w3.y * w3.z;
  let dw = vec3f(dw3.x * w3.y * w3.z, w3.x * dw3.y * w3.z, w3.x * w3.y * dw3.z);
  let a = latticeGradient(words.x);
  let b = latticeGradient(words.y);
  let e = latticeGradient(words.z);
  g0 += dw * dot(a, d) + w * a;
  g1 += dw * dot(b, d) + w * b;
  g2 += dw * dot(e, d) + w * e;
 }
 return vec3f(g2.y - g1.z, g0.z - g2.x, g1.x - g0.y);
}`,
)

/** The force texts of a step, each a statement on `a` (the acceleration at the particle), `x` (its
 *  place) and `dead` (whether it dies), in the order the step runs them. */
export const FORCE_TEXT = {
  curlNoise: `a += params.curlStrength * curlNoise(x * params.curlFrequency + s.pan, params.curlSeed);`,
  attractor: `{
  let toward = emitterPoint(params.attractor, s) - x;
  let distance = length(toward);
  // Within the radius, the falloff's power of what is left of it; beyond, nothing (\`pow(0, 0)\` is no number).
  let left = 1.0 - distance / params.attractorRadius;
  let reach = select(1.0, select(0.0, pow(left, params.attractorFalloff), left > 0.0), params.attractorRadius > 0.0);
  a += select(vec3f(0.0), toward / distance, distance > 0.0) * params.attraction * reach;
  dead = dead || distance < params.killRadius;
 }`,
  vortex: `{
  let axis = rotateByQuaternion(s.orientation, params.vortexAxis);
  let across = x - emitterPoint(params.vortexCenter, s);
  let off = across - axis * dot(across, axis);
  let distance = length(off);
  a -= select(vec3f(0.0), off / distance, distance > 0.0) * params.vortexPull;
 }`,
}

/** The exact move under the acceleration `a` and a linear drag toward the wind's velocity: with
 *  `k` the drag and the wind's resistance and `f = a + resistance·wind` the pull, `v' = v·e^(−k·dt)
 *  + f·shed` and `dx = v·shed + f·(dt − shed)/k`, `shed = (1 − e^(−k·dt))/k`, written in the shares
 *  of `dt` they are — `(dt − shed)/(k·dt²)` by its series `1/2 − x/6 + x²/24` while `x = k·dt` is
 *  small (below 0.1, where the series is as near as the 32-bit difference, which cancels below it),
 *  and `shed/dt = 1 − x·(dt − shed)/(k·dt²)` from it, so a small drag under gravity, and none, move
 *  as exactly as a large one; past it, `shed/dt = (1 − e^(−x))/x`, never 1 less a number near 1,
 *  which 32 bits round to 0 under a large drag (at `x = 2^25`: the drag would take nothing) —.
 *  The velocity moves by what pulls it less what the drag takes, `v' = v + (f·dt − v·k·dt)·shed/dt`:
 *  it settles at `f/k` however `shed/dt` rounds, and reads no exponential below `x = 0.1`. As
 *  `v·e^(−k·dt) + f·shed`, it would settle `1/(k·dt)` times as far from `f/k` as the GPU's
 *  exponential is from the true one — WGSL lets it be three units of its last place off. Past
 *  `x = 16`, where a step keeps less of the velocity, `e^(−16)`, than 32 bits tell from 1
 *  (`2^−23`), it moves as that law: `1 − x·shed/dt` would keep the velocity's last place as it
 *  rounds, of either sign, where the law keeps its share `e^(−x)`, and the law's rest,
 *  `f·shed/(1 − e^(−x))`, is `f/k` there however the exponential rounds. Without drag,
 *  `x += (v + a·dt/2)·dt`, `v += a·dt`. */
export const moveText = (drag: boolean) =>
  drag
    ? `let pull = a + params.resistance * s.wind;
 let kt = (params.drag + params.resistance) * dt;
 let fall = exp(-kt);
 let small = kt < 0.1;
 let late = select((kt - 1.0 + fall) / (kt * kt), 0.5 - kt / 6.0 + kt * kt / 24.0, small);
 let early = select((1.0 - fall) / kt, 1.0 - kt * late, small);
 var dx = (v * early + pull * (dt * late)) * dt;
 v = select(v + (pull * dt - v * kt) * early, v * fall + pull * (dt * early), kt > 16.0);`
    : `var dx = (v + 0.5 * a * dt) * dt;
 v += a * dt;`

/** A turn of the place about the vortex's axis by its speed over `dt`, and of the velocity with it,
 *  after the move and before the collision, which reads it as part of the move. */
export const VORTEX_TURN_TEXT = `{
  let axis = rotateByQuaternion(s.orientation, params.vortexAxis);
  let centre = emitterPoint(params.vortexCenter, s);
  let across = x - centre;
  let along = axis * dot(across, axis);
  let off = across - along;
  let angle = params.vortexSpeed * dt;
  let cosine = cos(angle);
  let sine = sin(angle);
  x = centre + along + off * cosine + cross(axis, off) * sine;
  let spun = v - axis * dot(v, axis);
  v += spun * (cosine - 1.0) + cross(axis, spun) * sine;
 }`

/** Death inside the kill volume — a box of half size `killExtent`, or a sphere of radius
 *  `killExtent.x` where `killSphere` is set —, outside it where `killInvert` is set. */
export const KILL_VOLUME_TEXT = `{
  let local = x - emitterPoint(params.killCenter, s);
  let back = rotateByQuaternion(s.orientation * vec4f(-1.0, -1.0, -1.0, 1.0), local);
  let inside = select(all(abs(back) <= params.killExtent), dot(back, back) <= params.killExtent.x * params.killExtent.x, params.killSphere != 0.0);
  dead = dead || (inside != (params.killInvert != 0.0));
 }`
