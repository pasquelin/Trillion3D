// The words a pool's step reads: `Step`, rewritten every image (`stepWords.ts`), and `Params`, the
// emitter's modules, rewritten when the page changes them (`paramWords.ts`). One table each, for
// the shader's struct and the words written into it.
import { fieldLayout } from '../../../gpu/core/fieldLayout.ts'
import { wgslStruct } from '../../../../../math/src/wgsl/decl.ts'

/** The image's step of one pool, an entry of its arena's round (`arena.ts`, `stepEncode.ts`): the
 *  acceleration in the particles' frame and the time; the ring's births — first slot, count,
 *  capacity, the workgroups of the births `bound` folds — and the first birth's number; where the
 *  emitter stood at the last step (`stood`) and stands now (`stands`), its turn and the velocity a
 *  newborn inherits, all in the particles' frame; the pool's word in the image's counts, or
 *  `NO_TALLY` (`poolCount.ts`); the hash's seed; the wind in the particles' frame and the curl noise's
 *  drift, in lattice cells; the size the image is drawn in at the top left of the scene's depth
 *  (`drawnWidth`, `drawnHeight`, in the room the vectors leave), which a colliding step reads the
 *  depth by (`collisionWgsl.ts`); then where the pool lies in its arena — its member, the first of
 *  its slots, of its partial windows and of its curves' and its mesh's rows in the tables —, the
 *  first workgroup of its births in its set's dispatch (`emitStart`), and its set's starts in the
 *  partials (`setStart`) and entries (`setCount`). Padded to a slot of 256 bytes: a set's entries
 *  are bound from their first at a dynamic offset. */
const STEP_FIELDS = [
  ['acceleration', 'vec3f'],
  ['dt', 'f32'],
  ['first', 'u32'],
  ['count', 'u32'],
  ['capacity', 'u32'],
  ['groups', 'u32'],
  ['stood', 'vec3f'],
  ['born', 'u32'],
  ['stands', 'vec3f'],
  ['seed', 'u32'],
  ['orientation', 'vec4f'],
  ['inherit', 'vec3f'],
  ['tally', 'u32'],
  ['wind', 'vec3f'],
  ['drawnWidth', 'f32'],
  ['pan', 'vec3f'],
  ['drawnHeight', 'f32'],
  ['member', 'u32'],
  ['base', 'u32'],
  ['partials', 'u32'],
  ['emitStart', 'u32'],
  ['setStart', 'u32'],
  ['setCount', 'u32'],
  ['curves', 'u32'],
  ['mesh', 'u32'],
  ['room', 'array<vec4f,6>'],
] as const
export const STEP = fieldLayout('Step', STEP_FIELDS)
export const STEP_STRUCT = wgslStruct('Step', [], STEP.wgsl)

/** The emitter's modules (`../../../../../sdk-core/src/modules/particles/particleModules.ts`): the shape's sizes
 *  (`spawnWgsl.ts`) and offset, the sprite's aspect; the cone's frame and the cosine of its half
 *  angle; the ranges a newborn is drawn from; the two colours; the forces' words; the collision's
 *  restitution, one less its friction, radius scale and bias, depth bounds, and whether it kills. */
const PARAMS_FIELDS = [
  ['shape', 'vec4f'],
  ['offset', 'vec3f'],
  ['aspect', 'f32'],
  ['coneU', 'vec3f'],
  ['cosSpread', 'f32'],
  ['coneV', 'vec3f'],
  ['coneAxis', 'vec3f'],
  ['lifetime', 'vec2f'],
  ['speed', 'vec2f'],
  ['size', 'vec2f'],
  ['normalSpeed', 'vec2f'],
  ['rotation', 'vec2f'],
  ['spin', 'vec2f'],
  ['colorA', 'vec4f'],
  ['colorB', 'vec4f'],
  ['drag', 'f32'],
  ['resistance', 'f32'],
  ['curlStrength', 'f32'],
  ['curlFrequency', 'f32'],
  ['attractor', 'vec3f'],
  ['attraction', 'f32'],
  ['attractorRadius', 'f32'],
  ['attractorFalloff', 'f32'],
  ['killRadius', 'f32'],
  ['curlSeed', 'u32'],
  ['vortexCenter', 'vec3f'],
  ['vortexSpeed', 'f32'],
  ['vortexAxis', 'vec3f'],
  ['vortexPull', 'f32'],
  ['killCenter', 'vec3f'],
  ['killInvert', 'f32'],
  ['killExtent', 'vec3f'],
  ['killSphere', 'f32'],
  ['collide', 'vec4f'],
  ['collideBounds', 'f32'],
  ['collideKill', 'f32'],
] as const
export const PARAMS = fieldLayout('Params', PARAMS_FIELDS)
export const PARAMS_STRUCT = wgslStruct('Params', [], PARAMS.wgsl)

/** A colliding pool's view of an image (`collisionWgsl.ts`): the view's clip matrix from the pool's
 *  frame and its inverse, a slot of its own beside its step's, read through its set's scene depth
 *  group. */
export const SIGHT = fieldLayout('Sight', [
  ['clip', 'mat4x4f'],
  ['unclip', 'mat4x4f'],
] as const)
export const SIGHT_STRUCT = wgslStruct('Sight', [], SIGHT.wgsl)

/** One set's head in a round of an arena (`planWgsl.ts`): its first entry among the round's and
 *  their count, where its starts lie in the partials, and its dispatch's slot in the arena's
 *  arguments. */
export const SET_HEAD = fieldLayout('SetHead', [
  ['first', 'u32'],
  ['count', 'u32'],
  ['starts', 'u32'],
  ['args', 'u32'],
] as const)
export const SET_HEAD_STRUCT = wgslStruct('SetHead', [], SET_HEAD.wgsl)
