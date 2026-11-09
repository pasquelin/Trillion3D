import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { IDENTITY_MATRIX4 } from '../../../math/src/matrix/matrix4.ts'
import { Color, type ColorInput } from '../../../sdk-core/src/world/math/color.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import type { Camera } from '../../../sdk-core/src/world/camera/camera.ts'
import { poseSourceOf } from '../session/world/helperMark.ts'
import {
  followNode,
  objectPieces,
  placeGuide,
  type FollowedEntry,
  type GuidePiece,
} from './guideObject.ts'
import { createGuidePacking, packGuides, type GuidePacking } from './guidePack.ts'

/**
 * Most vertices the guides of one world hold together: two per segment, one per point. Declared,
 * not derived: it bounds the one instance buffer the pass uploads at 64 Ki × 32 bytes = 2 MiB,
 * whatever a page asks — a grid of 16 000 lines fits, a point cloud of a scanned city does not,
 * and belongs in the scene.
 */
export const GUIDE_VERTEX_CEILING = 65536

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
 *  foreground — over the whole image, as Unreal draws its editor's gizmos (`SDPG_Foreground`) —,
 *  the guides of the foreground hiding one another only; by every view of the world, or only by
 *  those that look through one camera. */
interface GuideLayer {
  /** Over the whole image, hidden by no part of the scene. @defaultValue false */
  foreground?: boolean
  /** The camera of the only views that draw it — the world's own for its main view, a view's
   *  (`world.addView`) for that view —, as Unreal's viewport draws its own widget: what is sized or
   *  turned for one view, a gizmo's handles (`controls.transform`). Every view of the world draws
   *  it when unset. @defaultValue undefined */
  camera?: Camera
}
/** Line segments to draw. */
export interface GuideLines extends GuideLayer {
  /** Two ends per segment, three numbers each. */
  positions: ArrayLike<number>
  /** Their colour; white by default. */
  color?: ColorInput
  /** Width on the screen, in CSS pixels, as every line of the engine. @defaultValue 1 */
  width?: number
}
/** Dots to draw. */
export interface GuidePoints extends GuideLayer {
  /** Three numbers per dot. */
  positions: ArrayLike<number>
  /** Their colour; white by default. */
  color?: ColorInput
  /** Side of each square dot on the screen, in CSS pixels. @defaultValue 4 */
  size?: number
}
/** How `Guides.add` reads an object. */
export interface GuideAddOptions extends GuideLayer {
  /** Width of its lines, in CSS pixels. @defaultValue 1 */
  width?: number
  /** Side of its dots, in CSS pixels. @defaultValue 4 */
  size?: number
  /** Its triangle meshes drawn too, flat in their colour: a gizmo's handles. @defaultValue false */
  faces?: boolean
}

/** The guides of one world, as a page draws them: `world.guides`. */
export interface Guides {
  /** Most vertices the guides hold together (`GUIDE_VERTEX_CEILING`). */
  readonly ceiling: number
  /** Vertices held now, two per segment and one per dot, hidden guides included. */
  readonly vertexCount: number
  /** Draws line segments, two ends each; refused above the ceiling (`GUIDE_CEILING`). */
  lines(lines: GuideLines): GuideHandle
  /** Draws square dots, one position each; refused above the ceiling (`GUIDE_CEILING`). */
  points(points: GuidePoints): GuideHandle
  /**
   * Draws the line and point meshes of `object` — every `helper` builds them —, in their material
   * colours, its hidden nodes left out; its triangles only where `faces` asks, flat in their
   * colour. The guide follows the object — a light or camera helper, the node it shows — moved at
   * each image where that node moved, never otherwise.
   * @param options - `width` of its lines and `size` of its dots, in CSS pixels, its `faces`, and
   *   whether it is drawn in the `foreground`.
   */
  add(object: Object3D, options?: GuideAddOptions): GuideHandle
  /** Removes every guide. */
  clear(): void
}

