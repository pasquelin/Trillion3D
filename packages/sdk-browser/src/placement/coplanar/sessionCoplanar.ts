import { MAX_DEPTH_LAYER } from '../../../../sdk-core/src/lod/depthLayer.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { grantDepthLayers } from '../../frame/prepare/layerGrowth.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'
import { rootBlended } from '../../geometry/selection/collectBlend.ts'
import { rootSource } from '../hidden.ts'
import { createCoplanarLayers, type CoplanarLayers, type CoplanarSource } from './coplanarLayers.ts'
import { flatFacesOf } from './flatFaces.ts'

type Roots = WebgpuPagesRuntime['layout']['selectionRoots']

/** The root at `rank` and what it is drawn from, when the detector reads it: a runtime primitive's triangles, drawn opaque or
 *  cut out, held where it stands (no skin, no morph, no geometry the host rewrites), shown. */
function detected(roots: Roots, rank: number) {
  const root = roots[rank]
  const source = root?.pages[0]?.drawSource
  if (!root || !source || !root.runtime || root.parked || root.deformation) return undefined
  if (source.dynamic || rootBlended(root)) return undefined
  const node = rootSource(root) as Mesh | undefined
  return node?.primitive === 'triangles' ? { root, source } : undefined
}

/** What the detector reads of the session's roots (`CoplanarSource`). */
const sourceOf = (rt: WebgpuPagesRuntime): CoplanarSource => ({
  faces(rank) {
    const drawn = detected(rt.layout.selectionRoots, rank)
    return drawn && flatFacesOf(drawn.source.geometry)
  },
  shown(rank) {
    const drawn = detected(rt.layout.selectionRoots, rank)
    const side = drawn && surfaceOf(drawn.source.declaration).side
    return drawn?.root.doubleSided || side === 'double' ? 0 : side === 'back' ? -1 : 1
  },
  world: (rank) => rt.layout.selectionRoots[rank].world.elements,
  order: (rank) => rootSource(rt.layout.selectionRoots[rank])?.renderOrder ?? 0,
  drawnOver: (rank) => drawnOver(rt.layout.selectionRoots[rank]),
})

/** Whether `root` is drawn over the faces it lies on: a runtime primitive whose pages carry a layer of their own — line quads,
 *  one coplanar layer over the faces they outline (`LINE_DEPTH_LAYER`, `../../geometry/runtime/runtimePrimitive.ts`). */
const drawnOver = (root: Roots[number] | undefined) =>
  !!root?.runtime && (root.pages[0]?.depthLayer ?? 0) > 0

/**
 * THE SESSION'S COPLANAR LAYERS (`coplanarLayers.ts`): a placement is looked at when its root joins the session (`layOut`, in
 * the order of their ranks, which is the order they were placed in), when a row is seated on another object (`seated`: a new
 * serial), and when its root moves, is shown or hidden, or its object's `renderOrder` changes (`looked`); the layers that changed
 * are written into the placements' records before the cut reads them (`flushCoplanarLayers`). The primitives the detector does
 * not read — compiled ones, which carry no flat-face table yet, blended or deformed surfaces — stay on layer 0; lines take the
 * deepest layer held (`drawnOver`), their own lifting them over every face.
 */
export function createSessionCoplanar(rt: WebgpuPagesRuntime) {
  let layers: CoplanarLayers = createCoplanarLayers(sourceOf(rt))
  let known = 0
  return {
    get layers() {
      return layers
    },
    /** Placement `rank` seated on another object: it arrives anew, above every placement before it. */
    seated: (rank: number) => layers.place(rank),
    /** Placement `rank` moved, shown or hidden, or its order changed. */
    looked: (rank: number) => layers.move(rank),
    /** The roots the session holds now looked at: those that joined it take their serials in rank order; the roots laid
     *  again from none, every one. */
    layOut(count: number) {
      if (count < known) {
        layers = createCoplanarLayers(sourceOf(rt))
        known = 0
      }
      for (let rank = known; rank < count; rank++) layers.place(rank)
      known = count
    },
  }
}

export type SessionCoplanar = ReturnType<typeof createSessionCoplanar>

/** Whether a clamp was already said: once a session. */
const said = new WeakSet<object>()

/**
 * The layers the session's changes moved, written: each placement whose layer changed marked in the records
 * (`placementInfo.mark`), the indirect slots of a layer deeper than the session's granted (`grantDepthLayers`), a group deeper
 * than the layers said once through the engine's diagnostics. Nothing when no placement was looked at.
 */
export function flushCoplanarLayers(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const coplanar = (rt.vis.coplanar ??= createSessionCoplanar(rt))
  coplanar.layOut(rt.layout.selectionRoots.length)
  if (!coplanar.layers.pending) return
  const { placementInfo } = rt.layout.clusters
  const done = coplanar.layers.flush((rank) => placementInfo.mark(rank))
  if (done.deepest + 1 > rt.vis.drawLayerSlots)
    void grantDepthLayers(rt, device, [{ depthLayer: done.deepest }])
  if (done.clamped && !said.has(coplanar)) {
    said.add(coplanar)
    rt.diag.engineDiagnostic(
      'coplanar-layers-clamped',
      `Objects stacked in one plane past ${MAX_DEPTH_LAYER} layers share the last`,
      { kind: 'warning', clamped: done.clamped, layers: MAX_DEPTH_LAYER },
    )
  }
}
