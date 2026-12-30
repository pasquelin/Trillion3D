import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { createChangedRuns } from '../residency/ranges.ts'
import type { DeformationOutput } from '../selection/types.ts'
import type { RootOffsetRow } from '../rows/page/offsetRow.ts'
import { deformCountWord, deformOutputWord } from '../../modules/deformation/engine.ts'
import {
  NO_OUTPUTS,
  PLACEMENT_EVALUATE,
  PLACEMENT_FADE_SHIFT,
  PLACEMENT_HLOD_SHIFT,
  PLACEMENT_WORLD_SWITCHED,
  PLACEMENT_INFO,
  PLACEMENT_INFO_BYTES,
  PLACEMENT_INFO_WORDS,
  PLACEMENT_LAYER_MASK,
  PLACEMENT_LAYER_SHIFT,
  PLACEMENT_OBJECT_BITS,
  PLACEMENT_VELOCITY,
} from '../dag/info/placementInfoLayout.ts'
import { grownLength, resized } from '../../../../math/src/sequence/resized.ts'
import { rowFadeGroup, rowRandom, type PlacementOf } from '../../placement/rows/rows.ts'
import {
  compactRuns,
  keptBefore,
  renumberMarks,
  type Renumbering,
} from '../../placement/ranks/rankMap.ts'

/** What the placement records are made from, read when a record is made. */
export type PlacementInfoSource = {
  /** The float-pool record of placement `rank`'s deformation plus one, zero for none. */
  deformWord(rank: number): number
  /** The offset switches of the object of placement `rank`, none for the defaults. */
  offsets(rank: number): RootOffsetRow | undefined
  /** The HLOD index placement `rank` draws as (`drawnAsHlod`). */
  hlod(rank: number): number
  /** Whether placement `rank` draws by a world's switch (`PLACEMENT_WORLD_SWITCHED`). */
  switched(rank: number): boolean
  /** What a page's index adds to reach its cluster record, and the placement's first page. */
  infoShift(rank: number): number
  pageBase(rank: number): number
  /** The deformed results of the placement's pages, by the page's rank in it (`ClusterRoot.deformationOutputs`). */
  outputs(rank: number): readonly (DeformationOutput | undefined)[] | undefined
  /** The pages placement `rank` holds. */
  pageCount(rank: number): number
  /** The row placement `rank` reads, none for a placement of no row: a copy of a model's instances
   *  carries its random number and its fade group there (`PlacementRows.instanceData`). */
  row(rank: number): PlacementOf | undefined
  /** The centre of the whole copy placement `rank` belongs to in its primitive's space, into
   *  `into` (`rowCopyCentre`): what a copy's fade is measured to, every mesh of the copy at the
   *  same point. */
  centre(rank: number, into: Float64Array): void
  /** Told at each record made of a copy of a model's instances (one that carries a random number or
   *  a fade group): the session draws copies from then on (`WebgpuVisState.drawsCopies`), and copies
   *  that fade where this one does (`fades`, `WebgpuVisState.fadesCopies`). */
  drawsCopy(fades: boolean): void
  /** Told when placement `rank`'s record moves the point it is culled at by its draw distance: a
   *  copy that took or left its fade group, or whose copy's centre moved — the tree's leaf that
   *  holds that point is written again (`GpuSelection.cullPointMoved`). */
  cullMoved(rank: number): void
  /** The coplanar layer of placement `rank` among the placed objects it shares a plane with
   *  (`../../placement/coplanar/coplanarLayers.ts`), in its switches from `PLACEMENT_LAYER_SHIFT`. */
  layer(rank: number): number
}

/** What the tables hold: the records' words and floats, the results, and what is to be sent. */
interface InfoTables {
  /** What the records are made from, bound once the session that holds them exists (`bind`). */
  source: PlacementInfoSource
  words: Uint32Array<ArrayBuffer>
  // The same words as floats, one view for every record: replaced with `words` when they grow.
  floats: Float32Array
  count: number
  outputs: Uint32Array<ArrayBuffer>
  outputsBase: Int32Array
  outputsUsed: number
  /** The first placements whose results are laid out: a compaction leaves none. */
  laid: number
  /** Where the placements that deform no more held their results: one that deforms again takes them back. */
  readonly spare: Map<number, number>
  dirty: ReturnType<typeof createChangedRuns>
  outputsDirty: boolean
  grown: boolean
}

