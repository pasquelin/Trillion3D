// The words a pool's step reads: `Step`, rewritten every image (`stepWords.ts`), and `Params`, the
// emitter's modules, rewritten when the page changes them (`paramWords.ts`). One table each, for
// the shader's struct and the words written into it.
import { fieldLayout } from '../../gpu/core/fieldLayout.ts'
import { wgslStruct } from '../../../../math/src/wgsl/decl.ts'

/** The image's step: the acceleration in the particles' frame and the time; the ring's births —
 *  first slot, count, capacity, the workgroups of the births `bound` folds — and the first birth's
 *  number; where the emitter stood at the last step (`stood`) and stands now (`stands`), its turn and the
 *  velocity a newborn inherits, all in the particles' frame; the pool's word in the image's counts
 *  (`poolCount.ts`); the hash's seed; the wind in the particles' frame and the curl noise's drift, in
 *  lattice cells; the view's clip matrix from the particles' frame and its inverse, and the size the
 *  image is drawn in at the top left of the scene's depth (`drawnWidth`, `drawnHeight`, in the
 *  room the vectors leave), which a colliding step reads the depth by (`collisionWgsl.ts`). */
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
  ['clip', 'mat4x4f'],
  ['unclip', 'mat4x4f'],
] as const
export const STEP = fieldLayout('Step', STEP_FIELDS)
export const STEP_STRUCT = wgslStruct('Step', [], STEP.wgsl)

/** The emitter's modules (`../../../../sdk-core/src/fluids/particleModules.ts`): the shape's sizes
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
