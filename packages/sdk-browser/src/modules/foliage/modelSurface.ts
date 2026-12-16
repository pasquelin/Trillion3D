import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { composeMatrix4 } from '../../../../math/src/matrix/matrix4Compose.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { transformPointRow } from '../../../../math/src/vector/vector.ts'
import {
  BOX_VALUES,
  boxEmpty,
  boxTransform,
  boxUnionBox,
} from '../../../../math/src/geometry/box.ts'
import { checked } from '../../geometry/cluster/checked.ts'
import { cookedPhysics, type CookedPhysics, type CookedTile } from '../../physics/cooked/engine.ts'
import { cookedHref, type Model } from '../../physics/tiles/engine.ts'
import { readSurface } from './surfaceFile.ts'
import { surfaceTree, type SurfaceTree } from './surfaceTree.ts'

/**
 * THE SURFACE OF A COMPILED MODEL, as its page reads it (`model.surface()`): the triangles its
 * cook's colliders are made of (`physics.json`, each tile's `surface`), every collider at each node
 * that places it, in the model's own frame — what a ray or a box is tested against at once
 * (`surfaceQueries.ts`), and what a fill covers. A mesh's collision is its collision cut, within
 * its measured tolerance of the drawn level 0 (`physics_cook/cut.rs`); a regular grid's, the grid
 * as drawn. A node drawing through a skin places none, as its collision is its ragdoll. The nodes
 * stand where the file put them: a pose the page gives a node of the model does not move its
 * surface.
 */
export interface ModelSurface {
  /** Three floats a vertex, in the model's own frame, metres. */
  readonly positions: Float32Array
  /** Three ranks among the vertices a triangle. */
  readonly indices: Uint32Array
  /** Per triangle, the rank of the source node whose collider holds it. */
  readonly nodes: Int32Array
  /** Per triangle, its glTF material, -1 for none. */
  readonly materials: Int32Array
}

/** A tile at one node of the model: its tree in its primitive's space, its placement there in
 *  the model's frame and the inverse of it, its box in the model's frame, its node and material,
 *  and the rank of its first triangle in the surface. */
interface PlacedTile {
  readonly tree: SurfaceTree
  readonly placement: Float64Array
  readonly inverse: Float64Array
  readonly box: Float64Array
  readonly node: number
  readonly material: number
  readonly first: number
}

/** What the queries hold of a model's surface: the surface, its placed tiles, the box of them
 *  all in the model's frame. */
export interface HeldSurface {
  readonly surface: ModelSurface
  readonly tiles: readonly PlacedTile[]
  readonly box: Float64Array
}

/** A tile's triangles and their tree, read once a model's load. */
type TileSurface = ReturnType<typeof readSurface> & { tree: SurfaceTree | null }

/** The surfaces read, and the reads on their way with what stops them, by the record every
 *  placement of a model shares. */
const held = new WeakMap<object, HeldSurface>(),
  reading = new WeakMap<object, { read: Promise<HeldSurface>; abort: AbortController }>()

/** The surface `model`'s record holds once read, none before: what a query reads at once. */
export const heldSurface = (model: Model): HeldSurface | undefined => held.get(model.record)

/** The refusal of a model's surface, naming its model (`MODEL_SURFACE`); `lasting` where its
 *  record will be refused again whenever asked — its compile holds no cook, or a cook of no
 *  surface —: what a reader that asks again on its own reads to ask no more (`details.lasting`). */
const refused = (model: Model, why: string, lasting = false) =>
  new EngineError('MODEL_SURFACE', `${model.record.base}: ${why}`, {
    model: model.record.base,
    ...(lasting && { lasting }),
  })

/** A task's turn given back to the page between two tiles: a tree is built on its main thread, a
 *  tile at a time. */
const yieldTurn = () => new Promise<void>((done) => setTimeout(done, 0))

/** A tile's file on its way, and the files of a model's tiles, each asked once a load, by address. */
type TileRead = Promise<ReturnType<typeof readSurface>>
type TileFiles = Map<string, TileRead>
/** What a load reads its tiles by: their files, their trees, and what stops it. */
type TileReads = { files: TileFiles; trees: Map<TileRead, TileSurface>; signal: AbortSignal }

/** `tile`'s file, asked once a load (`files`) under its `signal`: every file of a model asked at
 *  once, before any tree is built. A refusal is the read's that awaits it: none goes unheard
 *  meanwhile. A tile that names no surface's address — cooked before stage 13 — is refused by
 *  name; bytes that do not read are refused for good only where they are the size its cook
 *  names. */
function tileFile(model: Model, tile: CookedTile, { files, signal }: TileReads) {
  const url: unknown = tile.surface?.url
  if (typeof url !== 'string')
    throw refused(model, 'its cook holds no surface (cooked before stage 13): recompile it', true)
  let read = files.get(url)
  if (!read) {
    read = checked(cookedHref(model, url), signal).then(async (response) => {
      const bytes = new Uint8Array(await response.arrayBuffer())
      // Refused for good only as the file its cook sized: else a portal's page, a body cut short.
      return readSurface(bytes, bytes.byteLength === tile.surface?.bytes)
    })
    read.catch(() => {})
    files.set(url, read)
  }
  return read
}

/** `tile`'s surface and its tree, built once a load (`trees`) as its file arrives, the page's turn
 *  given back before each: the trees one after another, the files all on their way; none once
 *  `signal` stopped the read. */