const at = PLACEMENT_INFO.at

/** The tables holding `placements`: made larger by the one growth rule only when their room is
 *  short, and sent whole then; a placement more in the room they hold takes it, nothing copied,
 *  its record marked. */
const fit = (s: InfoTables, placements: number) => {
  if (placements <= s.count) return
  const held = s.words.length / PLACEMENT_INFO_WORDS
  if (placements > held) {
    const capacity = grownLength(held, placements)
    const next = new Uint32Array(capacity * PLACEMENT_INFO_WORDS)
    next.set(s.words)
    s.words = next
    s.floats = new Float32Array(next.buffer)
    const bases = new Int32Array(capacity).fill(-1)
    bases.set(s.outputsBase)
    s.outputsBase = bases
    s.grown = true
  }
  for (let rank = s.count; rank < placements; rank++) s.dirty.mark(rank)
  s.count = placements
}

/** Placement `rank`'s record made from its sources. */
const make = (s: InfoTables, rank: number) => {
  const { source, words, floats } = s
  const base = rank * PLACEMENT_INFO_WORDS
  const object = source.offsets(rank)
  // The defaults of the switches: evaluated, a motion, never stopped by the distance.
  const evaluate = object?.evaluate ?? true,
    velocity = object?.velocity ?? true
  words[base + at.deform] = source.deformWord(rank)
  // A copy of a model's instances: its random number, and its fade group above the marked depth's
  // bits, its fade measured to the centre of the whole copy (`PlacementRows.instanceData`).
  const row = source.row(rank),
    group = rowFadeGroup(row),
    random = rowRandom(row)
  if (random || group) source.drawsCopy(group !== 0)
  const faded = words[base + at.markedDepth] >>> PLACEMENT_FADE_SHIFT !== 0
  words[base + at.switches] =
    (evaluate ? PLACEMENT_EVALUATE : 0) |
    (velocity ? PLACEMENT_VELOCITY : 0) |
    ((object?.bits ?? 0) & PLACEMENT_OBJECT_BITS) |
    ((source.layer(rank) & PLACEMENT_LAYER_MASK) << PLACEMENT_LAYER_SHIFT) |
    (source.switched(rank) ? PLACEMENT_WORLD_SWITCHED : 0) |
    (source.hlod(rank) << PLACEMENT_HLOD_SHIFT)
  floats[base + at.wpoDisableSq] = (object?.disable ?? 0) ** 2
  floats[base + at.wpoMost] = object?.most ?? 0
  words[base + at.outputs] = s.outputsBase[rank] >= 0 ? s.outputsBase[rank] : NO_OUTPUTS
  words[base + at.infoShift] = source.infoShift(rank)
  words[base + at.pageBase] = source.pageBase(rank)
  floats[base + at.random] = random
  words[base + at.markedDepth] = (object?.markedDepth ?? 0) | (group << PLACEMENT_FADE_SHIFT)
  if (group) source.centre(rank, centre)
  // A copy that fades took or left its group, or its centre moved: the point it is culled at did.
  let moved = faded !== (group !== 0)
  for (let a = 0; a < 3; a++) {
    const value = Math.fround(group ? centre[a] : (object?.centre[a] ?? 0))
    moved ||= group !== 0 && floats[base + at.wpoCentre + a] !== value
    floats[base + at.wpoCentre + a] = value
  }
  if (moved) source.cullMoved(rank)
}

/** Scratch: a copy's centre. */
const centre = new Float64Array(3)

/** The deformed results of placement `rank` as its source says them, two words a page: laid out behind the others' where it
 *  held none, where it last held them if it did once (`spare`); one that deforms none holds none. */
