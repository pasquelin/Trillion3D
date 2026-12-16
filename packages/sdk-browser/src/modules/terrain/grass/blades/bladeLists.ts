import { alignUp } from '../../../../../../math/src/scalar/integers.ts'
import { clamp } from '../../../../../../math/src/scalar/reals.ts'
import { GRASS_BLADES_PASS_PREFIX } from '../../../../diagnostic/time/stage/passLabels.ts'
import { viewState } from '../../../../frame/backend/state/viewState.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { sizedBuffer } from '../../../../gpu/core/sizedBuffer.ts'
import { uniformBlock, type UniformBlock } from '../../../../gpu/core/uniformBlock.ts'
import {
  BLADE_RECORDS_MOST,
  BLADE_ROOM_STEP,
  bladeTileThreads,
  createBladeSeedValues,
  type BladeSeedValues,
} from './seed.ts'
import { BLADE_ARGS_WORDS, BLADE_COUNTERS, BLADE_RECORD_BYTES, BLADE_SEED } from './seedWgsl.ts'

/**
 * WHAT ONE VARIETY OF BLADES IS SOWN INTO, for one view (`seedPass.ts` fills it, the raster reads
 * it): its uniform (`BLADE_SEED`, its words filled at each image, sent where they moved), the listed tiles of
 * the first pass, the counters (`BLADE_COUNTERS`: tiles listed, blades placed in each range, the
 * surplus in the nearest's room from its top), the drawn blades (`BladeRecord`, four ranges from
 * the bases its values lay, `bladeRecordsFor`, the fourth to `ditherEnd`), and the arguments — the
 * second pass's dispatch, then the five draws' by range (`BLADE_ARGS_WORDS`, drawn in
 * `BLADE_DRAW_ORDER`). Nothing a blade's is kept from an image to the next: the lists are written
 * anew at each.
 */
export interface BladeLists {
  readonly device: GPUDevice
  /** The uniform and the words it is written from (`writeBladeSeed`), sent where they changed. */
  readonly uniform: UniformBlock
  /** The listed tiles, grown when a view needs more (`sizedBuffer`). */
  tiles: GPUBuffer
  readonly counters: GPUBuffer
  /** The drawn blades, sized to the ranges' need (`bladeRecordsRoom`), `BLADE_RECORDS_MOST` at
   *  most: grown at once, shrunk once the need stays under half of them a while. */
  records: GPUBuffer
  /** The images in a row the records' need stayed under half of them (`BLADE_RECORDS_SHRINK_IMAGES`). */
  recordsSpare: number
  readonly args: GPUBuffer
}

/** Bytes the lists hold beside their tiles and their records. */
export const BLADE_LISTS_BYTES = 4 * BLADE_SEED.words + 4 * BLADE_COUNTERS + 4 * BLADE_ARGS_WORDS

/** What a variety holds for a view beside the lists it is sown into — its shadows'
 *  (`shadowPass.ts`) —: made by its owner at its first ask, kept while asked at each image, let go
 *  with the variety and the view, or at once on a replaced device (`ensureBladeSideLists`). */
export interface BladeSideLists {
  readonly device: GPUDevice
  /** The bytes it holds. */
  readonly bytes: number
  /** Its buffers retired with the image that may name them; at once where `replaced`. */
  retire(replaced: boolean): void
}

/** A variety of a view: its seeding's values (`bladeSeedValuesOf`), its lists once sown
 *  (`ensureBladeLists`), what it holds beside them (`ensureBladeSideLists`), and whether each was
 *  asked since the last sweep (`sweepBladeLists`). */
interface HeldVariety {
  readonly values: BladeSeedValues
  lists: BladeLists | undefined
  side: BladeSideLists | undefined
  asked: boolean
  sown: boolean
  sideAsked: boolean
}

/** A view's varieties by the key its caller holds each by — one that stays while the variety's
 *  fields change (its grass's entry, whose checked variety alone `TerrainGrass.setVariety`
 *  replaces), never the checked variety itself, or each change would hold lists anew. */
