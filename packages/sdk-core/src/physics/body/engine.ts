/**
 * The body part's light door to the rest of the engine: the body a node declares — its option
 * (`PhysicsOption`, a body's or a soft body's), its physics (`ObjectPhysics`), a group's body read
 * off its option (`groupBodyOf`), its matter (`physicsMatterOf`, which the build's reading of the
 * materials reads) and a material's preset of it, a height field's shape — and a body's collision:
 * its channels and options, which the scene's objects, the spring arm and the queries read, and a
 * channel's bit, which the controls' arm reads. The body part's files stand at the module's root
 * (`../options.ts`, `../objectPhysics.ts`, `../groupBody.ts`, `../matter.ts`,
 * `../collisionChannels.ts`) until the tree move joins them to this folder; its door is here
 * already, so the objects reach neither the worker's words nor another part
 * (`check:module-borders`).
 */
export type {
  PhysicsBodyOptions,
  PhysicsHeightField,
  PhysicsMaterialPreset,
  PhysicsOption,
} from '../options.ts'
export { groupBodyOf } from '../groupBody.ts'
export { ObjectPhysics } from '../objectPhysics.ts'
export { physicsMatterOf } from '../matter.ts'
export {
  channelIndex,
  type CollisionChannel,
  type CollisionEnabled,
  type CollisionOptions,
} from '../collisionChannels.ts'
