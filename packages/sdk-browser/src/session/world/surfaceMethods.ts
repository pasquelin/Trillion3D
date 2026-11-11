import type { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { families } from '../host/families.ts'
import type { LoadedModel } from './models/loadedModel.ts'
import type {
  OverlapBox,
  SurfaceHit,
  SurfaceOverlap,
  SurfaceQueryOptions,
} from '../../foliage/surfaceQueries.ts'

/** The queries a world answers at once of the surfaces its models hold (`model.surface()`),
 *  `models` the loaded models its scene holds now: the code is the surfaces' family's, which a
 *  query never fetches — none read, none arrived. */
export function surfaceMethods(models: () => ReadonlySet<LoadedModel>) {
  return {
    /**
     * The nearest triangle a world ray meets of the surfaces the scene's models hold, at once — as
     * the reference's line trace against complex collision, which a foliage brush places by —: each
     * model shown whose surface was read (`await model.surface()`), a model's instances at each copy
     * drawn, either face; `null` for none, and before any surface was read.
     * @param ray - The world ray; its direction need not be unit.
     * @param options - `objects`, `skip` and `reach` (above 0) as `raycast` reads them.
     * @throws `INVALID_RAYCAST_REACH` for a reach not above 0.
     */
    raycastNow(ray: Ray, options?: SurfaceQueryOptions): SurfaceHit | null {
      const code = families.modelSurface.arrived ? families.modelSurface.get() : undefined
      return code ? code.raycastNow(models(), ray, options) : null
    },
    /**
     * The first triangle a world box meets of the surfaces the scene's models hold, at once — as
     * the reference's `OverlapBlockingTestByChannel` against complex collision, which a foliage
     * type's collision with the world tests —: each model as `raycastNow` tests it; `null` for none.
     * @param box - Its `center`, `halfExtents` and `rotation` (a unit quaternion; none, the world's
     *   axes).
     * @throws `INVALID_OVERLAP` for half extents that are no finite numbers of 0 or more.
     */
    overlapNow(box: OverlapBox, options?: SurfaceQueryOptions): SurfaceOverlap | null {
      const code = families.modelSurface.arrived ? families.modelSurface.get() : undefined
      return code ? code.overlapNow(models(), box, options) : null
    },
  }
}