const hexOf = (color: ColorInput | undefined) => new Color(color ?? 0xffffff).getHex()

/** Refused: `count` more vertices past the `held` ones go above the ceiling. */
function assertRoom(held: number, count: number) {
  if (held + count > GUIDE_VERTEX_CEILING)
    throw new EngineError(
      'GUIDE_CEILING',
      `Guides would hold ${held + count} vertices, above the ceiling of ${GUIDE_VERTEX_CEILING}`,
      { held, asked: count, ceiling: GUIDE_VERTEX_CEILING },
    )
}

/** The handle of `entry`, held in `entries`: `changed` asks for a frame, `left` gives its
 *  vertices back. */
function guideHandle(
  entry: FollowedEntry,
  entries: Set<FollowedEntry>,
  on: { changed: (entry: FollowedEntry) => void; left: (entry: FollowedEntry) => void },
): GuideHandle {
  const handle: GuideHandle = {
    get visible() {
      return entry.visible
    },
    setVisible(visible) {
      if (entry.visible === visible || !entries.has(entry)) return handle
      entry.visible = visible
      on.changed(entry)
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
  return handle
}

/**
 * The guides of one layer seen through one camera, or through every one (`GuideLayer.camera`),
 * packed apart: a gizmo that follows its view every image packs its few handles, never the grid
 * beside it, nor another view's gizmo. `stamp` is the set's change count at its last change, which
 * its packing is read against.
 */
type GuideGroup = { entries: Set<HeldEntry>; stamp: number; packing: GuidePacking }
/** A guide with the group it is packed in. */
type HeldEntry = FollowedEntry & { group: GuideGroup }
/** The scene's layer and the foreground's, in the order they are drawn. */
const LAYERS = [false, true] as const
/** A layer's packing that holds nothing: what a camera with no guide of its own reads. */
const NONE = createGuidePacking()

const newGroup = (): GuideGroup => ({
  entries: new Set(),
  stamp: 0,
  packing: createGuidePacking(),
})
/** The two layers of guides, the scene's (0) and the foreground's (1). */
const groupPair = () => [newGroup(), newGroup()] as const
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
  }
}

/** The groups of the set: every view's, and each camera's, made at its first guide and kept while
 *  the camera lives — what its views compare their last image's change against. */
function createGuideGroups() {
  const shared = groupPair()
  const byCamera = new WeakMap<object, GroupPair>()
  return {
    shared,
    /** The pair of `camera`, made if `make`; every view's without one. */
    of(camera: object | undefined, make = false) {
      if (!camera) return shared
      let pair = byCamera.get(camera)
      if (!pair && make) byCamera.set(camera, (pair = groupPair()))
      return pair
    },
  }
}

