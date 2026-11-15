/**
 * The physics' light door to the rest of the engine, in the browser: the world's physics made
 * (`createWorldPhysics`), the raycast's words and reads the world's queries and the sound's traces
 * write and read, the view origin's cast the shadows read, and the fields by name's types. Every
 * file it reaches is in the base download already; the session, the worker and the WebAssembly host
 * load behind the code families (`check:module-borders`).
 */
export { createWorldPhysics } from './worldPhysics.ts'
export {
  asksPhysics,
  hitFloat,
  physicsRaycast,
  writeCast,
  writeCastChannel,
  type PhysicsRaycastOptions,
} from './raycast.ts'
export { rayHitDistance, type ViewOriginCast } from './viewOriginCast.ts'
export type {
  PhysicsByName,
  PhysicsField,
  PhysicsFieldInput,
  PhysicsFieldValue,
} from './physicsByName.ts'
