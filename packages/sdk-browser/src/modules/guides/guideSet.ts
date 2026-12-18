import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import type { ColorInput } from '../../../../sdk-core/src/world/math/color.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { poseSourceOf } from '../../session/world/helperMark.ts'
import {
  followNode,
  objectPieces,
  placeGuide,
  type FollowedEntry,
  type GuidePiece,
} from './guideObject.ts'
import type { GuidePacking } from './guidePack.ts'
import {
  hexOf,
  shapeHandle,
  shapePiece,
  type GuideShape,
  type GuideShapeHandle,
} from './guideShape.ts'
import { families } from '../../session/host/families.ts'
import { createWeakList, type WeakList } from './weakList.ts'
import {
  gridHandle,
  gridLook,
  type GuideGridHandle,
  type GuideGridLook,
  type GuideGridLookInput,
} from './guideGrid.ts'

export type { GuideShapeHandle } from './guideShape.ts'
export type { GuideGridHandle, GuideGridLook, GuideGridLookInput } from './guideGrid.ts'

/**
 * Most vertices the guides of one world hold together: two per segment and two per point — a dot
 * is drawn as a whole instance, a segment's —, one per face corner. Derived from what holds them:
 * all of one layer's segments and dots live in one vertex buffer, two vertices an instance of
 * `GUIDE_INSTANCE_FLOATS` floats (36 bytes), and that buffer is held to the largest every WebGPU
 * device makes (`maxBufferSize`'s default, 268 435 456 bytes) — a mesh of some 2.5 million
 * triangles drawn as its edges. The buffers grow on demand to what is drawn, held to the device's
 * largest, each growth admitted by the memory budget (`./guidePass.ts`), which may refuse it.
 */
export const GUIDE_VERTEX_CEILING = 14_913_080

/** One set of guides a page drew; each setter answers the handle. */
export interface GuideHandle {
  /** Whether it is drawn; `setVisible` writes it. */
  readonly visible: boolean
  /** Shows or hides it, its vertices still counted against the ceiling. */
  setVisible(on: boolean): GuideHandle
  /** Places it: sixteen column-major numbers, or a matrix; a guide `add` drew then stops
   *  following its node. */
  setTransform(matrix: ArrayLike<number> | { elements: ArrayLike<number> }): GuideHandle
  /** Takes it out of the world, its vertices given back; a second call does nothing. */
  remove(): void
}

/** Where a guide is drawn: in the scene, hidden by what stands in front of it, or in the
 *  foreground — over the whole image —, the guides of the foreground hiding one another only; by
 *  every view of the world, or only by those that look through one camera. */
export interface GuideLayer {
  /** Over the whole image, hidden by no part of the scene. @defaultValue false */
  foreground?: boolean
  /** The camera of the only views that draw it — the world's own for its main view, a view's
   *  (`world.addView`) for that view —: what is sized or turned for one view, a gizmo's handles
   *  (`controls.transform`). Every view of the world draws it when unset. */
  camera?: Camera
}
/** Line segments to draw. */
export interface GuideLines extends GuideLayer {
  /** Two ends per segment, three numbers each. */
  positions: ArrayLike<number>
  /** Their colour; white by default. */
  color?: ColorInput
  /** One colour an end, three linear numbers each (`r`, `g`, `b`, as a colour's array form), in
   *  place of `color`: a segment shades from one end's to the other's. One count for each end
   *  `positions` holds, or refused with a `TypeError`; none by default, `color` drawn. */
  colors?: ArrayLike<number>
  /** Width on the screen, in CSS pixels, as every line of the engine. @defaultValue 1 */
  width?: number
}
/** Dots to draw. */
export interface GuidePoints extends GuideLayer {
  /** Three numbers per dot. */
  positions: ArrayLike<number>
  /** Their colour; white by default. */
  color?: ColorInput
  /** One colour a dot, three linear numbers each, in place of `color`; one count for each dot, or
   *  refused with a `TypeError`; none by default, `color` drawn. */
  colors?: ArrayLike<number>
  /** Side of each square dot on the screen, in CSS pixels. @defaultValue 4 */
  size?: number
}
/** A ground grid to draw (`Guides.grid`): its look, and the layer it is drawn in. */
export type GuideGridOptions = GuideGridLookInput & GuideLayer
/** How `Guides.add` reads an object. */
export interface GuideAddOptions extends GuideLayer {
  /** Width of its lines, in CSS pixels. @defaultValue 1 */
  width?: number
  /** Side of its dots, in CSS pixels. @defaultValue 4 */
  size?: number
  /** Its triangle meshes drawn too, flat in their colour: a gizmo's handles. @defaultValue false */
  faces?: boolean
}

