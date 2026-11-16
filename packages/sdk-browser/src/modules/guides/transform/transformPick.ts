import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Ray } from '../../../../../sdk-core/src/world/math/volumes.ts'
import { pickGuides, type GuidePickAsk } from '../guidePick.ts'
import type { PickView } from '../guidePickView.ts'
import type { GuideHandle, Guides } from '../guideSet.ts'
import type { TransformPart } from './transformHandles.ts'
import type { TransformHandle } from './transformMath.ts'

/**
 * THE HANDLE UNDER THE POINTER, picked by the guides' own pick (`pickGuides`) as any caller picks
 * a guide, on the control's guides alone (`own`: the handles of the mode drawn, and each part that
 * turns with the view, as `transformCode.ts` draws them in the foreground) — as Unreal's editor
 * picks its widget before the world (`HWidgetAxis`, at `HPP_UI` above `HPP_World`) —, the part
 * whose mesh drew the piece met naming the handle. The ray against the faces of the shown parts
 * and the lines (`stemWidth`) as wide as they are drawn, the nearest met winning, whatever of the
 * world stands in front; met by none, the handle nearest the pointer within `tolerance` CSS pixels
 * of the view (`PickView`). A handle not drawn — no object held, no room under the guides'
 * ceiling — is not taken. Synchronous, on the CPU.
 */
export function createHandlePick(
  guides: Guides,
  parts: readonly TransformPart[],
  own: readonly GuideHandle[],
  tolerance: number,
) {
  const handles = new Map<Object3D, TransformHandle>(parts.map((part) => [part.mesh, part.handle]))
  const ask: GuidePickAsk = { only: own, tolerance, far: Infinity }
  return (ray: Ray, view: PickView): TransformHandle | null => {
    const node = pickGuides(guides, ray, view, ask)?.piece.node
    return (node && handles.get(node)) ?? null
  }
}
