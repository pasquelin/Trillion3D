import { nextPow2 } from '../../../../math/src/scalar/integers.ts'
import { PAGE_SIZE } from '../../../../sdk-core/src/lighting/surfaceAtlas/imprintResolution.ts'
import {
  IMPRINT_WORDS,
  MESH_IMPRINTS_WORDS,
  writeImprintWords,
  writeMeshImprintsWords,
  type ImprintWords,
} from '../../../../sdk-core/src/lighting/surfaceAtlas/imprintRecords.ts'
import {
  IMPRINT_PAGE_WORDS,
  PAGE_TABLE_WORDS,
  writeImprintPageWords,
  writePageTableWords,
} from '../../../../sdk-core/src/lighting/surfaceAtlas/pageRecords.ts'
import type {
  IndexList,
  SurfaceAtlas,
} from '../../../../sdk-core/src/lighting/surfaceAtlas/state.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { isSettledEncoder, retire } from '../../gpu/core/frameRetire.ts'
import { NO_MESH_IMPRINTS, TABLE_AT, TABLE_HEADER_WORDS } from './layout.ts'

/**
 * THE TABLES A READ OF THE SURFACE ATLAS WALKS, in one storage buffer of words (`sampleWgsl.ts`): a
 * header, then the sections — the mesh imprints, the imprints, the page table, the pages' records, the
 * table from a placement to its mesh imprints — each as many records as its capacity, the header saying
 * where each begins (`TABLE_AT`). The CPU's cache (`SurfaceAtlas`) is the truth: what its passes
 * changed since the last image, listed in `cache.changes`, is written here — a record at a time,
 * the runs of neighbours in one copy —, and the buffer is made again, larger, when a section's
 * capacity is passed: then every record is written. The records' layouts are the cache's own
 * (`imprintRecords.ts`, `pageRecords.ts`).
 *
 * The records go up as a step of the image's commands, not before them: they are written to an upload
 * buffer, and each run copied from it into the tables on the image's encoder (`SurfaceTables.update`).
 * What the image encoded before reads the tables as they were — the capture's resample reads the imprints it
 * captures again so (`copy.ts`) —; what it encodes after reads them as they are. The upload buffer holds
 * every update of an image, one after the other: all of them are written before the image's commands run.
 */

/** The records a section holds at least. */
const LEAST = { meshImprints: 32, imprints: 64, pages: 256, placements: 64 } as const

/** The capacity of each section, in records. */
interface Capacity {
  meshImprints: number
  imprints: number
  pages: number
  placements: number
}

/** Where each section begins, in words, and how many the buffer holds, for `capacity`. */
function layoutOf(capacity: Capacity) {
  const meshImprintsAt = TABLE_HEADER_WORDS
  const imprintsAt = meshImprintsAt + capacity.meshImprints * MESH_IMPRINTS_WORDS
  const pageTableAt = imprintsAt + capacity.imprints * IMPRINT_WORDS
  const imprintPagesAt = pageTableAt + capacity.pages * PAGE_TABLE_WORDS
  const placementsAt = imprintPagesAt + capacity.pages * IMPRINT_PAGE_WORDS
  return {
    meshImprintsAt,
    imprintsAt,
    pageTableAt,
    imprintPagesAt,
    placementsAt,
    words: placementsAt + capacity.placements,
  }
}

/** The capacity the cache's ranges ask: each a power of two over what is in use, never under
 *  `LEAST`, and never less than `held` where that holds already. */
function capacityFor(
  cache: SurfaceAtlas,
  placements: number,
  held: Capacity | undefined,
): Capacity {
  const wanted = (least: number, used: number, kept?: number) =>
    Math.max(least, kept ?? 0, nextPow2(Math.max(1, used)))
  return {
    meshImprints: wanted(LEAST.meshImprints, cache.meshImprints.length, held?.meshImprints),
    imprints: wanted(LEAST.imprints, cache.imprints.length, held?.imprints),
    pages: wanted(LEAST.pages, cache.pages.length, held?.pages),
    placements: wanted(LEAST.placements, placements, held?.placements),
  }
}

