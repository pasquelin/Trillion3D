// The foliage's public face: a compiled model's surface (`model.surface()`) and the answers of the
// world's queries at once over the surfaces held (`world.raycastNow`, `world.overlapNow`), what a
// page's brush places foliage by (`../../index.ts`).
export type { ModelSurface } from './modelSurface.ts'
export type {
  OverlapBox,
  SurfaceHit,
  SurfaceOverlap,
  SurfaceQueryOptions,
} from './surfaceQueries.ts'