/** The entries a set holds, the vertices they count, its revision and each group's packing. */
function createGuideStore(onChange: () => void) {
  const entries = new Set<HeldEntry>()
  const groups = createGuideGroups()
  let vertices = 0,
    revision = 0
  const stamp = (entry: HeldEntry) => void (entry.group.stamp = ++revision)
  const changed = (entry: FollowedEntry) => {
    stamp(entry as HeldEntry)
    onChange()
  }
  const on = {
    changed,
    left(entry: FollowedEntry) {
      vertices -= entry.vertices
      ;(entry as HeldEntry).group.entries.delete(entry as HeldEntry)
    },
  }
  return {
    entries,
    vertices: () => vertices,
    revision: () => revision,
    /** The change the views through `camera` last saw moved: their groups' and every view's. */
    revisionFor(camera?: object) {
      const [scene, front] = groups.shared,
        own = groups.of(camera)
      const shared = Math.max(scene.stamp, front.stamp)
      return own && own !== groups.shared ? Math.max(shared, own[0].stamp, own[1].stamp) : shared
    },
    open(pieces: GuidePiece[], layer: GuideLayer, node?: Object3D): GuideHandle {
      const foreground = layer.foreground === true
      const group = groups.of(layer.camera, true)![Number(foreground)]
      const entry = newEntry(pieces, foreground, group, node)
      assertRoom(vertices, entry.vertices)
      entries.add(entry)
      group.entries.add(entry)
      vertices += entry.vertices
      followNode(entry)
      changed(entry)
      return guideHandle(entry, entries, on)
    },
    /**
     * Moves each shown guide that follows a node to where the node stands now: called once per
     * frame, before it draws (`../frame/schedule/render.ts`). A node that stood still moves nothing;
     * one that moved moves its group's revision, and asks for no frame of its own; a destroyed one is
     * let go (`followNode`).
     */
    follow() {
      for (const entry of entries) if (entry.visible && followNode(entry)) stamp(entry)
    },
    clear() {
      if (!entries.size) return
      for (const entry of entries) {
        stamp(entry)
        entry.group.entries.delete(entry)
      }
      entries.clear()
      vertices = 0
      onChange()
    },
    /** The visible guides of the scene, or of the `foreground`, every view's or those of `camera`
     *  alone, as instances and corners (`packGuides`), packed again only when that group moved. */
    pack(foreground = false, camera?: object) {
      const group = groups.of(camera)?.[Number(foreground)]
      if (!group) return NONE
      if (group.packing.stamp !== group.stamp) {
        packGuides(group.entries, group.packing)
        group.packing.stamp = group.stamp
      }
      return group.packing
    },
  }
}

/**
 * The guides of one world: lines and points a page draws ABOUT its scene — an axis, a grid, a
 * box, a measured segment — outside the scene's clusters. Held by the world, read by whichever
 * session draws it; `onChange` asks the world for a frame. Nothing is packed, uploaded or drawn
 * while the set is empty: `revision` and `visibleInstances` are what a pass reads first.
 */
export function createGuideSet(onChange: () => void = () => {}) {
  const store = createGuideStore(onChange)
  const { open } = store
  return {
    ceiling: GUIDE_VERTEX_CEILING,
    get vertexCount() {
      return store.vertices()
    },
    /** Moves at every change, a followed node's move included: what a held frame compares. */
    get revision() {
      return store.revision()
    },
    follow: store.follow,
    lines(lines: GuideLines) {
      const { positions, color, width = 1 } = lines
      const ends = Float64Array.from(positions).subarray(
        0,
        positions.length - (positions.length % 6),
      )
      return open([{ ends, color: hexOf(color), width, vertices: ends.length / 3 }], lines)
    },
    points(points: GuidePoints) {
      const { positions, color, size = 4 } = points
      const n = Math.floor(positions.length / 3),
        ends = new Float64Array(n * 6)
      for (let i = 0; i < n; i++)
        for (let c = 0; c < 3; c++) ends[i * 6 + c] = ends[i * 6 + 3 + c] = positions[i * 3 + c]
      return open([{ ends, color: hexOf(color), width: size, vertices: n }], points)
    },
    add(object: Object3D, options: GuideAddOptions = {}) {
      object.updateWorldMatrix(true, true)
      const { width = 1, size = 4, faces = false } = options
      const pieces = objectPieces(object, width, size, faces)
      return open(pieces, options, poseSourceOf(object))
    },
    clear: store.clear,
    /** The change the views through `camera` last saw moved (`revision` moves at every change). */
    revisionFor: store.revisionFor,
    /** Instances and face corners the views through `camera` draw now, both layers', every view's
     *  guides and that camera's: zero when nothing is shown, and then no pass runs. */
    visibleInstances(camera?: object) {
      let drawn = 0
      for (const front of LAYERS) {
        const shared = store.pack(front),
          own = camera ? store.pack(front, camera) : NONE
        drawn += shared.count + shared.corners + own.count + own.corners
      }
      return drawn
    },
    pack: store.pack,
  }
}

/** The guides of one world with what its passes read: the packing and its revision. */
export type GuideSet = ReturnType<typeof createGuideSet>
