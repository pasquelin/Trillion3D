/**
 * The body part's light door to the rest of the engine: the body a node declares — its option
 * (`PhysicsOption`, a body's or a soft body's), its physics (`ObjectPhysics`, `bodyOfNode` the
 * one a node holds, which the tyre marks read of a ground and the offset rows of a body that
 * moves), a group's body read off its option (`groupBodyOf`), a material's preset and the matter
 * of it (`presetMatterOf`, the default's for none), what a wheel's ground keeps of its tyre
 * (`readGroundMatter`, into its `GROUND` words, which the tyre marks and the vehicle sounds read
 * each step, of the mesh `groundMesh` names where the body changes), a height field's shape — and
 * a body's collision: its channels and options, which the scene's objects, the arm camera and the
 * queries read, and a channel's bit, which the controls' arm reads. The matter a body is made of (`../matter.ts`) is the physics' own, read by its family
 * alone: no door of the core reaches it. The body part's files stand at the module's root
 * (`../options.ts`, `../objectPhysics.ts`, `../groupBody.ts`, `../collisionChannels.ts`) until the
 * tree move joins them to this folder; its door is here already, so the objects reach neither the
 * worker's words nor another part (`check:module-borders`).
 */
export {
  presetMatterOf,
  type PhysicsBodyOptions,
  type PhysicsHeightField,
  type PhysicsMaterialPreset,
  type PhysicsOption,
} from '../options.ts'
export { groupBodyOf } from '../groupBody.ts'
export {
  GROUND,
  GROUND_WORDS,
  groundMesh,
  readGroundMatter,
  type GroundNamer,
} from '../groundMatter.ts'
export { bodyOfNode, ObjectPhysics } from '../objectPhysics.ts'
export { channelIndex, type CollisionChannel, type CollisionOptions } from '../collisionChannels.ts'