/** Whether two capacities are the same. */
const sameCapacity = (a: Capacity, b: Capacity) =>
  a.meshImprints === b.meshImprints &&
  a.imprints === b.imprints &&
  a.pages === b.pages &&
  a.placements === b.placements

/** One past the largest index of `list`. */
function endOf(list: IndexList) {
  let end = 0
  for (let at = 0; at < list.count; at++) end = Math.max(end, list.list[at] + 1)
  return end
}

/** What the tables write of one kind of record: the section it goes to, its words, and how it fills
 *  its words for the index it is told. */
interface Section {
  /** Where its section begins: a function, never an accessor, which would make the section a
   *  dictionary. */
  at(): number
  readonly words: number
  fill(scratch: ImprintWords, offset: number, index: number): void
}

/** No index. */
const NONE = new Int32Array(0)

/** The indices of `list`, ascending; the list is left as it was. */
const sortedOf = (list: IndexList) =>
  list.count ? Int32Array.from(list.list.subarray(0, list.count)).sort() : NONE

/** What an update sends up: its words, one run after the other, and for each run where it goes in the
 *  tables and how many words it is (`runs`: pairs). */
function createUpload() {
  let words: ImprintWords = { f32: new Float32Array(0), u32: new Uint32Array(0) }
  const runs: number[] = []
  // Data fields kept up to date, never an accessor: one would make the upload a dictionary.
  const upload = {
    runs,
    /** Words written so far. */
    used: 0,
    words: words.u32,
    clear() {
      upload.used = 0
      runs.length = 0
    },
    /** The words of a run of `count` words that goes to word `to` of the tables, and where it starts in them. */
    add(to: number, count: number) {
      const at = upload.used
      const u32 = resized(words.u32, at + count)
      if (u32 !== words.u32) {
        words = { f32: new Float32Array(u32.buffer), u32 }
        upload.words = u32
      }
      runs.push(to, count)
      upload.used = at + count
      return { words, at }
    },
  }
  return upload
}

type Upload = ReturnType<typeof createUpload>

/** Adds the records `indices` of `section` to `upload`: each run of consecutive indices one run. */
function writeRuns(upload: Upload, section: Section, indices: ArrayLike<number>) {
  let from = 0
  while (from < indices.length) {
    let to = from + 1
    while (to < indices.length && indices[to] === indices[to - 1] + 1) to++
    const count = to - from
    const { words, at } = upload.add(
      section.at() + indices[from] * section.words,
      count * section.words,
    )
    for (let k = 0; k < count; k++) section.fill(words, at + k * section.words, indices[from + k])
    from = to
  }
}

/** The indices of a span array that hold an element: what a buffer made again is written with. */
const allocatedOf = (array: { readonly length: number; has(index: number): boolean }) => {
  const held: number[] = []
  for (let at = 0; at < array.length; at++) if (array.has(at)) held.push(at)
  return held
}

/** What the sections are written from: where each begins, the cache and the atlas's side, set by each update. */
interface TableSource {
  where: ReturnType<typeof layoutOf>
  cache: SurfaceAtlas
  side: number
}

/** The sections of the tables, each read from `source`. */
function sectionsOf(source: TableSource) {
  return {
    meshImprints: {
      at: () => source.where.meshImprintsAt,
      words: MESH_IMPRINTS_WORDS,
      fill: (w: ImprintWords, at: number, index: number) => {
        const { meshImprints } = source.cache
        writeMeshImprintsWords(w, at, meshImprints.has(index) ? meshImprints.at(index) : undefined)
      },
    },
    imprints: {
      at: () => source.where.imprintsAt,
      words: IMPRINT_WORDS,
      fill: (w: ImprintWords, at: number, index: number) => {
        const { imprints, meshImprints } = source.cache
        const imprint = imprints.has(index) ? imprints.at(index) : undefined
        const instance = imprint ? meshImprints.at(imprint.meshImprints) : undefined
        writeImprintWords(w, at, imprint, instance?.lightGroups ?? 0, instance?.movedAt ?? 0)
      },
    },
    pageTable: {
      at: () => source.where.pageTableAt,
      words: PAGE_TABLE_WORDS,
      fill: (w: ImprintWords, at: number, index: number) => {
        const { pages } = source.cache
        writePageTableWords(w.u32, at, pages.has(index) ? pages.at(index) : undefined)
      },
    },
    imprintPages: {
      at: () => source.where.imprintPagesAt,
      words: IMPRINT_PAGE_WORDS,
      fill: (w: ImprintWords, at: number, index: number) => {
        const { pages, imprints } = source.cache
        const page = pages.has(index) ? pages.at(index) : undefined
        const imprint = page && imprints.has(page.imprint) ? imprints.at(page.imprint) : undefined
        writeImprintPageWords(w, at, page, imprint, source.side)
      },
    },
    placements: {
      at: () => source.where.placementsAt,
      words: 1,
      fill: (w: ImprintWords, at: number, index: number) => {
        const meshImprints = source.cache.placements.get(index)?.meshImprints ?? -1
        w.u32[at] = meshImprints >= 0 ? meshImprints : NO_MESH_IMPRINTS
      },
    },
  } satisfies Record<string, Section>
}

