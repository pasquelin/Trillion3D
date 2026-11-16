// A sprite's picture played as a flipbook (`ParticleFlipbook`), as Niagara's sprite vertex factory
// reads a sub-image index (`NiagaraSpriteVertexFactory.ush`, `SubImageSize`): the frame a slot's
// particle shows — from its life, its age, or a draw at its birth —, the places of that frame and of
// the next in the picture's grid, and the share of the next a blend takes.
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import type { DrawModules } from './moduleSet.ts'
import { BIRTH_RANDOM_WGSL } from './spawnWgsl.ts'

/** The bindings of the picture and its sampler in the draw's group. */
export const PICTURE_BINDINGS_TEXT = `@group(0) @binding(4) var picture: texture_2d<f32>;
@group(0) @binding(5) var pictureSampler: sampler;`

/** The birth number of the particle in slot `slot`: births land on the ring slot after slot, in
 *  step with their numbers from 0, so it is the last birth before the ring's next (`draw.born`)
 *  that fell on its slot — a flipbook's frame and a mesh's tumble are drawn from it. */
export const BIRTH_OF_WGSL = wgslBlock(
  'BIRTH_OF_WGSL',
  [],
  `
fn birthOf(slot: u32) -> u32 { return draw.born - 1u - (draw.born - 1u - slot) % draw.capacity; }`,
)

/** The frame of each mode at share `life` of the particle's life, its age `p.position.w`: once
 *  round the frames over the life, `rate` frames a second, or one drawn at birth; from its start
 *  frame, drawn at birth from its range. */
const FRAME_OF: Record<Exclude<DrawModules['flipbook'], 'none'>, string> = {
  life: 'start + life * draw.flip.z',
  rate: 'start + p.position.w * draw.flip.w',
  random: 'floor(draws.y * draw.flip.z)',
}

/**
 * The frame of a slot's particle (`frameOf`), drawn as its newborn was, from its birth number and
 * the pool's seed (`birthWords`, a stream of its own): births land on the ring slot after slot, in
 * step with their numbers from 0, so a slot's particle is the last birth before the ring's next
 * (`draw.born`) that fell on it. `frameUvs` places a corner of the sprite in the frame and in the
 * next, round the frames, each frame a cell of the grid read row after row from the top left —
 * half a frame added before the row is taken, as Unreal's bias keeps a whole frame off the cell's
 * edge.
 */
export const flipbookWgsl = (mode: Exclude<DrawModules['flipbook'], 'none'>) =>
  wgslBlock(
    `flipbookWgsl(${mode})`,
    [BIRTH_RANDOM_WGSL, BIRTH_OF_WGSL],
    `
fn frameOf(slot: u32, p: Particle, life: f32) -> f32 {
  let draws = unitsOf(birthWords(birthOf(slot), draw.seed, 4u));
  let start = mix(draw.startFrame.x, draw.startFrame.y, draws.x);
  return ${FRAME_OF[mode]};
}
fn cellOf(frame: f32) -> vec2f {
  let row = floor((frame + 0.5) / draw.flip.x);
  return vec2f(frame - row * draw.flip.x, row);
}
fn frameUvs(frame: f32, corner: vec2f) -> vec4f {
  let frames = draw.flip.z;
  let a = floor(frame - frames * floor(frame / frames));
  let b = select(a + 1.0, 0.0, a + 1.0 >= frames);
  let uv = vec2f(0.5 + 0.5 * corner.x, 0.5 - 0.5 * corner.y);
  return vec4f(cellOf(a) + uv, cellOf(b) + uv) / draw.flip.xyxy;
}`,
  )

/** The vertex text that hands the fragment its frames: their places, and the share of the second
 *  a blend takes. */
export const frameText = (m: DrawModules) =>
  m.flipbook === 'none'
    ? ''
    : `
  let frame = frameOf(slot, p, life);
  o.frames = frameUvs(frame, o.corner);${m.frameBlend ? '\n  o.blend = fract(frame);' : ''}`

/** The texel a fragment covers with: the picture's at its frame — blended into the next's —, or a
 *  round disc's opacity, white. */
export const texelText = (m: DrawModules) =>
  m.flipbook === 'none'
    ? 'vec4f(1, 1, 1, saturate(1 - dot(in.corner, in.corner)))'
    : m.frameBlend
      ? 'mix(textureSample(picture, pictureSampler, in.frames.xy), textureSample(picture, pictureSampler, in.frames.zw), in.blend)'
      : 'textureSample(picture, pictureSampler, in.frames.xy)'

/** The vertex output's members a flipbook adds (`PARTICLE_OUT`): its frames' places, the blend. */
export const frameOut = (m: DrawModules) =>
  m.flipbook === 'none'
    ? []
    : ['@location(3) frames: vec4f', ...(m.frameBlend ? ['@location(4) blend: f32'] : [])]
