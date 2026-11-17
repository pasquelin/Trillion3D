/**
 * The foliage's door to the core: what a world reads of the placement's queries while their code
 * may be absent — the checks of a ray's and a box's inputs, made at the call (`rayQuery`,
 * `boxQuery`) — and the types of a model's surface, of the queries' answers and of the record a world
 * keeps of its queries (`SurfaceWalk`). The surfaces and
 * their queries are the `modelSurface` family's (`./surfaceCode.ts`), fetched by the first
 * `model.surface()`; the module's word is read through `world/engine.ts`, its life through
 * `life/engine.ts`.
 */
export { boxQuery, rayQuery } from './surfaceInputs.ts'
export type { ModelSurface } from './modelSurface.ts'
export type {
  OverlapBox,
  SurfaceHit,
  SurfaceOverlap,
  SurfaceQueryOptions,
} from './surfaceQueries.ts'
export type { SurfaceWalk } from './surfaceWalk.ts'
