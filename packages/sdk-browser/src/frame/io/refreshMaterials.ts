import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import {
  isAssignment,
  type AlphaChange,
  type SurfaceAssignment,
} from '../../placement/engineSceneUpdates.ts'
import {
  recordsOfMeshes,
  sourceSurface,
  wearDeclaration,
  type PageSurface,
} from '../../geometry/pages/surface.ts'
import { shadowsFollowSurfaces } from '../../lighting/shadows/casters/followChanges.ts'
import type { PageMaterials } from '../../geometry/pages/pageMesh.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import { pagesBlend, surfaceBlends } from '../../geometry/selection/collectBlend.ts'
import { blendRefusal } from '../../blend/growth.ts'
import {
  classMoveWearers,
  movesPasses,
  moveWebgpuClasses,
} from '../../placement/append/classMove.ts'
import { sourcePrimitive } from '../../placement/append/classMoves.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/** What `source`'s pass reads of the surface it wears once `alpha` is written: the one an
 *  assignment gives it, or its own in the mode `alpha` moves it to. */
function surfaceAfter(alpha: AlphaChange, source: DrawSource) {
  if (isAssignment(alpha)) return alpha.meshes.get(source) as PageSurface
  const { transmission, water } = sourceSurface(source)
  return { transparent: alpha.to === 'blend', transmission, water }
}

/** Why a drawable no rows place enters, leaves or takes another surface in the blended pass no
 *  more inside the session: the open laid that pass out, and only a source its rows place joins
 *  the session again. */
const LAID_OUT_AT_OPEN =
  'its forward pass is laid out when the session opens, and no rows place it to join it again'

/** Why a drawable whose primitive the compiler cut into the blended pass (`clustered-blend`)
 *  leaves it for no surface: written or given an opaque one, it would stay blended. */
const COMPILED_BLENDED = 'its primitive was compiled into the blended pass, which it never leaves'

/**
 * Opaque and masked clusters are drawn by the same visibility passes, told apart by the flag and
 * cutoff the cluster records' writer rereads off the surface (`../../geometry/cluster/infoWrite.ts`),
 * a resolve class a material changed into compiled before the image that draws it
 * (`../loop/framePipelines.ts`): a material moves between them in place. A drawable moved into or
 * out of the blended pass — or, drawn blended, given another surface, which its copies wear —
 * joins the session again in its new class (`../../placement/append/classMove.ts`), the old class
 * drawn until the new one has joined. Refused by name, before any write: a drawable no rows place,
 * which no join takes (`LAID_OUT_AT_OPEN`), one whose primitive was compiled blended moved out of
 * that pass (`COMPILED_BLENDED`), and one moved into the blended pass of a session whose blend
 * pass was refused (`blendRefusal`). A drawable whose primitive the session does not draw yet joins
 * in what it wears when it comes.
 */
export function webgpuMaterialClassRefusal(rt: WebgpuPagesRuntime, alpha: AlphaChange) {
  if (!movesPasses(alpha)) return undefined
  for (const source of classMoveWearers(rt, alpha)) {
    const primitive = sourcePrimitive(rt, source)
    if (!primitive) continue
    const after = surfaceAfter(alpha, source)
    if (primitive.pass === 'clustered-blend' && !surfaceBlends(after)) return COMPILED_BLENDED
    const now = pagesBlend(primitive, sourceSurface(source)),
      then = pagesBlend(primitive, after)
    // Out of the blended pass before and after, or in it, its surface written in place.
    if ((!now && !then) || (now && then && !isAssignment(alpha))) continue
    if (!source.rows) return LAID_OUT_AT_OPEN
    const blend = then && blendRefusal(rt)
    if (blend) return blend
  }
  return undefined
}

/**
 * Surface records rewritten in place. When their values moved, the next frame writes their records
 * in the material table again (`follow`, `../../materials/table/materialTable.ts`, from the render's
 * scene inputs, `../render/render.ts`) — one record a surface, no item —, and the clusters' records
 * and the items only where what they read beside the record moved: a flag, a resolve class, which is
 * then compiled before the image that draws it (`shadeCensus`). When only their textures moved
 * (`values` false) — a video's frame, a canvas redrawn, a sampling —, no record reads them: the
 * render follows the headers and copies a moved picture into the pool itself
 * (`../render/render.ts`, `../../materials/virtual/live.ts`), which releases a held image; a picture
 * whose size changed takes a new slot there (`pictureSizes.ts`). Surfaces whose alpha moved (`alpha`) — between opaque and masked, or to another
 * cutoff — cut their shadow otherwise. Their clusters' records, or those of the meshes given
 * another surface (an assignment), are written again at the next frame: a record names its surface.
 * The drawables moved into or out of the blended pass join again in their new class
 * (`moveWebgpuClasses`).
 */
export function refreshWebgpuMaterials(rt: WebgpuPagesRuntime, values = true, alpha?: AlphaChange) {
  // Held on what they wore, no image shows the writes until their programs land: the shadows and the
  // scene follow then (`heldValuesTaken`, `../render/render.ts`). The next frame is drawn, to hold them.
  const held = values && rt.vis.materialTable.holdsWrites(rt.vis)
  if (alpha) {
    if (!held) {
      // The shadow pages over the clusters of the surfaces whose alpha moved are drawn again.
      shadowsFollowSurfaces(rt, new Set(alpha.surfaces as readonly PageSurface[]))
      // Every resident cluster's record is written again: it names its surface.
      rt.layout.clusters.infoEpoch++
    }
    rt.vis.shadeCensus?.moved()
    moveWebgpuClasses(rt, alpha)
  }
  // The scene revision moved: the next image follows the rewritten surfaces' records.
  if (held) rt.run.gate.resourcesChanged(CAUSE.materialChanged)
  else if (values) rt.run.gate.movedInPlace(CAUSE.materialChanged)
}

/** The records of the assigned meshes point to the surface each wears now (`wearSurface`),
 *  its variant for their geometry: a vertex-coloured one keeps its colours. */
export function wearWebgpuSurface(rt: WebgpuPagesRuntime, { meshes }: SurfaceAssignment) {
  for (const rec of recordsOfMeshes(rt.setup.allPages, meshes))
    wearDeclaration(rec, meshes.get(rec.drawSource!) as PageMaterials)
  rt.vis.shadeCensus?.moved(true)
}
