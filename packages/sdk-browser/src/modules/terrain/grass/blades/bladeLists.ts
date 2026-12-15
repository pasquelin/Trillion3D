import { viewState } from '../../../../frame/backend/state/viewState.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { sizedBuffer } from '../../../../gpu/core/sizedBuffer.ts'
import { uniformBlock, type UniformBlock } from '../../../../gpu/core/uniformBlock.ts'
import { BLADE_RECORDS } from './seed.ts'
import { BLADE_ARGS_WORDS, BLADE_COUNTERS, BLADE_RECORD_BYTES, BLADE_SEED } from './seedWgsl.ts'

/**
 * WHAT ONE VARIETY OF BLADES IS SOWN INTO, for one view (`seedPass.ts` fills it, the raster reads
 * it): its uniform (`BLADE_SEED`, its words filled at each image, sent where they moved), the listed tiles of
 * the first pass, the counters (tiles listed, blades placed in each range), the drawn blades
 * (`BladeRecord`, three ranges from the bases `BLADE_RANGE_ROOM` lays), and the arguments — the
 * second pass's dispatch, then the three draws' (`BLADE_ARGS_WORDS`). Nothing a blade's is
 * kept from an image to the next: the lists are written anew at each.
 */
export interface BladeLists {
  readonly device: GPUDevice
  /** The uniform and the words it is written from (`writeBladeSeed`), sent where they changed. */
  readonly uniform: UniformBlock
  /** The listed tiles, grown when a view needs more (`sizedBuffer`). */
  tiles: GPUBuffer
  readonly counters: GPUBuffer
  readonly records: GPUBuffer
  readonly args: GPUBuffer
}

/** Bytes the lists hold beside their tiles. */
export const BLADE_LISTS_BYTES =
  4 * BLADE_SEED.words +
  4 * BLADE_COUNTERS +
  BLADE_RECORDS * BLADE_RECORD_BYTES +
  4 * BLADE_ARGS_WORDS

const bytesOf = (lists: BladeLists) => BLADE_LISTS_BYTES + lists.tiles.size

const sumBytes = (all: Map<object, BladeLists>) => {
  let sum = 0
  for (const lists of all.values()) sum += bytesOf(lists)
  return sum
}

/** A view's lists, by the variety they sow (any key the caller holds it by): let go with the view
 *  (`releaseBladeListsView`). */
const held = viewState<Map<object, BladeLists>>((all) => {
  for (const lists of all.values()) retireLists(lists)
  all.clear()
}, sumBytes)

function retireLists(lists: BladeLists) {
  for (const buffer of [
    lists.uniform.buffer,
    lists.tiles,
    lists.counters,
    lists.records,
    lists.args,
  ])
    retire(lists.device, buffer)
}

const LABEL = 'Trillion3D grass blades '

/** The tiles' buffer, `held` itself where it has room for `tiles` of them. */
const tilesBuffer = (device: GPUDevice, held: GPUBuffer | undefined, tiles: number) =>
  sizedBuffer(device, held, 4 * Math.max(tiles, 1), GPUBufferUsage.STORAGE, `${LABEL}tiles`)

function createLists(device: GPUDevice, tiles: number): BladeLists {
  const buffer = (label: string, size: number, usage: GPUBufferUsageFlags) =>
    device.createBuffer({ label: `${LABEL}${label}`, size, usage })
  return {
    device,
    uniform: uniformBlock(device, `${LABEL}seed`, 4 * BLADE_SEED.words),
    tiles: tilesBuffer(device, undefined, tiles),
    counters: buffer(
      'counters',
      4 * BLADE_COUNTERS,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    ),
    records: buffer('records', BLADE_RECORDS * BLADE_RECORD_BYTES, GPUBufferUsage.STORAGE),
    args: buffer(
      'arguments',
      4 * BLADE_ARGS_WORDS,
      GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_SRC,
    ),
  }
}

/**
 * The lists of the variety `key` for the view of `gpu` on `device`, with room for `tiles` listed
 * tiles (`bladeTileThreads`): made at the first ask, found again after at no allocation, their
 * tiles grown when a view needs more (`sizedBuffer`: twice at least, the old ones retired with the
 * image that may name them); one made on another device let go and made again.
 */
export function ensureBladeLists(
  device: GPUDevice,
  gpu: { viewKey?: object },
  key: object,
  tiles: number,
) {
  let all = held.get(gpu)
  if (!all) held.set(gpu, (all = new Map()))
  let lists = all.get(key)
  if (lists && lists.device !== device) {
    retireLists(lists)
    lists = undefined
  }
  if (!lists) all.set(key, (lists = createLists(device, tiles)))
  else lists.tiles = tilesBuffer(device, lists.tiles, tiles)
  return lists
}

/** The lists of the variety `key` for the view of `gpu` let go — a grass that ended, a variety let
 *  go —, retired with the image that may name them: whether it held them. */
export function releaseBladeLists(gpu: { viewKey?: object }, key: object) {
  const all = held.get(gpu),
    lists = all?.get(key)
  if (!lists) return false
  all!.delete(key)
  retireLists(lists)
  return true
}

/** Every list of the view of `gpu` let go: whether it held any. */
export const releaseBladeListsView = (gpu: { viewKey?: object }) => held.release(gpu)

/** The bytes the view of `gpu`'s lists hold. */
export function bladeListsBytes(gpu: { viewKey?: object }) {
  const all = held.get(gpu)
  return all ? sumBytes(all) : 0
}
