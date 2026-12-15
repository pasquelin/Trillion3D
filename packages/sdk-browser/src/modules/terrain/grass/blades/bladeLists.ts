import { GRASS_BLADES_PASS_PREFIX } from '../../../../diagnostic/time/stage/passLabels.ts'
import { viewState } from '../../../../frame/backend/state/viewState.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { sizedBuffer } from '../../../../gpu/core/sizedBuffer.ts'
import { uniformBlock, type UniformBlock } from '../../../../gpu/core/uniformBlock.ts'
import {
  BLADE_RECORDS_MOST,
  bladeTileThreads,
  createBladeSeedValues,
  type BladeSeedValues,
} from './seed.ts'
import { BLADE_ARGS_WORDS, BLADE_COUNTERS, BLADE_RECORD_BYTES, BLADE_SEED } from './seedWgsl.ts'

/**
 * WHAT ONE VARIETY OF BLADES IS SOWN INTO, for one view (`seedPass.ts` fills it, the raster reads
 * it): its uniform (`BLADE_SEED`, its words filled at each image, sent where they moved), the listed tiles of
 * the first pass, the counters (tiles listed, blades placed in each range), the drawn blades
 * (`BladeRecord`, three ranges from the bases its values lay, `bladeRecordsFor`), and the arguments
 * — the second pass's dispatch, then the three draws' (`BLADE_ARGS_WORDS`). Nothing a blade's is
 * kept from an image to the next: the lists are written anew at each.
 */
export interface BladeLists {
  readonly device: GPUDevice
  /** The uniform and the words it is written from (`writeBladeSeed`), sent where they changed. */
  readonly uniform: UniformBlock
  /** The listed tiles, grown when a view needs more (`sizedBuffer`). */
  tiles: GPUBuffer
  readonly counters: GPUBuffer
  /** The drawn blades, grown when the ranges need more, `BLADE_RECORDS_MOST` at most. */
  records: GPUBuffer
  readonly args: GPUBuffer
}

/** Bytes the lists hold beside their tiles and their records. */
export const BLADE_LISTS_BYTES = 4 * BLADE_SEED.words + 4 * BLADE_COUNTERS + 4 * BLADE_ARGS_WORDS

/** A variety of a view: its seeding's values (`bladeSeedValuesOf`), its lists once sown
 *  (`ensureBladeLists`), and whether each was asked since the last sweep (`sweepBladeLists`). */
interface HeldVariety {
  readonly values: BladeSeedValues
  lists: BladeLists | undefined
  asked: boolean
  sown: boolean
}

/** A view's varieties by the key its caller holds each by — one that stays while the variety's
 *  fields change (its grass's entry, whose checked variety alone `TerrainGrass.setVariety`
 *  replaces), never the checked variety itself, or each change would hold lists anew. */
type ViewVarieties = Map<object, HeldVariety>

const bytesOf = (lists: BladeLists) => BLADE_LISTS_BYTES + lists.tiles.size + lists.records.size

let counted = 0
function countVariety(variety: HeldVariety) {
  if (variety.lists) counted += bytesOf(variety.lists)
}
const sumBytes = (all: ViewVarieties) => {
  counted = 0
  all.forEach(countVariety)
  return counted
}

function retireVariety(variety: HeldVariety) {
  if (variety.lists) retireLists(variety.lists)
}

/** A view's varieties, let go with the view (`releaseBladeListsView`). */
const held = viewState<ViewVarieties>((all) => {
  all.forEach(retireVariety)
  all.clear()
}, sumBytes)

function retireLists(lists: BladeLists, replaced = false) {
  const { device } = lists
  retire(device, lists.uniform.buffer, replaced)
  retire(device, lists.tiles, replaced)
  retire(device, lists.counters, replaced)
  retire(device, lists.records, replaced)
  retire(device, lists.args, replaced)
}

/** The labels of the buffers grown at an image, made once. */
const TILES_LABEL = `${GRASS_BLADES_PASS_PREFIX}tiles`,
  RECORDS_LABEL = `${GRASS_BLADES_PASS_PREFIX}records`

/** The tiles' buffer, `held` itself where it has room for `tiles` of them. */
const tilesBuffer = (device: GPUDevice, held: GPUBuffer | undefined, tiles: number) =>
  sizedBuffer(device, held, 4 * Math.max(tiles, 1), GPUBufferUsage.STORAGE, TILES_LABEL)

/** The records' buffer, `held` itself where it has room for `records`; else grown — twice at least,
 *  never past `BLADE_RECORDS_MOST` —, the old one retired with the image that may name it. */