/** The guides of one world, as a page draws them: `world.guides`; met as they are drawn by
 *  `world.raycast` asked its `guides`. */
export interface Guides {
  /** Most vertices the guides hold together (`GUIDE_VERTEX_CEILING`). */
  readonly ceiling: number
  /** Vertices held now, two per segment or dot and one per face corner, hidden guides included. */
  readonly vertexCount: number
  /** Draws line segments, two ends each; refused above the ceiling (`GUIDE_CEILING`). */
  lines(lines: GuideLines): GuideShapeHandle
  /** Draws square dots, one position each; refused above the ceiling (`GUIDE_CEILING`). */
  points(points: GuidePoints): GuideShapeHandle
  /**
   * Draws the line and point meshes of `object` — every `helper` builds them —, in their material
   * colours, its hidden nodes left out; its triangles only where `faces` asks, flat in their
   * colour. The guide follows the object — a light or camera helper, the node it shows — moved at
   * each image where that node moved, never otherwise.
   * @param options - `width` of its lines and `size` of its dots, in CSS pixels, its `faces`, and
   *   whether it is drawn in the `foreground`.
   */
  add(object: Object3D, options?: GuideAddOptions): GuideHandle
  /**
   * Draws a ground grid over the plane `y = 0` of its pose (`setTransform`; the world's ground
   * plane until then), as one surface the screen bounds: its lines computed pixel by pixel, of a
   * constant width on the screen, faded as they close up and towards the horizon
   * (`GuideGridLook`). It holds no vertex against the ceiling, whatever the ground it covers.
   * @param options - its look, each member its default where unset, and its layer.
   */
  grid(options?: GuideGridOptions): GuideGridHandle
  /** Removes every guide the page drew; a transform control's handles (`controls.transform`) and an
   *  arm camera's lag markers (`armDrawLagMarkers`) stay, the engine's own to draw and take away. */
  clear(): void
}

/** Refused: `count` more vertices past the `held` ones go above the ceiling. */
function assertRoom(held: number, count: number) {
  if (held + count > GUIDE_VERTEX_CEILING)
    throw new EngineError(
      'GUIDE_CEILING',
      `Guides would hold ${held + count} vertices, above the ceiling of ${GUIDE_VERTEX_CEILING}`,
      { held, asked: count, ceiling: GUIDE_VERTEX_CEILING },
    )
}

/** A transform control as the guides module's part `transform` switches it
 *  (`./transform/transform.ts`): its body made, or let go of — whether it had one —, what the page
 *  set kept. */
type TransformLife = { start(): void; stop(): boolean }

/**
 * THE GUIDES MODULE'S WORD ON ONE WORLD'S GUIDES, held by its set (`guidesGate`) and read live by
 * what draws, picks and fetches for them: `drawn` while the module runs — off, every guide of the
 * set is a declaration no view draws nor picks, no frame is asked for one, their code is never
 * fetched —, and `transform` while its part `transform` runs, the body of each transform control
 * drawn on the set (`controls`) started and stopped with it. Both on in a set no world switches.
 * The controls are held weakly (`createWeakList`): a control the page dropped with no body is let
 * go, as before the module; one with a body is held by its frame hook and its listeners, as ever,
 * and once the stop let that body go, by the set itself (`kept`) until the start gives it one
 * again or it is disposed — its handles come back whether the page kept it or not.
 */
