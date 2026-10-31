/**
 * THE RUNTIME CUTTER: drawn triangles cut into engine pages, off the main thread.
 *
 * What runs here touches no platform object — no URL, no DOM, no rendering library — but the
 * SDK module, which cuts the triangles; so the page worker runs it (`geometry/work/task.ts`, op
 * `cut`) and the main thread runs the same function when no worker lives. The triangles travel as
 * one buffer (`packDrawn`), and the pages come back as bytes with their descriptors and digests:
 * serving them at an address is the caller's.
 */
import type { PageAttributes, PageTarget } from '../../../../sdk-core/src/page/pageInput.ts'
import type { ClusterGroup } from '../../../../sdk-core/src/contracts/geometry.ts'
import { CULLING_STRIDE } from '../../../../sdk-core/src/contracts/writtenFormats.ts'
import type { PageCutPage, PageCutPayload } from '../../../../sdk-core/src/page/taskContracts.ts'
import type { DrawnTriangles } from '../../../../sdk-core/src/world/geometry/drawn.ts'
import { alignUp } from '../../../../math/src/scalar/integers.ts'
import { sha256Hex } from '../streaming/sha256Hex.ts'
import { withPageRequest } from '../codec/pageRequest.ts'
import { refused } from '../codec/geometryPage.ts'
import { requireSdkWasm } from '../../wasm/sdkWasm.ts'
import { takeHeld } from '../../wasm/wasmArena.ts'
import {
  CUT_GROUP_FLOATS,
  CUT_GROUP_WORDS,
  CUT_HEADER_WORDS,
  CUT_LEVELS,
  CUT_ORDERED,
  CUT_PAGE_FLOATS,
  CUT_PAGE_WORDS,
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

/** The pages, groups and culling hierarchy of the cut `answer` holds (`geometry-rust/src/wasm.rs`),
 *  each page's index and geometry bytes its own buffers, beside their digests. */
async function readCut(answer: ArrayBuffer): Promise<PageCutPayload> {
  const head = new Uint32Array(answer, 0, CUT_HEADER_WORDS)
  if (head[HEADER.VERSION] !== CUT_VERSION) throw new Error('RUNTIME_CUT_VERSION')
  const pageCount = head[HEADER.PAGES],
    groupCount = head[HEADER.GROUPS],
    nodes = head[HEADER.NODES]
  let at = CUT_HEADER_WORDS * 4
  const words = (count: number) => {
    const view = new Uint32Array(answer, at, count)
    at += count * 4
    return view
  }
  const align = () => (at = alignUp(at, 8))
  const doubles = (count: number) => {
    const view = new Float64Array(answer, at, count)
    at += count * 8
    return view
  }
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
  const pages = Array.from({ length: pageCount }, async (_, p): Promise<PageCutPage> => {
    const w = pageWords.subarray(p * CUT_PAGE_WORDS, (p + 1) * CUT_PAGE_WORDS),
      f = pageFloats.subarray(p * CUT_PAGE_FLOATS, (p + 1) * CUT_PAGE_FLOATS)
    const first = w[PAGE.CORNER_FIRST],
      count = w[PAGE.CORNER_COUNT]
    const index = corners.slice(first, first + count).buffer
    const from = geometryAt + w[PAGE.GEOMETRY_OFFSET]
    const geometry = answer.slice(from, from + w[PAGE.GEOMETRY_BYTES])
    const root = !Number.isFinite(f[PAGE_FLOATS.PARENT_ERROR])
    const ball = (start: number) => Array.from(f.subarray(start, start + 4))
    return {
      index,
      geometry,
      indexSha256: await sha256Hex(index),
      geometrySha256: await sha256Hex(geometry),
      count,
      start: w[PAGE.START],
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
  const groups = Array.from({ length: groupCount }, (_, g): ClusterGroup => {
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
  return {
    pages: await Promise.all(pages),
    groups,
    culling: { stride: CULLING_STRIDE, count: nodes, nodes: Array.from(culling) },
  }
}

/**
 * Cuts drawn triangles as the compiler cuts a primitive, in the SDK module (`runtime_cut`,
 * `geometry-rust/src/runtime.rs`): its clusters by the compiler's clusterer — opaque `faces`
 * compact patches whatever the index order; a `blended` surface, and lines and sprites (no
 * `faces`), in runs of their source order, their paint order —; with `levels`, a static surface's
 * coarser levels, its frames kept as made; the grid its finest clusters call for; each cluster's
 * page; and the culling hierarchy over them, each page a part of its own at its rank. A page keeps
 * its first corner in the order it draws in (`start`): for a blended surface its paint rank.
 */
export async function cutDrawnTriangles(
  drawn: DrawnTriangles,
  faces: boolean,
  blended: boolean,
  levels: boolean,
): Promise<PageCutPayload> {
  const module = await requireSdkWasm()
  const flags = (blended || !faces ? CUT_ORDERED : 0) | (levels ? CUT_LEVELS : 0)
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
  )
  return readCut(answer)
}