type TableSections = ReturnType<typeof sectionsOf>

/** Writes every record of the cache: what a buffer made again holds. A placement with no mesh imprints
 *  reads as none, so every number of the table is written. */
function writeAll(
  upload: Upload,
  sections: TableSections,
  cache: SurfaceAtlas,
  placements: number,
) {
  writeRuns(upload, sections.meshImprints, allocatedOf(cache.meshImprints))
  writeRuns(upload, sections.imprints, allocatedOf(cache.imprints))
  const held = allocatedOf(cache.pages)
  writeRuns(upload, sections.pageTable, held)
  writeRuns(upload, sections.imprintPages, held)
  const ids = Array.from({ length: placements }, (_, id) => id)
  writeRuns(upload, sections.placements, ids)
}

/** Writes the records the cache's passes changed since the last image. */
function writeChanges(upload: Upload, sections: TableSections, { changes }: SurfaceAtlas) {
  writeRuns(upload, sections.meshImprints, sortedOf(changes.meshImprints))
  writeRuns(upload, sections.imprints, sortedOf(changes.imprints))
  const pages = sortedOf(changes.pages)
  writeRuns(upload, sections.pageTable, pages)
  writeRuns(upload, sections.imprintPages, pages)
  writeRuns(upload, sections.placements, sortedOf(changes.placements))
}

/** Writes the table's header into `header`. */
function writeHeader(
  header: Uint32Array,
  headerFloats: Float32Array,
  source: TableSource,
  placements: number,
  preExposure: number,
  colorBoost: number,
) {
  const { cache, where } = source
  header[TABLE_AT.imprints] = cache.imprints.length
  header[TABLE_AT.meshImprints] = cache.meshImprints.length
  header[TABLE_AT.pages] = cache.pages.length
  header[TABLE_AT.placements] = placements
  header[TABLE_AT.atlasSide] = source.side
  headerFloats[TABLE_AT.invAtlasSide] = source.side > 0 ? 1 / source.side : 0
  header[TABLE_AT.meshImprintsAt] = where.meshImprintsAt
  header[TABLE_AT.imprintsAt] = where.imprintsAt
  header[TABLE_AT.pageTableAt] = where.pageTableAt
  header[TABLE_AT.imprintPagesAt] = where.imprintPagesAt
  header[TABLE_AT.placementsAt] = where.placementsAt
  header[TABLE_AT.frame] = cache.frame
  headerFloats[TABLE_AT.invPreExposure] = 1 / preExposure
  headerFloats[TABLE_AT.colorBoost] = colorBoost
}

/** What the tables keep between two images. */
interface TableState {
  readonly device: GPUDevice
  readonly upload: Upload
  /** The header of this update, and the one the tables hold: sent only when they differ. */
  readonly header: Uint32Array<ArrayBuffer>
  readonly headerFloats: Float32Array
  readonly sentHeader: Uint32Array
  readonly source: TableSource
  readonly sections: TableSections
  buffer: GPUBuffer | undefined
  capacity: Capacity | undefined
  generation: number
  /** Where an update's words wait for their copy (`sendUpload`), kept from image to image: the
   *  range of the next update of the encoder `stagedFor` starts at `stagedAt`. */
  staging: GPUBuffer | undefined
  stagedFor: GPUCommandEncoder | undefined
  stagedAt: number
}