interface GuidesGate {
  readonly drawn: boolean
  readonly transform: boolean
  readonly controls: WeakList<TransformLife>
  /** The controls whose body the part's stop let go, held strongly until its start. */
  readonly kept: Set<TransformLife>
  /** The module's word, written by its life alone (`createGuidesLife`): the controls stopped
   *  before the guides are drawn no more, started once they are drawn again; a turn of `drawn`
   *  moves the set's revision and asks a frame, the guides drawn no more letting go of their
   *  packings. */
  switch(drawn: boolean, transform: boolean): void
}

/** What a set holds, as its readers below read it: its guides, how many of them the module lets be
 *  drawn shown, and the module's word on it. */
type HeldGuides = {
  readonly entries: ReadonlySet<HeldEntry>
  readonly shown: () => number
  readonly gate: GuidesGate
}
/** The guide each handle draws, and the guides each set holds: what a pick reads
 *  (`./guidePick.ts`), the handles and the sets this module makes alone. */
const drawnBy = new WeakMap<GuideHandle, HeldEntry>(),
  heldBy = new WeakMap<Guides, HeldGuides>()
/** The guide `handle` draws, none for a handle no set made. */
export const guideOf = (handle: GuideHandle) => drawnBy.get(handle)
/** The guides `guides` holds now, none for a set `createGuideSet` did not make. */
export const guidesHeld = (guides: Guides) => heldBy.get(guides)?.entries
/** Whether `guides` holds a guide shown, in any view, its module running: what a pick fetches the
 *  guides' code for (`world.raycast`), never for guides all hidden, nor while the module is off. */
export const anyGuideShown = (guides: Guides) => !!heldBy.get(guides)?.shown()
/** The guides module's word on `guides` (`GuidesGate`), none for a set `createGuideSet` did not
 *  make. */
export const guidesGate = (guides: Guides) => heldBy.get(guides)?.gate
/** `handle` made a guide the engine draws for itself — a transform control's handles, an arm camera's lag markers —, which a
 *  page's `clear` leaves: what drew it takes it away (`remove`). */
export function engineGuide<H extends GuideHandle>(handle: H) {
  const entry = drawnBy.get(handle)
  if (entry) entry.engine = true
  return handle
}

/** What a guide's handle tells its set: `changed` asks for a frame, `turned` counts it shown or
 *  hidden, then asks one, `left` gives its vertices back. */
type HandleHearing = {
  changed: (entry: FollowedEntry) => void
  turned: (entry: FollowedEntry) => void
  left: (entry: FollowedEntry) => void
}

/** The handle of `entry`, held in `entries`, which it names (`HeldEntry.handle`), telling `on`. */
function guideHandle(
  entry: HeldEntry,
  entries: Set<FollowedEntry>,
  on: HandleHearing,
): GuideHandle {
  const handle: GuideHandle = {
    get visible() {
      return entry.visible
    },
    setVisible(visible) {
      if (entry.visible === visible || !entries.has(entry)) return handle
      entry.visible = visible
      on.turned(entry)
      return handle
    },
    setTransform(matrix) {
      entry.node = undefined
      const next = 'elements' in matrix ? matrix.elements : matrix
      if (placeGuide(entry, next) && entries.has(entry)) on.changed(entry)
      return handle
    },
    remove() {
      if (!entries.delete(entry)) return
      on.left(entry)
      on.changed(entry)
    },
  }
  entry.handle = handle
  drawnBy.set(handle, entry)
  return handle
}

/**
 * The guides of one layer seen through one camera, or through every one (`GuideLayer.camera`),
 * packed apart: a gizmo that follows its view every image packs its few handles, never the grid
 * beside it, nor another view's gizmo. `stamp` is the set's change count at its last change, which
 * its packing is read against; `shaped` the change at its last change of shape — a guide added,
 * removed, shown, hidden, placed, or rewritten at another count —, which packs it whole, the guides
 * rewritten since at their own count (`patched`) packed alone otherwise. Its `packing` is made and
 * written by the guides' code (`packGroup`, `./guidePack.ts`), never the core's; `drawn` counts its
 * instances and corners, counted again only once its shape moved past `counted`. `camera` is the
 * one its views look through, none for every view's: what a pick in a view reads.
 */