const layResults = (s: InfoTables, rank: number) => {
  const { source, outputsBase, spare } = s,
    list = source.outputs(rank),
    held = outputsBase[rank]
  if (!list?.some(Boolean)) {
    if (held >= 0) spare.set(rank, held)
    outputsBase[rank] = -1
    return
  }
  const pages = source.pageCount(rank)
  let base = held >= 0 ? held : (spare.get(rank) ?? -1)
  if (base < 0) {
    base = s.outputsUsed
    s.outputsUsed += 2 * pages
    s.outputs = resized(s.outputs, s.outputsUsed)
    s.outputsDirty = true
  }
  if (spare.size) spare.delete(rank)
  outputsBase[rank] = base
  for (let page = 0; page < pages; page++) {
    const at = base + 2 * page,
      count = deformCountWord(list[page]),
      output = deformOutputWord(list[page])
    if (s.outputs[at] === count && s.outputs[at + 1] === output) continue
    s.outputs[at] = count
    s.outputs[at + 1] = output
    s.outputsDirty = true
  }
}

/** The deformed results of the placements from `from` on laid out behind the others' (`layResults`): from 0, those of every
 *  placement again. */
const layOutputs = (s: InfoTables, placements: number, from = 0) => {
  if (!from) {
    s.outputsUsed = 0
    s.outputsDirty = true
    s.spare.clear()
  }
  s.outputsBase.fill(-1, from, placements)
  for (let rank = from; rank < placements; rank++) layResults(s, rank)
  s.laid = placements
}
/** The records of the placements from `from` on marked to be made again. */
const markRange = (s: InfoTables, placements: number, from = 0) => {
  for (let rank = from; rank < placements; rank++) s.dirty.mark(rank)
}

/** The records marked made again — every one where `whole` — and sent to `buffer`: their runs alone, or the whole table where it
 *  grew or the buffer is new (`fresh`); the results to `outputBuffer` likewise. */
const flushInfo = (
  s: InfoTables,
  device: GPUDevice,
  buffer: GPUBuffer,
  outputBuffer: GPUBuffer,
  whole: boolean,
  fresh: boolean,
) => {
  if (whole) markRange(s, s.count)
  const all = whole || fresh || s.grown
  s.outputsDirty ||= all
  s.grown = false
  flushRecords(s, device, buffer, all)
  if (s.outputsDirty && s.outputsUsed * 4 <= outputBuffer.size) {
    if (s.outputsUsed)
      device.queue.writeBuffer(outputBuffer, 0, s.outputs.subarray(0, s.outputsUsed))
    s.outputsDirty = false
  }
}

/** The tables fitted to `placements`, their results laid out again and every record marked. */
const remakeAll = (s: InfoTables, placements: number) => {
  fit(s, placements)
  layOutputs(s, placements)
  markRange(s, placements)
}

/** The tables fitted to `placements`, the results and the records of those that joined alone made: the others' stand. */
const joinedTo = (s: InfoTables, placements: number) => {
  const from = Math.min(s.laid, placements)
  fit(s, placements)
  layOutputs(s, placements, from)
  markRange(s, placements, from)
}
/** The tables at the placements `r` keeps (`../../placement/ranks/rankMap.ts`), between two images:
 *  each record moved down to its new rank in place, its words as last made — what the record made
 *  again is compared with, the point a copy is culled at among them (`make`) —, the marks at their
 *  new ranks, and the count the placements that stay. The results are laid out again and every
 *  record made again once the lists follow, by the float pool's tail laid out whole
 *  (`../../modules/deformation/outputs.ts`, `followPooledBlocks`). */
const renumberInfo = (s: InfoTables, r: Renumbering) => {
  compactRuns(s.words, r, PLACEMENT_INFO_WORDS)
  renumberMarks(s.dirty, r)
  s.count = keptBefore(r, s.count)
  s.laid = 0
}

