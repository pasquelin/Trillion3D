// What the blended receiver's proof reads of the shadow maps each trace reads, where the undenoised masks part at pixels whose
// inputs (normal, depth, noise, ray origin, receiver fields) are the same bits (#1679, `blendShadowPage.ts`): the page table and the
// maps' projection data as each open held them once its image was held. A ray reads the level its receiver's page is mapped at
// (`pagedShadowLightMapAt`: the page's coarser-level count moves the whole ray to a coarser level) and the map's placement
// (`shiftedToMapUv`): the same tables, the same level and the same placement for the two receivers; else the differing entries.
import { hookAfter, type Proto } from '../../../bench/dawn/page/hook.ts'
import { readWords } from '../../kit/device/computeReadback.ts'
import {
  PAGED_SHADOW_ENTRY_COARSER_MASK,
  PAGED_SHADOW_ENTRY_COARSER_SHIFT,
  PAGED_SHADOW_ENTRY_DRAWABLE_BIT,
  PAGED_SHADOW_ENTRY_MAPPED_BIT,
  PAGED_SHADOW_LEVEL0_PAGES,
  PAGED_SHADOW_PROJECTION_RECORD_BYTES,
} from '../../../packages/sdk-browser/src/lighting/shadows/pagedShadow/constants.ts'
import { PAGED_SHADOW_PROJECTION_RECORD_WORD as R } from '../../../packages/sdk-browser/src/lighting/shadows/pagedShadow/projection/projectionData.ts'
import {
  PAGED_SHADOW_PROJECTION_HEADER_WORDS,
  PAGED_SHADOW_PROJECTION_LIGHT_WORD,
  PAGED_SHADOW_PROJECTION_VIEW_WORD as V,
} from '../../../packages/sdk-browser/src/lighting/shadows/pagedShadow/projection/projectionView.ts'
import { transformPointRow } from '../../../packages/math/src/vector/vector.ts'
import type { ViewWords } from './blendShadowOrigins.ts'

/** The buffers read, with the tag a session's handle adds to every label (`sessionHandle.ts`): the page table, one for both
 *  frames, and the projection data and uniforms, one a frame, labelled with the frame's number (`resources.ts`,
 *  `createPagedShadowTables`: `projectionData0`, `projectionData1`). */
const TABLE = /^pagedShadow\.pageTable( @t3d:\d+)?$/
const DATA = /^pagedShadow\.projectionData[01]( @t3d:\d+)?$/
const UNIFORMS = /^pagedShadow\.uniforms[01]( @t3d:\d+)?$/
/** The page table's width in pages, in the maps' uniforms (`uniforms.ts`: `pageTableSize` at word 8). */
const TABLE_WIDTH_WORD = 8
/** The differing entries listed, at most. */
const LISTED = 16
/** The clipmap's levels read, at most. */
const MAX_LEVELS = 16
/** The bits of a table entry a ray reads (`pagedShadowUnpackTableEntry`), its pool address left out: two opens place a page
 *  anywhere. */
const READ_BITS =
  PAGED_SHADOW_ENTRY_MAPPED_BIT |
  PAGED_SHADOW_ENTRY_DRAWABLE_BIT |
  (PAGED_SHADOW_ENTRY_COARSER_MASK << PAGED_SHADOW_ENTRY_COARSER_SHIFT)
/** Word `word` of map `id`'s record in the projection data. */
const recordWord = (id: number, word: number) =>
  (id * PAGED_SHADOW_PROJECTION_RECORD_BYTES) / 4 + word

type Made = { label: string; buffer: GPUBuffer }
/** Each buffer read, by its label's name, in the order made. */
type Tables = { table: Uint32Array[]; data: Uint32Array[]; uniforms: Uint32Array[] }