export type GuideGroup = {
  entries: Set<HeldEntry>
  /** Its grids (`Guides.grid`), shown or not: drawn each by a surface of its own, never packed. */
  grids: Set<HeldEntry>
  stamp: number
  shaped: number
  patched: Set<HeldEntry>
  packing?: GuidePacking
  drawn: number
  counted: number
  camera?: object
}
/** A guide with the group it is packed in, the handle the page holds of it, and whether the engine
 *  drew it for itself (`engineGuide`); a grid's look (`Guides.grid`), whose entry holds no piece. */
export type HeldEntry = FollowedEntry & {
  group: GuideGroup
  handle?: GuideHandle
  engine: boolean
  grid?: GuideGridLook
}
const newGroup = (camera?: object): GuideGroup => ({
  entries: new Set(),
  grids: new Set(),
  stamp: 0,
  shaped: 0,
  patched: new Set(),
  drawn: 0,
  counted: 0,
  camera,
})

/** The instances and face corners `group`'s visible guides draw, a grid one: zero for no group. */
function drawnOf(group: GuideGroup | undefined) {
  if (!group) return 0
  if (group.counted !== group.shaped) {
    group.counted = group.shaped
    group.drawn = 0
    for (const entry of group.entries)
      if (entry.visible && entry.grid) group.drawn++
      else if (entry.visible)
        for (const piece of entry.pieces)
          group.drawn += piece.ends.length / (piece.faces || piece.dots ? 3 : 6)
  }
  return group.drawn
}
/** The two layers of guides, the scene's (0) and the foreground's (1), of the views through
 *  `camera`, or of every view. */
const groupPair = (camera?: object) => [newGroup(camera), newGroup(camera)] as const
type GroupPair = ReturnType<typeof groupPair>

/** A guide of `pieces`, in the scene or the `foreground`, in `group`, following `node` if any. */
function newEntry(
  pieces: GuidePiece[],
  foreground: boolean,
  group: GuideGroup,
  node?: Object3D,
): HeldEntry {
  return {
    pieces,
    vertices: pieces.reduce((sum, piece) => sum + piece.vertices, 0),
    matrix: Float64Array.from(IDENTITY_MATRIX4),
    visible: true,
    foreground,
    node,
    group,
    handle: undefined,
    engine: false,
  }
}

/** The groups of the set: every view's, and each camera's, made at its first guide and kept while
 *  the camera lives — what its views compare their last image's change against —, each camera's
 *  pair also held weakly in a list a stop walks (`drop`), which keeps no camera alive. */
function createGuideGroups() {
  const shared = groupPair()
  const byCamera = new WeakMap<object, GroupPair>()
  const cameras = createWeakList<GroupPair>()
  /** The pair of `camera`, made if `make`; every view's without one. */
  const of = (camera: object | undefined, make = false) => {
    if (!camera) return shared
    let pair = byCamera.get(camera)
    if (!pair && make) {
      byCamera.set(camera, (pair = groupPair(camera)))
      cameras.add(pair)
    }
    return pair
  }
  return {
    of,
    /** Lets go of every group's packing — every view's and each living camera's, a camera's pair
     *  gone from the list once its camera is —, each made again whole by its next read
     *  (`packGroup`). */
    drop() {
      for (const group of shared) group.packing = undefined
      cameras.each((pair) => {
        for (const group of pair) group.packing = undefined
      })
    },
    /** The change the views through `camera` last saw moved: their groups' and every view's. */
    revisionFor(camera?: object) {
      const own = of(camera)
      const seen = Math.max(shared[0].stamp, shared[1].stamp)
      return own && own !== shared ? Math.max(seen, own[0].stamp, own[1].stamp) : seen
    },
    /** The visible guides of the scene, or of the `foreground`, every view's or those of `camera`
     *  alone, as instances and corners, packed again only when that group moved (`packGroup`): read
     *  by the guide pass, the guides' code arrived — a frame that shows one waits for it. */
    pack(foreground = false, camera?: object): GuidePacking {
      return families.guides.get()!.packGroup(of(camera)?.[Number(foreground)])
    },
    /** The grids of the scene, or of the `foreground`, every view's or those of `camera` alone,
     *  shown or not: none for a camera that holds no guide. */
    grids: (foreground: boolean, camera?: object) => of(camera)?.[Number(foreground)].grids,
    /** The instances and corners the scene's layer, or the `foreground`'s, draws in the views
     *  through `camera`: every view's guides and that camera's own. */
    drawn: (foreground: boolean, camera?: object) =>
      drawnOf(shared[Number(foreground)]) +
      (camera ? drawnOf(of(camera)?.[Number(foreground)]) : 0),
  }
}