/** The `count` records from `first` on sent to `buffer`. */
const sendRecords = (
  s: InfoTables,
  device: GPUDevice,
  buffer: GPUBuffer,
  first: number,
  count: number,
) => {
  const at = first * PLACEMENT_INFO_BYTES,
    end = at + count * PLACEMENT_INFO_BYTES
  // The caller sized the buffer to the table (`placementTables.ts`): a run past its end is a
  // broken invariant, and stays marked.
  if (end > buffer.size)
    throw new RangeError(
      `Placement records ${first}..${first + count - 1} lie past the info buffer (${buffer.size} bytes).`,
    )
  const from = first * PLACEMENT_INFO_WORDS
  device.queue.writeBuffer(buffer, at, s.words.subarray(from, from + count * PLACEMENT_INFO_WORDS))
}
/** The records marked made and written to `buffer`, run by run, or with every other at once (`all`). */
const flushRecords = (s: InfoTables, device: GPUDevice, buffer: GPUBuffer, all: boolean) => {
  const { count: runs, pairs } = s.dirty.runs()
  for (let r = 0; r < runs; r++) {
    const first = pairs[r * 2],
      last = pairs[r * 2 + 1]
    for (let rank = first; rank <= last; rank++) make(s, rank)
    if (!all) sendRecords(s, device, buffer, first, last - first + 1)
  }
  if (all && s.count) sendRecords(s, device, buffer, 0, s.count)
  s.dirty.clear()
}

/**
 * THE PLACEMENTS' RECORDS and the deformed results of their pages, as the GPU reads them
 * (`../dag/info/placementInfoLayout.ts`): kept on the host, sent in runs when marked
 * (`mark`, `flush`), made from the session's sources once they are bound (`bind`). A placement is marked when it is made or when anything its record holds
 * changed; its results are laid out again with it. Both tables grow with the placements by the one
 * growth rule, sent whole when they grew.
 */
export function createPlacementInfo() {
  const words = new Uint32Array(PLACEMENT_INFO_WORDS)
  const s: InfoTables = {
    source: undefined as unknown as PlacementInfoSource,
    words,
    floats: new Float32Array(words.buffer),
    count: 0,
    outputs: new Uint32Array(2),
    outputsBase: new Int32Array(1).fill(-1),
    outputsUsed: 0,
    laid: 0,
    spare: new Map(),
    dirty: createChangedRuns(),
    outputsDirty: true,
    grown: true,
  }
  return joined({
    /** What the records are made from: bound before the first record is made. */
    bind(next: PlacementInfoSource) {
      s.source = next
    },
    /** The tables hold room for `placements`: a table that grew is sent whole at the next flush. */
    ensure: (placements: number) => fit(s, placements),
    /** Placement `rank` made or changed: its record is made again and sent at the next flush. */
    mark(rank: number) {
      fit(s, rank + 1)
      if (rank < s.laid) layResults(s, rank)
      s.dirty.mark(rank)
    },
    /** The placements `[0, placements)` all made again, their results laid out again. */
    markAll: (placements: number) => remakeAll(s, placements),
    /** The results of the placements laid out again: a root's deformation started or stopped, the
     *  float pool's tail moved. Every placement's record is made again, those that hold a base. */
    layOut: (placements: number) => remakeAll(s, placements),
    /** Placements joined behind the others, up to `placements`: what a join costs, not the session's. */
    joined: (placements: number) => joinedTo(s, placements),
    /** The tables at the placements a compaction keeps (`renumberInfo`). */
    renumber: (r: Renumbering) => renumberInfo(s, r),
    /** The records marked sent to `buffer`, every one made again where `whole`, those that stand sent with them where
     *  `buffer` is another than the last (`fresh`) or the table grew (`flushInfo`). */
    flush: (
      device: GPUDevice,
      buffer: GPUBuffer,
      outputBuffer: GPUBuffer,
      whole: boolean,
      fresh = false,
    ) => flushInfo(s, device, buffer, outputBuffer, whole, fresh),
    /** Placements the table holds room for, and the words the results take. */
    get capacity() {
      return s.words.length / PLACEMENT_INFO_WORDS
    },
    get outputWords() {
      return s.outputsUsed
    },
    get hostBytes() {
      return s.words.byteLength + s.outputs.byteLength + s.outputsBase.byteLength
    },
  })
}