/** The kept upload staging's least size, in bytes. */
const STAGING_BYTES = 16384

/**
 * The kept staging's range of an update of `bytes` on `encoder`: the next one after the updates
 * of encoders not yet submitted — a write on the queue lands before their commands run, so each
 * takes its own range —, from the start once the encoder before was submitted. A staging with too
 * little room left is replaced by one of the power of two over the ranges taken with this update,
 * the update at its range in it: the updates of such an image fit from then on. With no pool of buffers to
 * take a smaller one from, it never shrinks; the one it replaces is retired once the image is
 * submitted: a copy already encoded from it still reads it. None where that staging would pass the
 * tables' own power of two, which bounds it: such an update has its own.
 */
function stagingFor(state: TableState, encoder: GPUCommandEncoder, bytes: number) {
  const before = state.stagedFor
  if (before !== encoder && before && isSettledEncoder(before)) state.stagedAt = 0
  state.stagedFor = encoder
  const needed = state.stagedAt + bytes
  if (!state.staging || state.staging.size < needed) {
    const size = Math.max(STAGING_BYTES, nextPow2(needed))
    if (size > Math.max(STAGING_BYTES, nextPow2(state.buffer!.size))) return undefined
    if (state.staging) retire(state.device, state.staging)
    // The update takes the range it would have had in one staging of them all.
    state.staging = state.device.createBuffer({
      label: 'Trillion3D surface atlas tables upload',
      size,
      usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    })
  }
  const at = state.stagedAt
  state.stagedAt = at + bytes
  return at
}

/** An upload buffer of the words of an update the kept staging does not take — the tables made
 *  again, written whole, or more than the staging may hold —, its own, retired once the image is
 *  submitted. */
function ownStaging(device: GPUDevice, upload: Upload) {
  const staging = device.createBuffer({
    label: 'Trillion3D surface atlas tables upload',
    size: upload.used * 4,
    usage: GPUBufferUsage.COPY_SRC,
    mappedAtCreation: true,
  })
  new Uint32Array(staging.getMappedRange()).set(upload.words.subarray(0, upload.used))
  staging.unmap()
  retire(device, staging)
  return staging
}

/** Sends what `upload` holds into the tables, each run copied on `encoder` where the update stands:
 *  from the kept staging (`stagingFor`) the words written on the queue — an image's updates, no
 *  buffer made once it holds them —, or from an upload buffer of their own (`ownStaging`) where
 *  they are the tables written whole (`whole`: made again, once) or the staging takes none. */
function sendUpload(state: TableState, encoder: GPUCommandEncoder, whole: boolean) {
  const { upload, device } = state
  const kept = whole ? undefined : stagingFor(state, encoder, upload.used * 4)
  let staging: GPUBuffer, base: number
  if (kept === undefined) {
    staging = ownStaging(device, upload)
    base = 0
  } else {
    base = kept
    staging = state.staging!
    // The words are a plain buffer's (`createUpload` makes them), never a shared one's.
    const words = upload.words as Uint32Array<ArrayBuffer>
    device.queue.writeBuffer(staging, base, words, 0, upload.used)
  }
  const { runs } = upload
  for (let k = 0, from = 0; k < runs.length; k += 2) {
    encoder.copyBufferToBuffer(
      staging,
      base + from * 4,
      state.buffer!,
      runs[k]! * 4,
      runs[k + 1]! * 4,
    )
    from += runs[k + 1]!
  }
  upload.clear()
}