/** What a set counts of its guides — the vertices held, how many are shown, its revision — and how a
 *  change is stamped on a guide's group and told to `onChange` (`changed`; `stamp` alone stamps,
 *  telling no one), with what its handles tell it (`on`). */
function createGuideCounts(onChange: () => void) {
  const count = { vertices: 0, shown: 0, revision: 0, grids: 0, layerGrids: [0, 0] }
  const stamp = (entry: HeldEntry) =>
    void (entry.group.stamp = entry.group.shaped = ++count.revision)
  const changed = (entry: FollowedEntry) => {
    stamp(entry as HeldEntry)
    onChange()
  }
  const on: HandleHearing = {
    changed,
    turned(entry) {
      count.shown += entry.visible ? 1 : -1
      changed(entry)
    },
    left(followed) {
      const entry = followed as HeldEntry
      count.vertices -= entry.vertices
      if (entry.visible) count.shown--
      if (entry.grid) {
        count.grids--
        count.layerGrids[Number(entry.foreground)]!--
      }
      entry.group.entries.delete(entry)
      entry.group.grids.delete(entry)
    },
  }
  /** `entry` drawn otherwise, its pieces as they were — a grid's look written, a piece rewritten
   *  in place —: its group's change moves, nothing packed again; a hidden or removed one asks
   *  nothing. */
  const restyled = (entry: HeldEntry) => {
    if (!entry.visible || !entry.group.entries.has(entry)) return
    entry.group.stamp = ++count.revision
    onChange()
  }
  return { count, stamp, changed, restyled, on }
}

/** The entries a set holds in `groups`, counted (`createGuideCounts`): what admits a guide against
 *  the ceiling, rewrites its piece and hears its handle (`on`), each change stamped on its group and
 *  told to `onChange`. */
function createGuideEntries(groups: ReturnType<typeof createGuideGroups>, onChange: () => void) {
  const entries = new Set<HeldEntry>()
  const { count, stamp, changed, restyled, on } = createGuideCounts(onChange)
  /** A guide of `pieces` held and counted in its layer's group, placed where its node stands. */
  const admit = (
    pieces: GuidePiece[],
    layer: GuideLayer,
    node?: Object3D,
    grid?: GuideGridLook,
  ) => {
    const foreground = layer.foreground === true
    const group = groups.of(layer.camera, true)![Number(foreground)]
    const entry = newEntry(pieces, foreground, group, node)
    assertRoom(count.vertices, entry.vertices)
    entries.add(entry)
    group.entries.add(entry)
    if (grid) {
      group.grids.add(Object.assign(entry, { grid }))
      count.grids++
      count.layerGrids[Number(foreground)]!++
    }
    count.vertices += entry.vertices
    count.shown++
    followNode(entry)
    changed(entry)
    return entry
  }
  /** `entry`'s one piece made `piece` (`GuideShapeHandle`): counted against the ceiling, its own
   *  vertices given back first; drawn in place where its count stays, else packed again with its
   *  group; a hidden one waits to be shown, a removed one is left. */
  const rewrite = (entry: HeldEntry, piece: GuidePiece) => {
    if (!entries.has(entry)) return
    assertRoom(count.vertices - entry.vertices, piece.vertices)
    const inPlace = piece.vertices === entry.vertices
    count.vertices += piece.vertices - entry.vertices
    entry.vertices = piece.vertices
    entry.pieces[0] = piece
    if (!entry.visible) return
    if (!inPlace) return changed(entry)
    entry.group.patched.add(entry)
    restyled(entry)
  }
  return {
    entries,
    vertices: () => count.vertices,
    grids: () => count.grids,
    /** The grids held in the scene's layer, or the `foreground`'s, whatever their camera. */
    layerGrids: (foreground: boolean) => count.layerGrids[Number(foreground)]!,
    shown: () => count.shown,
    revision: () => count.revision,
    /** The set's revision moved with no guide changed: what a turn of the module's word stamps. */
    turn: () => ++count.revision,
    stamp,
    on,
    admit,
    rewrite,
    restyled,
  }
}