async function tileSurface(model: Model, tile: CookedTile, reads: TileReads) {
  const { trees, signal } = reads,
    read = tileFile(model, tile, reads)
  const known = trees.get(read)
  if (known) return known
  const surface = await read
  await yieldTurn()
  signal.throwIfAborted()
  const built = { ...surface, tree: surfaceTree(surface.positions, surface.indices) }
  trees.set(read, built)
  return built
}

/** A placed tile's triangles as the surface joins them: its surface, its placement in the model's
 *  frame, its node and its material. */
type Part = { surface: TileSurface; placement: Float64Array; node: number; material: number }

/** The surface of `cooked`, `model`'s, every collider at each of its instances: every tile's file
 *  asked at once under `signal`, their trees built one after another. */
async function assemble(
  model: Model,
  cooked: CookedPhysics,
  signal: AbortSignal,
): Promise<HeldSurface> {
  const placed = cooked.instances.filter((instance) => !model._skinned?.(instance.node))
  const reads: TileReads = { files: new Map(), trees: new Map(), signal }
  for (const instance of placed)
    for (const tile of cooked.colliders[instance.collider].tiles) tileFile(model, tile, reads)
  const tiles: PlacedTile[] = [],
    parts: Part[] = []
  const box = new Float64Array(BOX_VALUES)
  boxEmpty(box, 0)
  let triangles = 0,
    vertices = 0
  for (const instance of placed) {
    const { tiles: cookedTiles, material } = cooked.colliders[instance.collider]
    const placement = composeMatrix4(
      new Float64Array(16),
      instance.position,
      instance.rotation,
      instance.scale,
    )
    const inverse = invertMatrix4(new Float64Array(16), placement)
    for (const tile of cookedTiles) {
      const surface = await tileSurface(model, tile, reads)
      if (!surface.tree) continue
      const own = new Float64Array(BOX_VALUES)
      boxTransform(own, 0, tile.bounds, 0, placement)
      boxUnionBox(box, 0, own)
      const node = instance.node,
        of = material ?? -1
      tiles.push({
        tree: surface.tree,
        placement,
        inverse,
        box: own,
        node,
        material: of,
        first: triangles,
      })
      parts.push({ surface, placement, node, material: of })
      triangles += surface.indices.length / 3
      vertices += surface.positions.length / 3
    }
  }
  return { surface: joined(parts, vertices, triangles), tiles, box }
}

/** The placed tiles' triangles as one surface in the model's frame. */
function joined(parts: readonly Part[], vertices: number, triangles: number): ModelSurface {
  const positions = new Float32Array(3 * vertices),
    indices = new Uint32Array(3 * triangles),
    nodes = new Int32Array(triangles),
    materials = new Int32Array(triangles)
  let v = 0,
    t = 0
  for (const { surface, placement, node, material } of parts) {
    const { positions: from, indices: corners } = surface
    for (let k = 0; k < from.length; k += 3)
      for (let a = 0; a < 3; a++)
        positions[3 * v + k + a] = transformPointRow(
          placement,
          a,
          from[k],
          from[k + 1],
          from[k + 2],
        )
    for (let k = 0; k < corners.length; k++) indices[3 * t + k] = v + corners[k]
    nodes.fill(node, t, t + corners.length / 3)
    materials.fill(material, t, t + corners.length / 3)
    v += from.length / 3
    t += corners.length / 3
  }
  return { positions, indices, nodes, materials }
}

/**
 * `model`'s surface (`ModelSurface`), read once for every placement of its record and held from
 * then on for the queries made at once (`heldSurface`): its cook's file, then each tile's surface,
 * a tile's tree built at a time. Refused by name (`MODEL_SURFACE`): a model compiled with no cook,
 * cooked before its tiles held their surfaces, or let go of before the read was through
 * (`releaseSurface`); a file that does not read rejects as any cache file does.
 */
export function modelSurface(model: Model): Promise<ModelSurface> {
  const record = model.record
  let asked = reading.get(record)
  if (!asked) {
    const abort = new AbortController()
    const read = readHeld(model, abort.signal)
    // A read that failed, or was stopped, is tried again by the next ask.
    read.catch(() => reading.get(record)?.read === read && reading.delete(record))
    reading.set(record, (asked = { read, abort }))
  }
  return asked.read.then(({ surface }) => surface)
}

/** `model`'s surface read under `signal` and held for its record: a read stopped rejects with the
 *  stop's own reason, whatever a file it was fetching threw then. */
async function readHeld(model: Model, signal: AbortSignal) {
  try {
    const cooked = await cookedPhysics(model, signal)
    // A 404 is a compile with no cook, so again whenever asked; a 403 — a store hiding the file,
    // an address whose signature expired — may pass.
    if ('absent' in cooked && cooked.absent === 404)
      throw refused(model, 'it was compiled with no physics cook', true)
    if ('absent' in cooked)
      throw refused(model, `its physics cook was refused (HTTP ${cooked.absent})`)
    const surface = await assemble(model, cooked, signal)
    signal.throwIfAborted()
    held.set(model.record, surface)
    return surface
  } catch (error) {
    throw signal.aborted ? signal.reason : error
  }
}

/** `model`'s record let go of, the last of its placements destroyed (`LoadedModel`) or its world's
 *  foliage module stopped: a read of its surface on its way stops — no tree more is built, no file
 *  more fetched — and rejects with `reason`, by default the destroyed placements' (`MODEL_SURFACE`);
 *  the surface held goes, read again by the next ask. */
export function releaseSurface(model: Model, reason?: Error) {
  const { record } = model
  const why = 'its every placement was destroyed before its surface was read'
  reading.get(record)?.abort.abort(reason ?? refused(model, why))
  reading.delete(record)
  held.delete(record)
}