/** Follows the maps' buffers `device` makes: `read()` reads those made since `follow()`, and throws where none was. */
export function followMapTables(device: GPUDevice) {
  const made: Made[] = []
  let on = false
  hookAfter(device as unknown as Proto, 'createBuffer', (_self, [descriptor], buffer) => {
    const { label = '' } = descriptor as GPUBufferDescriptor
    if (on && [TABLE, DATA, UNIFORMS].some((test) => test.test(label)))
      made.push({ label, buffer: buffer as GPUBuffer })
  })
  // The newest `count` of a label: a grown table replaces (and destroys) the one before (`resources.ts`), the page table one buffer
  // for both frames, the projection data one a frame.
  const words = (test: RegExp, count: number) =>
    Promise.all(
      made
        .filter((m) => test.test(m.label))
        .slice(-count)
        .map((m) => readWords(device, m.buffer, m.buffer.size)),
    )
  const buffers = [
    { test: TABLE, count: 1, name: 'pagedShadow.pageTable' },
    { test: DATA, count: 2, name: 'pagedShadow.projectionData0/1' },
    { test: UNIFORMS, count: 1, name: 'pagedShadow.uniforms0/1' },
  ]
  return {
    follow() {
      made.length = 0
      on = true
    },
    stop() {
      made.length = 0
      on = false
    },
    async read(): Promise<Tables> {
      const [table, data, uniforms] = await Promise.all(
        buffers.map(async ({ test, count, name }) => {
          const read = await words(test, count)
          if (!read.length)
            throw new Error(`blendShadowPages: no ${name} buffer was made since follow()`)
          return read
        }),
      )
      return { table, data, uniforms }
    },
  }
}

/** A table entry as a ray reads it (`READ_BITS`), unpacked. */
const entryOf = (v: number) => ({
  mapped: (v & PAGED_SHADOW_ENTRY_MAPPED_BIT) !== 0,
  coarser: (v >>> PAGED_SHADOW_ENTRY_COARSER_SHIFT) & PAGED_SHADOW_ENTRY_COARSER_MASK,
  drawable: (v & PAGED_SHADOW_ENTRY_DRAWABLE_BIT) !== 0,
})
const sameEntry = (a: number, b: number) => ((a ^ b) & READ_BITS) === 0

/** The words of `a` and `b` that differ by `same`: their count and the first ones, by index. */
function apart(
  a: Uint32Array,
  b: Uint32Array,
  same = (x: number, y: number) => x === y,
  shown: (v: number) => unknown = (v) => v,
) {
  const at: { index: number; opaque: unknown; front: unknown }[] = []
  let count = Math.abs(a.length - b.length)
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (same(a[i], b[i])) continue
    count++
    if (at.length < LISTED) at.push({ index: i, opaque: shown(a[i]), front: shown(b[i]) })
  }
  return { words: [a.length, b.length], count, at }
}

/** How the opaque open's tables and the blended one's part: each page table's entries (mapped, coarser levels, drawable) and each
 *  projection data's words, buffer by buffer in the order made. */
export function tablesApart(opaque: Tables, front: Tables) {
  const pairs = (a: Uint32Array[], b: Uint32Array[]) =>
    a.map((x, k) => [x, b[k] ?? new Uint32Array(0)] as const)
  return {
    table: pairs(opaque.table, front.table).map(([a, b]) => apart(a, b, sameEntry, entryOf)),
    data: pairs(opaque.data, front.data).map(([a, b]) => apart(a, b)),
  }
}

/** At the ray origin `origin` (the receiver's `P`, in the view's shifted space), each level of the first sun's clipmap, with each
 *  projection data buffer (one a frame): the map point (`pagedShadowLightMapOn`: `shiftedToMapUv` over `P` moved into the map's
 *  shifted space), its level-0 page (`pagedShadowClipmapBasePage`) and that page's entry in the table (`pagedShadowClipmapPage`),
 *  whose coarser-level count moves the ray to a coarser level (`pagedShadowLightMapAt`). */