/** The entries a set holds, the vertices they count, how many are shown, its revision and each
 *  group's packing: the guides a page opens, those that follow a node moved with it. */
function createGuideStore(onChange: () => void) {
  const groups = createGuideGroups()
  const counted = createGuideEntries(groups, onChange)
  const { entries, vertices, grids, stamp, on, admit, rewrite, restyled } = counted
  return {
    entries,
    vertices,
    held: () => vertices() + grids(),
    gridCount: grids,
    layerGrids: counted.layerGrids,
    shown: counted.shown,
    revision: counted.revision,
    turn: counted.turn,
    drop: groups.drop,
    revisionFor: groups.revisionFor,
    open(pieces: GuidePiece[], layer: GuideLayer, node?: Object3D): GuideHandle {
      return guideHandle(admit(pieces, layer, node), entries, on)
    },
    /** A guide `lines` or `points` drew, of `shape`, at `positions`, in `color` or `colors`. */
    openShape(
      shape: GuideShape,
      layer: GuideLayer & { color?: ColorInput; colors?: ArrayLike<number> },
      positions: ArrayLike<number>,
    ): GuideShapeHandle {
      const piece = shapePiece(shape, positions, hexOf(layer.color), layer.colors)
      const entry = admit([piece], layer)
      const handle = guideHandle(entry, entries, on)
      return shapeHandle(
        handle,
        () => entry.pieces[0]!,
        shape,
        (next) => rewrite(entry, next),
      )
    },
    /** A ground grid of `options` (`Guides.grid`): an entry of no piece, its look written in place. */
    openGrid(options: GuideGridOptions): GuideGridHandle {
      const look = gridLook(options)
      const entry = admit([], options, undefined, look)
      return gridHandle(guideHandle(entry, entries, on), look, () => restyled(entry))
    },
    /**
     * Moves each shown guide that follows a node to where the node stands now: called once per
     * frame, before it draws (`../../frame/schedule/render.ts`). A node that stood still moves nothing;
     * one that moved moves its group's revision, and asks for no frame of its own; a destroyed one is
     * let go (`followNode`).
     */
    follow() {
      for (const entry of entries) if (entry.visible && followNode(entry)) stamp(entry)
    },
    pack: groups.pack,
    grids: groups.grids,
    drawn: groups.drawn,
  }
}

/** The guides module's word on a set over `store` (`GuidesGate`), a turn told to `onChange`; and
 *  the change the views through a camera last saw moved, frozen while the guides are not drawn and
 *  moved at each turn, so a view held on its image draws it again. */
