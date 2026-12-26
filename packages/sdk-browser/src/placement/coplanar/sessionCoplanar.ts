import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { askLiftedSlots } from '../../frame/prepare/layerGrowth.ts'
import { depthLayerSlots } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'
import { rootBlended } from '../../geometry/selection/collectBlend.ts'
import { rootSource } from '../hidden.ts'
import {
  createCoplanarLayers,
  DEEPEST_PLACED_LAYER,
  type CoplanarLayers,
  type CoplanarSource,
} from './coplanarLayers.ts'
import { flatFacesOf } from './flatFaces.ts'
import { placedAgain, placedAgainSince } from './placedAgain.ts'
import { notePlaced, placedOrder } from './placedOrder.ts'
import { eachRootAt } from '../../frame/render/movedNode.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { renumberCoplanar } from './coplanarRanks.ts'
import { holdRanks, keptBefore } from '../ranks/rankMap.ts'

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
  placed: (rank) => placedOrder(rootSource(rt.layout.selectionRoots[rank])),
  drawnOver: (rank) => drawnOver(rt.layout.selectionRoots[rank]),
})

/** Whether `root` is drawn over the faces it lies on: a runtime primitive whose pages carry a layer of their own — line quads,
 *  one coplanar layer over the faces they outline (`LINE_DEPTH_LAYER`, `../../geometry/runtime/runtimePrimitive.ts`). */
const drawnOver = (root: Roots[number] | undefined) =>
  !!root?.runtime && (root.pages[0]?.depthLayer ?? 0) > 0

/** The placements of the nodes that left the scene and came back since count `from` looked at again:
 *  the scene placed them last, whether a row of theirs was written or none. O(them); every root once
 *  the journal no longer holds them all. The count read up to. */
function followPlaced(rt: WebgpuPagesRuntime, layers: CoplanarLayers, from: number) {
  const to = placedAgain()
  if (from === to) return to
  const { selectionRoots } = rt.layout,
    tree = Object3D._treeOf(rt.setup.source),
    look = (rank: number) => layers.place(rank)
  if (!placedAgainSince(from, (slot) => eachRootAt(rt.layout, tree, slot, look)))
    for (let rank = 0; rank < selectionRoots.length; rank++) look(rank)
  return to
}

/**
 * THE SESSION'S COPLANAR LAYERS (`coplanarLayers.ts`): a placement is looked at when its root joins the session (`layOut`, in
 * the order of their ranks), when a row is seated on another object (`seated`), and when its root moves, is shown or hidden,
 * or its object's `renderOrder` changes (`looked`), and when its node left the scene and came back (`followPlaced`); two of equal order show the one the scene placed later (`placedOrder`),
 * whatever order their roots joined the session in; the layers that changed
 * are written into the placements' records before the cut reads them (`flushCoplanarLayers`). The primitives the detector does
 * not read — compiled ones, which carry no flat-face table yet, blended or deformed surfaces — stay on layer 0, a compiled one's
 * clusters on the layers the compiler stacked its surfaces to; lines take the deepest layer a face is drawn on, placed or
 * compiled (`drawnOver`, `compiled`), their own lifting them over every face.
 */
function createSessionCoplanar(rt: WebgpuPagesRuntime) {
  let layers: CoplanarLayers = createCoplanarLayers(sourceOf(rt))
  let known = 0,
    compiled = 0,
    placed = placedAgain()
  // The deepest layer of a primitive's own clusters, read once a primitive: its pages are shared by all its placements.
  const own = new WeakMap<readonly { depthLayer: number }[], number>()
  /** Root `rank` joined: the deepest layer its own clusters are drawn on, a line's left out — its own is over them. */
  const ownLayer = (rank: number) => {
    const root = rt.layout.selectionRoots[rank]
    if (!root || drawnOver(root)) return
    let layer = own.get(root.pages)
    if (layer === undefined) own.set(root.pages, (layer = depthLayerSlots(root.pages) - 1))
    compiled = Math.max(compiled, layer)
  }
  // The layers follow every compaction of the roots' ranks: the roots that stay keep their serials
  // and layers (`renumberCoplanar`), the deepest own layer is read again of them, and the roots
  // looked at are those that stay, so none is laid again from none.
  holdRanks(rt.layout, 'coplanar', ({ roots }) => {
    renumberCoplanar(layers, roots)
    compiled = 0
    for (let rank = 0; rank < known; rank++) if (roots.of(rank) >= 0) ownLayer(rank)
    known = keptBefore(roots, known)
  })
  return {
    get layers() {
      return layers
    },
    /** The deepest layer the compiler stacked the own surfaces of a primitive the session holds to — a decal compiled onto a
     *  face —, which the placements drawn over the faces reach over too. */
    get compiled() {
      return compiled
    },
    /** Placement `rank` seated on another object: it arrives anew, above every placement before it — placed again
     *  (`notePlaced`). */
    seated(rank: number) {
      const node = rootSource(rt.layout.selectionRoots[rank])
      if (node) notePlaced(node)
      layers.place(rank)
    },
    /** Placement `rank` moved, shown or hidden, or its order changed. */
    looked: (rank: number) => layers.move(rank),
    /** The roots the session holds now looked at: those that joined it take their serials in rank order; the roots laid
     *  again from none, every one; then the placements placed again since (`followPlaced`). */
    layOut(count: number) {
      if (count < known) {
        layers = createCoplanarLayers(sourceOf(rt))
        known = compiled = 0
      }
      for (let rank = known; rank < count; rank++) {
        layers.place(rank)
        ownLayer(rank)
      }
      known = count
      placed = followPlaced(rt, layers, placed)
    },
  }
}

export type SessionCoplanar = ReturnType<typeof createSessionCoplanar>

/** Whether a clamp was already said: once a session. */
const said = new WeakSet<object>()

/**
 * The layers the session's changes moved, written: each placement whose layer changed marked in the records
 * (`placementInfo.mark`), a group deeper than the layers said once through the engine's diagnostics; then the indirect slots
 * of a layer deeper than the session's granted asked (`askLiftedSlots`), until they are.
 */
export function flushCoplanarLayers(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const coplanar = (rt.vis.coplanar ??= createSessionCoplanar(rt))
  coplanar.layOut(rt.layout.selectionRoots.length)
  if (coplanar.layers.pending) {
    const { placementInfo } = rt.layout.clusters
    const done = coplanar.layers.flush((rank) => placementInfo.mark(rank), coplanar.compiled)
    if (done.clamped && !said.has(coplanar)) {
      said.add(coplanar)
      rt.diag.engineDiagnostic(
        'coplanar-layers-clamped',
        `Objects stacked in one plane past ${DEEPEST_PLACED_LAYER} layers share the last`,
        { kind: 'warning', clamped: done.clamped, layers: DEEPEST_PLACED_LAYER },
      )
    }
  }
  // The slots the lifted placements lack, asked while they lack them — a refusal asked again once
  // its wait is out (`askLiftedSlots`).
  askLiftedSlots(rt, device, coplanar.layers.deepest)
}