type ViewVarieties = Map<object, HeldVariety>

const bytesOf = (lists: BladeLists) => BLADE_LISTS_BYTES + lists.tiles.size + lists.records.size

let counted = 0
function countVariety(variety: HeldVariety) {
  if (variety.lists) counted += bytesOf(variety.lists)
  if (variety.side) counted += variety.side.bytes
}
const sumBytes = (all: ViewVarieties) => {
  counted = 0
  all.forEach(countVariety)
  return counted
}

function retireVariety(variety: HeldVariety) {
  if (variety.lists) retireLists(variety.lists)
  variety.side?.retire(false)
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

/** Images in a row the records' need stays under half of them before they shrink to it. */
export const BLADE_RECORDS_SHRINK_IMAGES = 120

/** The most records one binding of `device` holds, in whole steps of the ranges' rooms
 *  (`BLADE_ROOM_STEP`): `maxStorageBufferBindingSize` — 128 MiB on a device granted no more, under
 *  the most a variety's ranges may ask (`BLADE_RECORDS_MOST`) — and its largest buffer. Never under a
 *  step: WebGPU grants every device 128 MiB. */
export const bladeRecordsLimit = (device: Pick<GPUDevice, 'limits'>) => {
  const { maxStorageBufferBindingSize: binding, maxBufferSize: buffer } = device.limits
  const most = Math.floor(Math.min(binding, buffer) / BLADE_RECORD_BYTES)
  return clamp(most - (most % BLADE_ROOM_STEP), BLADE_ROOM_STEP, BLADE_RECORDS_MOST)
}

/** The records a buffer is made for to hold `records`: a quarter more, in whole steps of the
 *  ranges' rooms (`BLADE_ROOM_STEP`), `most` at most — `BLADE_RECORDS_MOST`, or what one binding of
 *  the device holds (`bladeRecordsLimit`) —: room for the rooms to move by a few steps as the eye
 *  rises or the view zooms, the buffer made again only past it. */
export const bladeRecordsRoom = (records: number, most = BLADE_RECORDS_MOST) =>
  Math.min(alignUp(1.25 * Math.max(records, 1), BLADE_ROOM_STEP), most)

/** A records' buffer for `records` in place of `held`, the old one retired with the image that may
 *  name it (`sizedBuffer`). */
const recordsMade = (device: GPUDevice, held: GPUBuffer | undefined, records: number) =>
  sizedBuffer(
    device,
    held,
    BLADE_RECORD_BYTES * bladeRecordsRoom(records, bladeRecordsLimit(device)),
    GPUBufferUsage.STORAGE,
    RECORDS_LABEL,
    undefined,
    true,
  )

/** `lists`' records fitted to `records` — no more than one binding holds (`bladeRecordsLimit`), or
 *  a need past it would make the buffer again at every image —: grown at once where they fall
 *  short, to the need and a quarter (`bladeRecordsRoom`), not twice what they held — one image near
 *  the eye would else keep the most for good —; shrunk to it once the need stayed under half of them
 *  `BLADE_RECORDS_SHRINK_IMAGES` images in a row; between the two, held: a need moving within that
 *  band makes no buffer. */
function fitRecords(device: GPUDevice, lists: BladeLists, records: number) {
  const need = clamp(records, 1, bladeRecordsLimit(device)),
    bytes = BLADE_RECORD_BYTES * need,
    size = lists.records.size,
    short = size < bytes
  if (!short && 2 * bytes > size) lists.recordsSpare = 0
  else if (short || ++lists.recordsSpare >= BLADE_RECORDS_SHRINK_IMAGES) {
    lists.records = recordsMade(device, lists.records, need)
    lists.recordsSpare = 0
  }
}

/**
 * `values`' ranges fitted to the `room` records the buffer holds: where they ask more — a device
 * whose bindings hold fewer than the ranges at their widest (`bladeRecordsLimit`) —, every base and
 * end scaled by `room / ditherEnd`, rounded down, the fourth range's end at `room`. Each range keeps
 * its share and its order, and no blade is written past the buffer: a range's surplus passes to the
 * others' rooms (`bladeSpill`), the farthest blades left out once all are full. Unchanged where they
 * fit. Allocates nothing.
 */
export function fitBladeRanges(values: BladeSeedValues, room: number) {
  const end = values.ditherEnd
  if (end <= room) return
  const ranges = values.ranges,
    scale = room / end
  for (let r = 1; r < 4; r++) ranges[r] = Math.floor(ranges[r]! * scale)
  values.ditherEnd = room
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
    records: recordsMade(device, undefined, Math.min(values.ditherEnd, bladeRecordsLimit(device))),
    recordsSpare: 0,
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
      (variety = {
        ...{ values: createBladeSeedValues(), lists: undefined, side: undefined },
        ...{ asked: false, sown: false, sideAsked: false },
      }),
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
 * values as written at this image (`bladeSeedValuesOf`): `bladeTileThreads` tiles and `ditherEnd`
 * records. Made at the first ask, found again after at no allocation, grown when the values need
 * more and the records shrunk when they long need far fewer (`fitRecords`; the old buffers retired
 * with the image that may name them); made again on a replaced
 * device, the old ones destroyed at once. The values' ranges then fitted to the records the buffer
 * holds (`fitBladeRanges`): a device whose bindings hold fewer than they ask shares out what they
 * hold, and nothing is written past them. Kept while sown at each image (`sweepBladeLists`).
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
  if (!lists) variety.lists = lists = createLists(device, values)
  else {
    lists.tiles = tilesBuffer(device, lists.tiles, bladeTileThreads(values))
    fitRecords(device, lists, values.ditherEnd)
  }
  fitBladeRanges(values, lists.records.size / BLADE_RECORD_BYTES)
  return lists
}

/**
 * What the variety `key` holds for the view of `gpu` on `device` beside its sown lists, made by
 * `make` at the first ask, found again after at no allocation; made again on a replaced device, the
 * old one retired at once. Kept while asked at each image (`sweepBladeLists`).
 */
export function ensureBladeSideLists<L extends BladeSideLists>(
  device: GPUDevice,
  gpu: { viewKey?: object },
  key: object,
  make: (device: GPUDevice) => L,
): L {
  const variety = varietyOf(gpu, key)
  variety.sideAsked = true
  let side = variety.side as L | undefined
  if (side && side.device !== device) {
    side.retire(true)
    side = undefined
  }
  if (!side) variety.side = side = make(device)
  return side
}

/** What the variety `key` holds for the view of `gpu` beside its sown lists, if it holds any:
 *  found without asking it, so a read keeps nothing alive past the next sweep. */
export const bladeSideListsOf = <L extends BladeSideLists>(
  gpu: { viewKey?: object },
  key: object,
) => held.get(gpu)?.get(key)?.side as L | undefined

let sweeping: ViewVarieties | undefined
function sweepVariety(variety: HeldVariety, key: object) {
  if (!variety.sown && variety.lists) {
    retireLists(variety.lists)
    variety.lists = undefined
  }
  if (!variety.sideAsked && variety.side) {
    variety.side.retire(false)
    variety.side = undefined
  }
  // A key deleted while the map is walked: the walk goes on past it, as `forEach` says.
  if (!variety.asked && !variety.sideAsked) sweeping!.delete(key)
  variety.asked = variety.sown = variety.sideAsked = false
}

/**
 * The view of `gpu`'s varieties after an image sowed them all: the lists of a variety not sown at
 * this image (`ensureBladeLists`) let go — a variety whose values were none, a grass that ended, a
 * terrain gone —, and what it holds beside them not asked since the last sweep
 * (`ensureBladeSideLists`), retired with the image that may name them; a variety not asked at all
 * forgotten. Allocates nothing.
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
