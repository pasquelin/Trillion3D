/**
 * THE SURFACES OF COMPILED MODELS ON THE PAGE, a family of their own (`../../session/host/families.ts`,
 * `modelSurface`): a model's collision surface read and held (`modelSurface.ts`, `model.surface()`),
 * and the queries a page makes of the surfaces held at once — a ray (`world.raycastNow`) and a box
 * (`world.overlapNow`, `surfaceQueries.ts`, `surfaceOverlap.ts`) —, as a brush places foliage on a
 * model and tests its room. A page that reads no surface downloads none of it.
 */
export { modelSurface, releaseSurface } from './modelSurface.ts'
export { raycastNow } from './surfaceQueries.ts'
export { overlapNow } from './surfaceOverlap.ts'
export { surfaceWalk } from './surfaceWalk.ts'
