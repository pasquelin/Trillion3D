import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { IDENTITY_MATRIX4 } from '../../../math/src/matrix/matrix4.ts'
import { Color, type ColorInput } from '../../../sdk-core/src/world/math/color.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { poseSourceOf } from '../session/world/helperMark.ts'
import {
  followNode,
  objectPieces,
  placeGuide,
  type FollowedEntry,
  type GuidePiece,
} from './guideObject.ts'
import { packGuides } from './guidePack.ts'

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
 *  the guides of the foreground hiding one another only. */
interface GuideLayer {
  /** Over the whole image, hidden by no part of the scene. @defaultValue false */
  foreground?: boolean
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

/** The two layers of guides, each packed apart: the scene's (0) and the foreground's (1). */
type Layer = 0 | 1
const layerOf = (entry: FollowedEntry): Layer => (entry.foreground ? 1 : 0)

/** One layer's packing, made again only when the layer's own revision moved: a gizmo that follows
 *  the view every image packs its few handles, never the grid beside it. */
function layerPacking(entries: Set<FollowedEntry>, foreground: boolean) {
  let revision = 0,
    packedAt = -1,
    packed = packGuides([])
  return {
    moved: () => void revision++,
    pack() {
      if (packedAt === revision) return packed
      packedAt = revision
      const shown = [...entries].filter((entry) => !!entry.foreground === foreground)
      return (packed = packGuides(shown))
    },
  }
}

/** A guide of `pieces`, in the scene or the `foreground`, following `node` if any. */
function newEntry(pieces: GuidePiece[], foreground: boolean, node?: Object3D): FollowedEntry {
  return {
    pieces,
    vertices: pieces.reduce((sum, piece) => sum + piece.vertices, 0),
    matrix: Float64Array.from(IDENTITY_MATRIX4),
    visible: true,
    foreground,
    node,
  }
}

/** The entries a set holds, the vertices they count, its revision and each layer's packing. */
function createGuideStore(onChange: () => void) {
  const entries = new Set<FollowedEntry>()
  const layers = [layerPacking(entries, false), layerPacking(entries, true)] as const
  let vertices = 0,
    revision = 0
  const changed = (entry?: FollowedEntry) => {
    revision++
    if (entry) layers[layerOf(entry)].moved()
    else for (const layer of layers) layer.moved()
    onChange()
  }
  const on = {
    changed,
    left(entry: FollowedEntry) {
      vertices -= entry.vertices
    },
  }
  return {
    vertices: () => vertices,
    revision: () => revision,
    open(pieces: GuidePiece[], foreground = false, node?: Object3D): GuideHandle {
      const entry = newEntry(pieces, foreground, node)
      assertRoom(vertices, entry.vertices)
      entries.add(entry)
      vertices += entry.vertices
      followNode(entry)
      changed(entry)
      return guideHandle(entry, entries, on)
    },
    /**
     * Moves each shown guide that follows a node to where the node stands now: called once per
     * frame, before it draws (`../frame/schedule/render.ts`). A node that stood still moves nothing;
     * one that moved moves the revision, and asks for no frame of its own; a destroyed one is
     * let go (`followNode`).
     */
    follow() {
      for (const entry of entries)
        if (entry.visible && followNode(entry)) {
          revision++
          layers[layerOf(entry)].moved()
        }
    },
    clear() {
      if (!entries.size) return
      entries.clear()
      vertices = 0
      changed()
    },
    /** The visible guides of the scene, or of the `foreground`, as instances and corners
     *  (`packGuides`), packed again only when that layer moved. */
    pack: (foreground = false) => layers[foreground ? 1 : 0].pack(),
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
    lines({ positions, color, width = 1, foreground }: GuideLines) {
      const ends = Float64Array.from(positions).subarray(
        0,
        positions.length - (positions.length % 6),
      )
      return open([{ ends, color: hexOf(color), width, vertices: ends.length / 3 }], foreground)
    },
    points({ positions, color, size = 4, foreground }: GuidePoints) {
      const n = Math.floor(positions.length / 3),
        ends = new Float64Array(n * 6)
      for (let i = 0; i < n; i++)
        for (let c = 0; c < 3; c++) ends[i * 6 + c] = ends[i * 6 + 3 + c] = positions[i * 3 + c]
      return open([{ ends, color: hexOf(color), width: size, vertices: n }], foreground)
    },
    add(object: Object3D, options: GuideAddOptions = {}) {
      object.updateWorldMatrix(true, true)
      const { width = 1, size = 4, faces = false, foreground } = options
      const pieces = objectPieces(object, width, size, faces)
      return open(pieces, foreground, poseSourceOf(object))
    },
    clear: store.clear,
    /** Instances and face corners drawn now, both layers': zero when nothing is shown, and then
     *  no pass runs. */
    visibleInstances() {
      const scene = this.pack(),
        front = this.pack(true)
      return scene.count + scene.corners + front.count + front.corners
    },
    pack: store.pack,
  }
}

/** The guides of one world with what its passes read: the packing and its revision. */
export type GuideSet = ReturnType<typeof createGuideSet>
