/** What the build's generators print of the physics, in the browser: the physics' state and its
 *  options' rules, which the objects' defaults read (`scripts/build/shared-rules/objectMakers.ts`).
 *  Only a file under `scripts/build/` imports it, and no bundle reaches it
 *  (`check:module-borders`). */
export { physicsState } from './worldPhysicsState.ts'
export { WORLD_PHYSICS_RULES } from './worldPhysicsOptions.ts'