function createGuideGate(store: ReturnType<typeof createGuideStore>, onChange: () => void) {
  let drawn = true,
    transform = true,
    turnedAt = 0
  const controls = createWeakList<TransformLife>(),
    kept = new Set<TransformLife>()
  const turnControls = (on: boolean) => {
    transform = on
    controls.each((control) => {
      if (on) control.start()
      else if (control.stop()) kept.add(control)
    })
    if (on) kept.clear()
  }
  const gate: GuidesGate = {
    get drawn() {
      return drawn
    },
    get transform() {
      return transform
    },
    controls,
    kept,
    switch(nextDrawn, nextTransform) {
      if (transform && !nextTransform) turnControls(false)
      if (drawn !== nextDrawn) {
        drawn = nextDrawn
        if (!drawn) store.drop()
        // Guides held drawn again or taken away: a view held on its image draws it again. A set
        // that holds none asks nothing.
        const held = store.entries.size > 0
        turnedAt = held ? store.turn() : store.revision()
        if (held) onChange()
      }
      if (!transform && nextTransform) turnControls(true)
    },
  }
  return {
    gate,
    revisionFor: (camera?: object) =>
      drawn ? Math.max(store.revisionFor(camera), turnedAt) : turnedAt,
  }
}

/**
 * The guides of one world: lines and points a page draws ABOUT its scene — an axis, a grid, a
 * box, a measured segment — outside the scene's clusters. Held by the world, read by whichever
 * session draws it; `onChange` asks the world for a frame. Nothing is packed, uploaded or drawn
 * while the set is empty: `revision` and `visibleInstances` are what a pass reads first. While the
 * guides module is off (`GuidesGate.drawn`) the page's guides are held as made and none is drawn,
 * followed or picked, nor asks a frame.
 */
export function createGuideSet(onChange: () => void = () => {}) {
  const store = createGuideStore(() => void (gate.drawn && onChange()))
  const { gate, revisionFor } = createGuideGate(store, onChange)
  const { open, openShape, openGrid } = store
  const set = joined({
    ceiling: GUIDE_VERTEX_CEILING,
    get vertexCount() {
      return store.vertices()
    },
    /** Moves at every change, a followed node's move included: what a held frame compares. */
    get revision() {
      return store.revision()
    },
    follow: () => void (gate.drawn && store.follow()),
    lines: (lines: GuideLines) =>
      openShape({ dots: false, width: lines.width ?? 1 }, lines, lines.positions),
    points: (points: GuidePoints) =>
      openShape({ dots: true, width: points.size ?? 4 }, points, points.positions),
    add(object: Object3D, options: GuideAddOptions = {}) {
      object.updateWorldMatrix(true, true)
      const { width = 1, size = 4, faces = false } = options
      const pieces = objectPieces(object, width, size, faces)
      return open(pieces, options, poseSourceOf(object))
    },
    grid: (options: GuideGridOptions = {}) => openGrid(options),
    /** Every guide the page drew removed, each as its own `remove` does; the engine's own
     *  (`engineGuide`) left to what drew them. */
    clear() {
      for (const entry of store.entries) if (!entry.engine) entry.handle!.remove()
    },
    /** The change the views through `camera` last saw moved (`revision` moves at every change). */
    revisionFor,
    /** Instances and face corners the views through `camera` draw now, both layers', every view's
     *  guides and that camera's: zero when nothing is shown, the module off included, and then no
     *  pass runs. */
    visibleInstances: (camera?: object) =>
      gate.drawn ? store.drawn(false, camera) + store.drawn(true, camera) : 0,
    pack: store.pack,
    grids: store.grids,
    /** How many grids it holds, shown or not: their program is started once it holds one. */
    get gridCount() {
      return store.gridCount()
    },
    /** How many grids the scene's layer, or the `foreground`'s, holds, shown or not, through any
     *  camera: its program is started once it holds one. */
    gridsIn: (foreground: boolean) => store.layerGrids(foreground),
    /** Vertices it holds, shown or not, a grid counted one: none, and no pass is made. */
    get held() {
      return store.held()
    },
  })
  heldBy.set(set, { entries: store.entries, shown: () => (gate.drawn ? store.shown() : 0), gate })
  return set
}

/** The guides of one world with what its passes read: the packing and its revision. */
export type GuideSet = ReturnType<typeof createGuideSet>