/** Brings the buffer level with `cache` on `encoder` (`SurfaceTables.update`). */
function updateTables(
  state: TableState,
  cache: SurfaceAtlas,
  preExposure: number,
  colorBoost: number,
  encoder: GPUCommandEncoder,
): boolean {
  const { device, upload, source, sections } = state
  const { changes } = cache
  const wanted = capacityFor(cache, endOf(changes.placements), state.capacity)
  const grown = !state.buffer || !state.capacity || !sameCapacity(wanted, state.capacity)
  if (grown) {
    if (state.buffer) retire(device, state.buffer)
    source.where = layoutOf(wanted)
    state.buffer = device.createBuffer({
      label: 'Trillion3D surface atlas tables',
      size: source.where.words * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    })
    state.capacity = wanted
    state.generation++
  }
  source.cache = cache
  source.side = cache.atlasPages * PAGE_SIZE
  const placements = state.capacity!.placements
  if (grown) writeAll(upload, sections, cache, placements)
  else writeChanges(upload, sections, cache)
  changes.imprints.clear()
  changes.meshImprints.clear()
  changes.pages.clear()
  changes.placements.clear()
  const { header, headerFloats, sentHeader } = state
  writeHeader(header, headerFloats, source, placements, preExposure, colorBoost)
  if (grown || header.some((word, at) => word !== sentHeader[at])) {
    const { words, at } = upload.add(0, TABLE_HEADER_WORDS)
    words.u32.set(header, at)
    sentHeader.set(header)
  }
  if (upload.used) sendUpload(state, encoder, grown)
  return grown
}

/** Gives the buffer and its staging back, retired: the cache is let go in the middle of an image (`release`, `frame.ts`), whose
 *  passes encoded before it may bind the tables — destroyed at once, the image's submit named a destroyed buffer and the device was
 *  lost. They go once that image is submitted, as the atlases' do. */
function retireTables(state: TableState) {
  if (state.buffer) retire(state.device, state.buffer)
  state.buffer = undefined
  if (state.staging) retire(state.device, state.staging)
  state.staging = state.stagedFor = undefined
  state.source.cache = undefined as unknown as SurfaceAtlas
}

/** What the tables keep between two updates, nothing made on the GPU yet. */
function createTableState(device: GPUDevice): TableState {
  /** What the records are written from. */
  const source: TableSource = {
    where: layoutOf({ meshImprints: 0, imprints: 0, pages: 0, placements: 0 }),
    cache: undefined as unknown as SurfaceAtlas,
    side: 0,
  }
  const header = new Uint32Array(TABLE_HEADER_WORDS)
  return {
    device,
    upload: createUpload(),
    header,
    headerFloats: new Float32Array(header.buffer),
    sentHeader: new Uint32Array(TABLE_HEADER_WORDS),
    source,
    sections: sectionsOf(source),
    buffer: undefined,
    capacity: undefined,
    generation: 0,
    staging: undefined,
    stagedFor: undefined,
    stagedAt: 0,
  }
}

/** The tables of a surface atlas on the GPU. */
export function createSurfaceTables(device: GPUDevice) {
  const state = createTableState(device)
  // The buffer, its generation and the bytes held in data fields, written again by the two calls
  // that move them, never an accessor: one would make the tables a dictionary.
  const tables = {
    /** The buffer the reads bind, none before the first `update`. */
    buffer: state.buffer,
    /** How many times the buffer was made: a bind group made over it is made again when it moves. */
    generation: state.generation,
    /** The bytes held: the tables and their upload staging. */
    bytes: 0,
    /**
     * Brings the buffer level with `cache`, as a step of `encoder`: the records its passes changed are
     * copied in and its header, the buffer made again where a section's capacity is passed — the one it
     * replaces holds the tables as they were until the image is submitted. The table from a placement's
     * number to its mesh imprints' index is the cache's own (`SurfaceAtlas.placements`); `preExposure` is the
     * number the light is kept multiplied by, `colorBoost` the boost of the diffuse colour. True when the
     * buffer is another.
     */
    update(
      cache: SurfaceAtlas,
      preExposure: number,
      colorBoost: number,
      encoder: GPUCommandEncoder,
    ): boolean {
      try {
        return updateTables(state, cache, preExposure, colorBoost, encoder)
      } finally {
        shown()
      }
    },
    /** Gives the buffer and its staging back (`retireTables`). */
    dispose() {
      retireTables(state)
      shown()
    },
  }
  const shown = () => {
    tables.buffer = state.buffer
    tables.generation = state.generation
    tables.bytes = (state.buffer?.size ?? 0) + (state.staging?.size ?? 0)
  }
  return tables
}

/** The tables of a surface atlas (`createSurfaceTables`). */
export type SurfaceTables = ReturnType<typeof createSurfaceTables>
