import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { createWorldRaycast } from './raycast.ts'
import type { Engine } from '../engine/types.ts'
import type { EngineHit, RayFilter, RayReach, RootTarget } from '../../api/query/types.ts'
import type { LoadedModel } from './models/loadedModel.ts'
import type { Guides } from '../../modules/guides/guideSet.ts'

/** A world's raycast over an engine that records what it is asked and answers `answer` (none by
 *  default), its scene holding the loaded `models`, its guides `guides`; no engine at all when
 *  `engine` is false. Its view is 400 pixels square, through a 50° camera at the origin or an
 *  orthographic one, overscanned by `overscan` (none by default). */
export function recordedRaycast({
  engine = true,
  answer = null,
  models = [],
  viewport,
  orthographic = false,
  overscan = 0,
  leftBehind,
  guides,
}: {
  engine?: boolean
  answer?: EngineHit | null
  models?: LoadedModel[]
  viewport?: { x: number; y: number; width: number; height: number }
  /** An orthographic camera, its box 4 units high, in place of the 50° one. */
  orthographic?: boolean
  overscan?: number
  /** What the world draws still though its scene lost it (`contents.leftBehind`). */
  leftBehind?: RootTarget[]
  /** The world's guides (`world.guides`). */
  guides?: Guides
} = {}) {
  const asked: Array<{ ray: Ray; filter?: RayFilter; bounds?: RayReach }> = []
  const castRay = (ray: Ray, filter?: RayFilter, bounds?: RayReach) => (
    asked.push({ ray, filter, bounds }),
    Promise.resolve(answer)
  )
  const canvas = { clientWidth: 400, clientHeight: 400, width: 400, height: 400 }
  const box = { left: -2, right: 2, top: 2, bottom: -2, overscan }
  const raycast = createWorldRaycast(
    () =>
      orthographic
        ? new Camera('orthographic', box)
        : new Camera('perspective', { fov: 50, overscan }),
    canvas as HTMLCanvasElement,
    () => null,
    () => (engine ? ({ castRay } as unknown as Engine) : undefined),
    () => models,
    async () => engine,
    () => viewport,
    () => leftBehind,
    guides,
  )
  return { raycast, asked }
}