function recordsBuffer(device: GPUDevice, held: GPUBuffer | undefined, records: number) {
  const bytes = BLADE_RECORD_BYTES * Math.max(records, 1)
  if (held && held.size >= bytes) return held
  const grown = Math.min(
    Math.max(bytes, held ? 2 * held.size : 0),
    BLADE_RECORD_BYTES * BLADE_RECORDS_MOST,
  )
  return sizedBuffer(
    device,
    held,
    Math.max(grown, bytes),
    GPUBufferUsage.STORAGE,
    RECORDS_LABEL,
    undefined,
    true,
  )
}

function createLists(device: GPUDevice, values: BladeSeedValues): BladeLists {
  const buffer = (label: string, size: number, usage: GPUBufferUsageFlags) =>
    device.createBuffer({ label: `${GRASS_BLADES_PASS_PREFIX}${label}`, size, usage })
  return {
    device,
    uniform: uniformBlock(device, `${GRASS_BLADES_PASS_PREFIX}seed`, 4 * BLADE_SEED.words),
    tiles: tilesBuffer(device, undefined, bladeTileThreads(values)),
    counters: buffer(
      'counters',
      4 * BLADE_COUNTERS,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    ),
    records: recordsBuffer(device, undefined, values.ranges[3]),
    args: buffer(
      'arguments',
      4 * BLADE_ARGS_WORDS,
      GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_SRC,
    ),
  }
}

/** The variety `key` of the view of `gpu`, made at the first ask. */
function varietyOf(gpu: { viewKey?: object }, key: object) {
  let all = held.get(gpu)
  if (!all) held.set(gpu, (all = new Map()))
  let variety = all.get(key)
  if (!variety)
    all.set(
      key,
      (variety = { values: createBladeSeedValues(), lists: undefined, asked: false, sown: false }),
    )
  return variety
}

/**
 * The seeding's values of the variety `key` for the view of `gpu`, to fill at this image
 * (`bladeSeedValues`' `into`): made at the first ask, the same after, so an image allocates
 * nothing; kept while asked at each image (`sweepBladeLists`).
 */
export function bladeSeedValuesOf(gpu: { viewKey?: object }, key: object) {
  const variety = varietyOf(gpu, key)
  variety.asked = true
  return variety.values
}

/**
 * The lists the variety `key` is sown into for the view of `gpu` on `device`, with room for its
 * values as written at this image (`bladeSeedValuesOf`): `bladeTileThreads` tiles and `ranges[3]`
 * records. Made at the first ask, found again after at no allocation, grown when the values need
 * more (the old buffers retired with the image that may name them); made again on a replaced
 * device, the old ones destroyed at once. Kept while sown at each image (`sweepBladeLists`).
 */
export function ensureBladeLists(device: GPUDevice, gpu: { viewKey?: object }, key: object) {
  const variety = varietyOf(gpu, key),
    values = variety.values
  variety.asked = variety.sown = true
  let lists = variety.lists
  if (lists && lists.device !== device) {
    retireLists(lists, true)
    lists = undefined
  }
  if (!lists) return (variety.lists = createLists(device, values))
  lists.tiles = tilesBuffer(device, lists.tiles, bladeTileThreads(values))
  lists.records = recordsBuffer(device, lists.records, values.ranges[3])
  return lists
}

let sweeping: ViewVarieties | undefined
function sweepVariety(variety: HeldVariety, key: object) {
  if (!variety.sown && variety.lists) {
    retireLists(variety.lists)
    variety.lists = undefined
  }
  // A key deleted while the map is walked: the walk goes on past it, as `forEach` says.
  if (!variety.asked) sweeping!.delete(key)
  variety.asked = variety.sown = false
}

/**
 * The view of `gpu`'s varieties after an image sowed them all: the lists of a variety not sown at
 * this image (`ensureBladeLists`) let go — a variety whose values were none, a grass that ended, a
 * terrain gone —, retired with the image that may name them; a variety not asked at all
 * (`bladeSeedValuesOf`) forgotten. Allocates nothing.
 */
export function sweepBladeLists(gpu: { viewKey?: object }) {
  const all = held.get(gpu)
  if (!all) return
  sweeping = all
  all.forEach(sweepVariety)
  sweeping = undefined
}

/** Every list of the view of `gpu` let go: whether it held any. */
export const releaseBladeListsView = (gpu: { viewKey?: object }) => held.release(gpu)

/** The bytes the view of `gpu`'s lists hold. */
export function bladeListsBytes(gpu: { viewKey?: object }) {
  const all = held.get(gpu)
  return all ? sumBytes(all) : 0
}