export function levelsAt(tables: Tables, view: ViewWords, origin: number[]) {
  const width = tableWidth(tables)
  const table = tables.table[0]
  const viewShift = [0, 1, 2].map(
    (k) => view.f[V.originShiftHigh + k] + view.f[V.originShiftLow + k],
  )
  return tables.data.map((data) => {
    const f = new Float32Array(data.buffer, data.byteOffset, data.length)
    const { mapId, origins } = clipmapOf(view, data)
    return origins.map((tableOrigin, level) => {
      const id = mapId + level
      const shift = [0, 1, 2].map(
        (k) =>
          f[recordWord(id, R.originShiftHigh) + k] +
          f[recordWord(id, R.originShiftLow) + k] -
          viewShift[k],
      )
      const [x, y, z] = origin.map((v, k) => v + shift[k])
      const uv = [0, 1].map((r) =>
        transformPointRow(f, r, x, y, z, recordWord(id, R.shiftedToMapUv)),
      )
      const page = uv.map((v) => Math.floor(v * PAGED_SHADOW_LEVEL0_PAGES))
      const cell = [tableOrigin[0] + page[0], tableOrigin[1] + page[1]]
      const inside = inLevel([0, 0], page)
      return {
        ...{ level, id, uv, page, cell },
        entry: inside ? entryOf(table[cell[1] * width + cell[0]]) : 'outside',
      }
    })
  })
}

/** The page table's width in pages. */
const tableWidth = (tables: Tables) => tables.uniforms[0][TABLE_WIDTH_WORD]

/** Whether cell `[x, y]` lies in the level whose table origin is `[ox, oy]`: its level-0 pages, `PAGED_SHADOW_LEVEL0_PAGES` a side. */
const inLevel = ([ox, oy]: number[], [x, y]: number[]) =>
  x >= ox && y >= oy && x < ox + PAGED_SHADOW_LEVEL0_PAGES && y < oy + PAGED_SHADOW_LEVEL0_PAGES

/** Where the projection data `data` places the first sun's clipmap: its first map's id and each level's table origin (cells). */
function clipmapOf(view: ViewWords, data: Uint32Array) {
  const mapId =
    view.u[PAGED_SHADOW_PROJECTION_HEADER_WORDS + PAGED_SHADOW_PROJECTION_LIGHT_WORD.mapId] | 0
  const levels = Math.min(data[recordWord(mapId, R.levelsLeft)], MAX_LEVELS)
  const origins = Array.from({ length: levels }, (_, level) => {
    const o = data[recordWord(mapId + level, R.tableOrigin)]
    return [o & 0xffff, o >>> 16]
  })
  return { mapId, origins }
}

/** The page table entries that part the two opens, by the level of the first sun's clipmap whose cells hold them (a level's
 *  level-0 pages, `PAGED_SHADOW_LEVEL0_PAGES` a side from its table origin), and those of no level of it (`other`). */
export function apartByLevel(opaque: Tables, front: Tables, view: ViewWords) {
  const width = tableWidth(opaque)
  const { origins } = clipmapOf(view, opaque.data[0])
  const [a, b] = [opaque.table[0], front.table[0]]
  const byLevel = origins.map(() => 0)
  let other = 0
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (sameEntry(a[i], b[i])) continue
    const level = origins.findIndex((o) => inLevel(o, [i % width, Math.floor(i / width)]))
    if (level < 0) other++
    else byLevel[level]++
  }
  return { byLevel, other }
}

/** The entries of the pages around a ray origin at the level its trace reads (`pagedShadowLightMapAt`: the level its distance
 *  picks, moved by its page's coarser-level count; `levelsAt`'s rows), `reach` pages a side: the pages its rays' samples read. */
export function aroundRead(tables: Tables, rows: ReturnType<typeof levelsAt>[number], reach = 2) {
  const width = tableWidth(tables)
  const start = rows.find(
    (row): row is typeof row & { entry: object } => typeof row.entry === 'object',
  )
  const read = start && rows[start.level + start.entry.coarser]
  if (!read) return undefined
  const entries: string[] = []
  for (let dy = -reach; dy <= reach; dy++) {
    let line = ''
    for (let dx = -reach; dx <= reach; dx++) {
      const e = entryOf(tables.table[0][(read.cell[1] + dy) * width + read.cell[0] + dx])
      line += `${e.mapped ? e.coarser.toString(36) : '-'}${e.drawable ? '*' : ' '}`
    }
    entries.push(line)
  }
  // A row's character a page: its coarser-level count (base 36), `-` unmapped; `*` drawable at that level.
  return { level: read.level, page: read.page, entries }
}
