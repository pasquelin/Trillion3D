/**
 * THE RUNTIME CUTTER: drawn triangles cut into engine pages, off the main thread.
 *
 * What runs here touches no platform object — no URL, no DOM, no rendering library — but the
 * SDK module, which cuts the triangles; so the page worker runs it (`geometry/work/task.ts`, op
 * `cut`) and the main thread runs the same function when no worker lives. The triangles travel as
 * one buffer (`packDrawn`), and the pages come back as views on the one buffer the module answered,
 * with their descriptors and digests: holding them at an address is the caller's (`served.ts`).
 */
import type { PageAttributes, PageTarget } from '../../../../sdk-core/src/page/pageInput.ts'
import type { ClusterGroup } from '../../../../sdk-core/src/contracts/geometry.ts'
import { CULLING_STRIDE } from '../../../../sdk-core/src/contracts/writtenFormats.ts'
import type {
  PageCutPage,
  PageCutPayload,
  RootTriangles,
} from '../../../../sdk-core/src/page/taskContracts.ts'
import { FLAG_COLOR, FLAG_NORMAL, FLAG_UV } from '../../../../sdk-core/src/page/format.ts'
import type { DrawnTriangles } from '../../../../sdk-core/src/world/geometry/drawn.ts'
import { alignUp, ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { sha256Hex } from '../streaming/sha256Hex.ts'
import { withPageRequest } from '../codec/pageRequest.ts'
import { refused } from '../codec/geometryPage.ts'
import { requireSdkWasm } from '../../wasm/sdkWasm.ts'
import { takeHeld, withArena } from '../../wasm/wasmArena.ts'
import { META_WORDS } from '../../wasm/encodeAbi.ts'
import type { SdkWasm } from '../../wasm/sdkWasm.ts'
import type { ShareClimb } from '../work/sharedCut.ts'
import {
  CUT_GROUP_FLOATS,
  CUT_COVER_FLOATS,
  CUT_GROUP_WORDS,
  CUT_HEADER_WORDS,
  CUT_INSTANCE_FLOATS,
  CUT_PARENT_FLOATS,
  CUT_PART_FLOATS,
  CUT_LEVELS,
  CUT_ORDERED,
  CUT_PAGE_FLOATS,
  CUT_PAGE_WORDS,
  CUT_QUICK,
  CUT_VERSION,
  GROUP,
  GROUP_FLOATS,
  HEADER,
  NONE,
  PAGE,
  PAGE_FLOATS,
} from '../../wasm/cutAbi.ts'

/** The attributes of the drawn triangles a page carries. */
function drawnAttributes(drawn: DrawnTriangles): PageAttributes {
  const { positions, normals, uvs, colors } = drawn
  return {
    POSITION: { itemSize: 3, array: positions },
    ...(drawn.deformation?.joints && drawn.deformation.weights
      ? {
          JOINTS_0: {
            itemSize: drawn.deformation.influences ?? 4,
            array: drawn.deformation.joints,
          },
          WEIGHTS_0: {
            itemSize: drawn.deformation.influences ?? 4,
            array: drawn.deformation.weights,
          },
        }
      : {}),
    ...(normals.length ? { NORMAL: { itemSize: 3, array: normals } } : {}),
    ...(uvs ? { TEXCOORD_0: { itemSize: 2, array: uvs } } : {}),
    ...(colors ? { COLOR_0: { itemSize: 4, array: colors } } : {}),
  }
}

/** The morph targets of the drawn triangles, each its positions and normals over every vertex. */
const drawnTargets = (drawn: DrawnTriangles): PageTarget[] =>
  (drawn.deformation?.targets ?? []).map((target) => ({
    POSITION: { itemSize: 3, array: target.positions },
    NORMAL: { itemSize: 3, array: target.normals },
  }))

/** A group link of the answer, null for none (`NONE`). */
const link = (word: number) => (word === NONE ? null : word)

/** How far a cut's deformation moves it, as the compiler measures a primitive's (`runtime::Reach`):
 *  each joint's ball over what its pages decode, four doubles, each morph target's radius, then the
 *  box of the vertices no joint moves (`still`), six doubles or none where every vertex has a
 *  weight, which a cut of a skin always says; none for a cut that does not deform. */
function readReach(head: Uint32Array, doubles: (count: number) => Float64Array) {
  const joints = Array.from(doubles(head[HEADER.BALLS] * 4)),
    targets = Array.from(doubles(head[HEADER.TARGETS])),
    still = Array.from(doubles(head[HEADER.STILL]))
  if (!joints.length && !targets.length) return undefined
  return { joints, targets, ...(joints.length ? { still } : {}) }
}

/** The pages, groups and culling hierarchy of the cut `answer` holds (`geometry-rust/src/wasm.rs`),
 *  each page's index and geometry bytes views on `answer`, beside their digests, and the reach of
 *  its deformation. */
async function readCut(answer: ArrayBuffer): Promise<PageCutPayload> {
  const head = new Uint32Array(answer, 0, CUT_HEADER_WORDS)
  if (head[HEADER.VERSION] !== CUT_VERSION) throw new Error('RUNTIME_CUT_VERSION')
  const pageCount = head[HEADER.PAGES],
    groupCount = head[HEADER.GROUPS],
    nodes = head[HEADER.NODES]
  let at = CUT_HEADER_WORDS * 4
  /** The next `count` values of `Kind`, read where the answer stands. */
  const take =
    <T>(Kind: new (buffer: ArrayBuffer, at: number, count: number) => T, bytes: number) =>
    (count: number) => {
      const view = new Kind(answer, at, count)
      at += count * bytes
      return view
    }
  const words = take(Uint32Array, 4),
    doubles = take(Float64Array, 8),
    floats = take(Float32Array, 4)
  const align = () => (at = alignUp(at, 8))
  const pageWords = words(pageCount * CUT_PAGE_WORDS)
  const groupWords = words(groupCount * CUT_GROUP_WORDS)
  const lists = words(head[HEADER.LISTS])
  const corners = words(head[HEADER.CORNERS])
  align()
  const geometryAt = at
  at += head[HEADER.GEOMETRY]
  align()
  const pageFloats = doubles(pageCount * CUT_PAGE_FLOATS)
  const groupFloats = doubles(groupCount * CUT_GROUP_FLOATS)
  const culling = doubles(nodes * CULLING_STRIDE)
  const parents = head[HEADER.PARENTS]
    ? doubles(head[HEADER.PARENTS] * CUT_PARENT_FLOATS).slice()
    : undefined
  const deformation = readReach(head, doubles)
  const vertices = head[HEADER.COVER_VERTICES]
  const roots = vertices
    ? readRoots(doubles(CUT_COVER_FLOATS), words, floats, [vertices, head[HEADER.COVER_CORNERS]])
    : undefined
  const pages = readPages(answer, pageCount, { pageWords, pageFloats, corners, geometryAt })
  const groups = readGroups(groupCount, { groupWords, groupFloats, lists })
  // The weights its skin named on joints the skin does not have, left out (`leave_unknown_joints`).
  const unknown = head[HEADER.UNKNOWN_JOINT]
  const unknownJoints = unknown
    ? { joint: unknown - 1, weights: head[HEADER.UNKNOWN_WEIGHTS] }
    : undefined
  return {
    pages: await Promise.all(pages),
    groups,
    culling: { stride: CULLING_STRIDE, count: nodes, nodes: Array.from(culling) },
    ...(parents && { parents }),
    ...(deformation && { deformation }),
    ...(roots && { roots }),
    ...(unknownJoints && { unknownJoints }),
  }
}

/** The page records of a cut answer: each one's columns, corner indices and geometry bytes, hashed. */
function readPages(
  answer: ArrayBuffer,
  pageCount: number,
  {
    pageWords,
    pageFloats,
    corners,
    geometryAt,
  }: {
    pageWords: Uint32Array
    pageFloats: Float64Array
    corners: Uint32Array
    geometryAt: number
  },
): Promise<PageCutPage>[] {
  return Array.from({ length: pageCount }, async (_, p): Promise<PageCutPage> => {
    const w = pageWords.subarray(p * CUT_PAGE_WORDS, (p + 1) * CUT_PAGE_WORDS),
      f = pageFloats.subarray(p * CUT_PAGE_FLOATS, (p + 1) * CUT_PAGE_FLOATS)
    const first = w[PAGE.CORNER_FIRST],
      count = w[PAGE.CORNER_COUNT]
    // Views on the answer, never copies: one buffer crosses the thread, whatever the page count.
    const index = new Uint32Array(answer, corners.byteOffset + first * 4, count)
    const from = geometryAt + w[PAGE.GEOMETRY_OFFSET]
    const geometry = new Uint8Array(answer, from, w[PAGE.GEOMETRY_BYTES])
    const root = !Number.isFinite(f[PAGE_FLOATS.PARENT_ERROR])
    const ball = (start: number) => Array.from(f.subarray(start, start + 4))
    return {
      index,
      geometry,
      indexSha256: await sha256Hex(index),
      geometrySha256: await sha256Hex(geometry),
      count,
      // A cluster that begins at no source corner (`NONE`).
      start: w[PAGE.START] === NONE ? undefined : w[PAGE.START],
      min: Array.from(f.subarray(PAGE_FLOATS.MIN, PAGE_FLOATS.MIN + 3)),
      max: Array.from(f.subarray(PAGE_FLOATS.MAX, PAGE_FLOATS.MAX + 3)),
      sphere: ball(PAGE_FLOATS.SPHERE),
      level: w[PAGE.LEVEL],
      lodError: f[PAGE_FLOATS.LOD_ERROR],
      parentError: root ? null : f[PAGE_FLOATS.PARENT_ERROR],
      parentSphere: root ? null : ball(PAGE_FLOATS.PARENT_SPHERE),
      group: link(w[PAGE.GROUP]),
      source: link(w[PAGE.SOURCE]),
      vertexCount: w[PAGE.VERTEX_COUNT],
      indexCount: count,
      flags: w[PAGE.FLAGS],
      uncompressedBytes: w[PAGE.DECODED_BYTES],
      residentBytes: w[PAGE.RESIDENT_BYTES],
    }
  })
}

/** The cluster groups of a cut answer: their level, error and ball, and the lists they point to. */
function readGroups(
  groupCount: number,
  {
    groupWords,
    groupFloats,
    lists,
  }: {
    groupWords: Uint32Array
    groupFloats: Float64Array
    lists: Uint32Array
  },
): ClusterGroup[] {
  return Array.from({ length: groupCount }, (_, g): ClusterGroup => {
    const w = groupWords.subarray(g * CUT_GROUP_WORDS, (g + 1) * CUT_GROUP_WORDS),
      f = groupFloats.subarray(g * CUT_GROUP_FLOATS, (g + 1) * CUT_GROUP_FLOATS)
    const list = (first: number, count: number) => Array.from(lists.subarray(first, first + count))
    return {
      level: w[GROUP.LEVEL],
      error: f[GROUP_FLOATS.ERROR],
      sphere: Array.from(f.subarray(GROUP_FLOATS.SPHERE, GROUP_FLOATS.SPHERE + 4)),
      children: list(w[GROUP.CHILDREN_FIRST], w[GROUP.CHILDREN_COUNT]),
      outputs: list(w[GROUP.OUTPUTS_FIRST], w[GROUP.OUTPUTS_COUNT]),
    }
  })
}

/** The roots a level cut keeps (`geometry-rust/src/wasm.rs`, section 12), copied out of the
 *  answer: their error and ball (`head`), then the columns `words` and `floats` read next. */
function readRoots(
  head: Float64Array,
  words: (count: number) => Uint32Array,
  floats: (count: number) => Float32Array,
  [vertices, corners]: [number, number],
): RootTriangles {
  const columns = Array.from(words(words(1)[0] * 2))
  const positions = floats(vertices * 3).slice()
  const indices = words(corners).slice()
  const read = new Map<number, Float32Array>()
  for (let c = 0; c < columns.length; c += 2)
    read.set(columns[c], floats(vertices * columns[c + 1]).slice())
  return {
    drawn: {
      positions,
      indices,
      normals: read.get(FLAG_NORMAL) ?? new Float32Array(0),
      uvs: read.get(FLAG_UV) ?? null,
      colors: read.get(FLAG_COLOR) ?? null,
    },
    error: head[0],
    sphere: Array.from(head.subarray(1, 5)),
  }
}

/** The module with the run-time cut's entries: one built before them (a cached one) has nowhere to
 *  cut a page's mesh, though it still reads compiled pages. */
async function requireCutWasm() {
  const module = await requireSdkWasm()
  if (typeof module.runtime_cut !== 'function' || typeof module.runtime_assembly !== 'function')
    throw new Error('SDK_WASM_UNAVAILABLE')
  return module
}

/**
 * Cuts drawn triangles as the compiler cuts a primitive, in the SDK module (`runtime_cut`,
 * `geometry-rust/src/runtime.rs`): its clusters by the compiler's clusterer — opaque `faces`
 * compact patches whatever the index order; a `blended` surface, and lines and sprites (no
 * `faces`), in runs of their source order, their paint order —; with `levels`, a static surface's
 * coarser levels, its frames kept as made — the `quick` ones where its stand-in is cut
 * (`geometry-rust/src/runtime/quick.rs`) —; the grid its finest clusters call for; each cluster's
 * page; and the culling hierarchy over them, each page a part of its own at its rank. A page keeps
 * its first corner in the order it draws in (`start`): for a blended surface its paint rank.
 */
export async function cutDrawnTriangles(
  drawn: DrawnTriangles,
  faces: boolean,
  blended: boolean,
  levels: boolean,
  quick = false,
): Promise<PageCutPayload> {
  const module = await requireCutWasm()
  const flags =
    (blended || !faces ? CUT_ORDERED : 0) | (levels ? CUT_LEVELS : 0) | (quick ? CUT_QUICK : 0)
  const answer = withPageRequest(
    module,
    drawn.indices,
    drawnAttributes(drawn),
    0,
    drawnTargets(drawn),
    (request, meta, read) => {
      if (module.runtime_cut(request, flags, meta) !== 0) refused(read())
      return takeHeld(module, [read()[0]])[0]
    },
    drawn.deformation?.skinJoints,
  )
  return readCut(answer)
}

/** Whether drawn triangles, cut under these terms, are a static surface — the one cut several
 *  workers can share (`cutShareOf`): faces, neither blended nor deformed, with their levels or in
 *  one level. */
export const sharesCut = (drawn: DrawnTriangles, faces: boolean, blended: boolean) =>
  faces && !blended && !drawn.deformation

/** The module's shared cut entries, all of them, or none where it was built before them. */
function shareEntries(module: SdkWasm) {
  const { cut_share_begin, cut_share_plan, cut_share_reduce, cut_share_take } = module
  const { cut_share_finish, cut_share_drop } = module
  if (!cut_share_begin || !cut_share_plan || !cut_share_reduce || !cut_share_take) return undefined
  if (!cut_share_finish || !cut_share_drop) return undefined
  const entries = { cut_share_begin, cut_share_plan, cut_share_reduce, cut_share_take }
  return { ...entries, cut_share_finish, cut_share_drop }
}

/** `call` over an answer block of `META_WORDS` words and `words` words before it, which `fill`
 *  writes: what `read` makes of the answer once `call` returned 0, its refusal raised otherwise. */
function withAnswer<T>(
  module: SdkWasm,
  words: number,
  fill: (view: Uint32Array) => void,
  call: (block: number, answer: number) => number,
  read: (answer: Uint32Array) => T,
) {
  return withArena(
    module,
    [
      { type: 'u32', length: Math.max(1, words) },
      { type: 'u32', length: META_WORDS },
    ],
    'RUNTIME_CUT_MEMORY',
    (arena) => {
      const [block, answer] = arena.blocks()
      fill(block.view as Uint32Array)
      const status = call(block.offset, answer.offset)
      const meta = arena.blocks()[1].view as Uint32Array
      if (status !== 0) refused(meta)
      return read(meta)
    },
  )
}

/**
 * This worker's climb of a static surface's cut that several workers share (`ShareClimb`,
 * `../work/sharedCut.ts`), with its `levels` or in one level: its own over the module's entries
 * (`cut_share_*`, `geometry-rust/src/wasm/shared.rs`), its source read here and its level 0 cut —
 * or, in one level, its triangles split in the spatial parts the workers cluster. Its finished cut
 * is the one `cutDrawnTriangles` cuts, to the bit; none where the module has no such entries.
 */
export async function cutShareOf(
  drawn: DrawnTriangles,
  levels: boolean,
): Promise<ShareClimb<Promise<PageCutPayload>> | undefined> {
  const module = await requireCutWasm()
  const entries = shareEntries(module)
  if (!entries) return undefined
  const handle = withPageRequest(
    module,
    drawn.indices,
    drawnAttributes(drawn),
    0,
    [],
    (request, meta, read) => {
      const flags = levels ? CUT_LEVELS : 0
      if (entries.cut_share_begin(request, flags, meta) !== 0) refused(read())
      return read()[0]
    },
  )
  let open = true
  const none = () => {}
  return {
    plan: () => entries.cut_share_plan(handle),
    reduce: (group) =>
      withAnswer(
        module,
        1,
        (view) => (view[0] = group),
        (groups, answer) => entries.cut_share_reduce(handle, groups, 1, answer),
        (meta) => new Uint8Array(takeHeld(module, [meta[0]])[0]),
      ),
    take: (written) =>
      withAnswer(
        module,
        ceilDiv(written.length, 4),
        (view) => new Uint8Array(view.buffer, view.byteOffset, written.length).set(written),
        (block, answer) => entries.cut_share_take(handle, block, written.length, answer),
        none,
      ),
    async finish() {
      // The handle is the module's from its finish on, not before: a reservation refused before
      // it leaves it to `drop`.
      const answer = withAnswer(
        module,
        0,
        none,
        (_, meta) => {
          open = false
          return entries.cut_share_finish(handle, meta)
        },
        (meta) => takeHeld(module, [meta[0]])[0],
      )
      return readCut(answer)
    },
    drop() {
      if (open) entries.cut_share_drop(handle)
      open = false
    },
  }
}

/**
 * Merges placements of parts into the levels above them, as the compiler merges an assembly's
 * instances (`runtime_assembly`, `geometry-rust/src/runtime/assembly.rs`): `roots` holds every
 * part's roots one after the other — each part's corners numbering its own vertices from zero —,
 * `parts` names each one's (`CUT_PART_FLOATS` doubles: its corners' first and count, its vertices',
 * its error and ball), `instances` each placement (`CUT_INSTANCE_FLOATS` doubles: its part's rank
 * and its world matrix). The cut that comes back carries each placement's parent.
 */
export async function assembleRoots(
  roots: DrawnTriangles,
  parts: Float64Array,
  instances: Float64Array,
): Promise<PageCutPayload> {
  const module = await requireCutWasm()
  const answer = withPageRequest(
    module,
    roots.indices,
    drawnAttributes(roots),
    0,
    [],
    (request, meta, read) =>
      withArena(
        module,
        [
          { type: 'f64', length: Math.max(1, parts.length) },
          { type: 'f64', length: Math.max(1, instances.length) },
        ],
        'RUNTIME_ASSEMBLY_MEMORY',
        (arena) => {
          const [partBlock, instanceBlock] = arena.blocks()
          partBlock.view.set(parts)
          instanceBlock.view.set(instances)
          const status = module.runtime_assembly(
            request,
            partBlock.offset,
            parts.length / CUT_PART_FLOATS,
            instanceBlock.offset,
            instances.length / CUT_INSTANCE_FLOATS,
            meta,
          )
          if (status !== 0) refused(read())
          return takeHeld(module, [read()[0]])[0]
        },
      ),
  )
  return readCut(answer)
}
