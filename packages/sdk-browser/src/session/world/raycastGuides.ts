import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import type { GuideIntersection } from '../../api/query/types.ts'
import type { GuidePicked } from '../../modules/guides/guidePick.ts'
import type { PickView } from '../../modules/guides/guidePickView.ts'
import { guidesHeld, type Guides } from '../../modules/guides/guideSet.ts'
import { families } from '../host/families.ts'
import type { CanvasPoint, Eye, RaycastOptions } from './raycast.ts'
import { drawnRect } from './viewRect.ts'
import type { ViewRect } from './views.ts'

const drawn: ViewRect = { x: 0, y: 0, width: 0, height: 0 }

/** The intersection a page reads of the guide a pick met: the handle it holds of it, the node of
 *  the piece met (`Guides.add`'s), the element, the world point and how far along the ray. */
function guideHit({ entry, piece, index, point, distance }: GuidePicked): GuideIntersection {
  return {
    guide: entry.handle!,
    object: piece.node ?? null,
    index,
    point: new Vector3(point[0], point[1], point[2]),
    distance,
  }
}

/**
 * The guide `given.guides` names at the canvas point `at` of the view `eye` — the ray through it
 * `ray`, its direction a unit vector, so a distance is in world units —, as the guides' own pick
 * takes it (`pickGuides`): within `linePixels` of the point when none is under it, nearer than
 * `reach`. With it, whether it is of the foreground, which wins before the scene. None for a world
 * that holds no guide; the guides' code — which every frame that shows one has fetched — fetched
 * first otherwise.
 */
export async function guideAt(
  guides: Guides,
  eye: Eye,
  at: CanvasPoint,
  ray: Ray,
  given: RaycastOptions,
) {
  if (!guidesHeld(guides)?.size) return null
  const code = families.guides.get() ?? (await families.guides.load())
  const { camera, canvas, viewport } = eye
  const view: PickView = { camera, aspect: 1, width: 0, height: 0, x: 0, y: 0 }
  code.readPickView(view, camera, canvas, drawnRect(canvas, viewport, camera, drawn), at)
  const met = code.pickGuides(guides, ray, view, {
    only: typeof given.guides === 'object' ? given.guides : undefined,
    tolerance: given.linePixels ?? 0,
    far: given.reach ?? Infinity,
  })
  return met && { hit: guideHit(met), foreground: met.foreground }
}
