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
import { placedAgain } from './placedAgain.ts'
import { slotsNotedSince } from '../../../../sdk-core/src/world/transform/slotJournal.ts'
import { eachRootAt } from '../../frame/render/movedNode.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { renumberCoplanar } from './coplanarRanks.ts'
import { holdRanks, keptBefore } from '../ranks/rankMap.ts'
import { placedSerial } from './placedSerial.ts'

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

/** The node root `rank` of the session draws. */
const nodeOf = (rt: WebgpuPagesRuntime, rank: number) => rootSource(rt.layout.selectionRoots[rank])

/** The keys root `rank` was placed with into `out` (`placedSerial`): what placed it, then the
 *  rank of its mesh and its row; a new number where nothing placed it when `fresh`, else none. */
function placedKeys(rt: WebgpuPagesRuntime, rank: number, out: Float64Array, fresh = false) {
  const root = rt.layout.selectionRoots[rank],
    placement = root?.placement
  const mesh = root?.pages[0]?.drawSource?.mesh ?? 0
  return placedSerial(out, rootSource(root), placement?.rows, placement?.index, mesh, fresh)
}

/** Where the keys of a root joining or seated are read, for the number its node takes. */
const keys = new Float64Array(2)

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
  order: (rank) => nodeOf(rt, rank)?.renderOrder ?? 0,
  drawnOver: (rank) => drawnOver(rt.layout.selectionRoots[rank]),
  placed: (rank, out) => placedKeys(rt, rank, out),
})

/** Whether `root` is drawn over the faces it lies on: a runtime primitive whose pages carry a layer of their own — line quads,
 *  one coplanar layer over the faces they outline (`LINE_DEPTH_LAYER`, `../../geometry/runtime/runtimePrimitive.ts`). */
const drawnOver = (root: Roots[number] | undefined) =>
  !!root?.runtime && (root.pages[0]?.depthLayer ?? 0) > 0

/** The deepest layer the own clusters of the root at a rank are drawn on, none (0) for a line — its own is over them —, read once a
 *  primitive: its pages are shared by all its placements. */
function ownLayers(rt: WebgpuPagesRuntime) {
  const own = new WeakMap<readonly { depthLayer: number }[], number>()
  return (rank: number) => {
    const root = rt.layout.selectionRoots[rank]
    if (!root || drawnOver(root)) return 0
    let layer = own.get(root.pages)
    if (layer === undefined) own.set(root.pages, (layer = depthLayerSlots(root.pages) - 1))
    return layer
  }
}

/** The placements of the nodes that left the scene and came back since count `from` looked at again:
 *  the scene placed them last, whether a row of theirs was written or none. O(them); every root once
 *  the journal no longer holds them all. The count read up to. */
function followPlaced(rt: WebgpuPagesRuntime, layers: CoplanarLayers, from: number) {
  const to = placedAgain.count
  if (from === to) return to
  const { selectionRoots } = rt.layout,
    tree = Object3D._treeOf(rt.setup.source),
    look = (rank: number) => layers.place(rank)
  if (!slotsNotedSince(placedAgain, from, (slot) => eachRootAt(rt.layout, tree, slot, look)))
    for (let rank = 0; rank < selectionRoots.length; rank++) look(rank)
  return to
}

/**
 * THE SESSION'S COPLANAR LAYERS (`coplanarLayers.ts`): a placement is looked at when its root joins the session (`layOut`), when a
 * row is seated on another object (`seated`), and when its root moves, is shown or hidden, or its object's `renderOrder` changes
 * (`looked`), and when its node left the scene and came back (`followPlaced`); two of equal order show the one the scene placed later (`placedSerial.ts`); the layers that changed are written into the placements' records before the cut reads them (`flushCoplanarLayers`). The primitives the detector does
 * not read — compiled ones, which carry no flat-face table yet, blended or deformed surfaces — stay on layer 0, a compiled one's
 * clusters on the layers the compiler stacked its surfaces to; lines take the deepest layer a face is drawn on, placed or
 * compiled (`drawnOver`, `compiled`), their own lifting them over every face.
 */
function createSessionCoplanar(rt: WebgpuPagesRuntime) {
  let layers: CoplanarLayers = createCoplanarLayers(sourceOf(rt))
  let known = 0,
    compiled = 0,
    placed = placedAgain.count
  /** Root `rank` placed, or seated on another object: its node takes its number now, where it holds
   *  none; the look reads it (`CoplanarSource.placed`). */
  const place = (rank: number) => {
    placedKeys(rt, rank, keys, true)
    layers.place(rank)
  }
  const ownLayer = ownLayers(rt)
  // The layers follow every compaction of the roots' ranks: the roots that stay keep their serials
  // and layers (`renumberCoplanar`), the deepest own layer is read again of them, and the roots
  // looked at are those that stay, so none is laid again from none.
  holdRanks(rt.layout, 'coplanar', ({ roots }) => {
    renumberCoplanar(layers, roots)
    compiled = 0
    for (let rank = 0; rank < known; rank++)
      if (roots.of(rank) >= 0) compiled = Math.max(compiled, ownLayer(rank))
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
    /** Placement `rank` seated on another object: looked at again with the number that object was
     *  placed with — a row let go and taken again by an object placed before keeps it under those
     *  placed after. */
    seated: place,
    /** Placement `rank` moved, shown or hidden, its order changed, or its row taken by another
     *  object — a recycled row, a spare one first used —: its keys read again when it is looked at. */
    looked: (rank: number) => layers.move(rank),
    /** The roots the session holds now looked at: those that joined it take the serials their nodes were placed with
     *  (`placedSerial.ts`), whatever order their loads ended in; the roots laid again from none, every one; then
     *  the placements placed again since (`followPlaced`). */
    layOut(count: number) {
      if (count < known) {
        layers = createCoplanarLayers(sourceOf(rt))
        known = compiled = 0
      }
      for (let rank = known; rank < count; rank++) {
        place(rank)
        compiled = Math.max(compiled, ownLayer(rank))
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
