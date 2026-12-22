// What the shadow mask denoise keeps for the shadow set whose masks it filters (`EnginePagedShadow.denoise`,
// `DenoiseHolder`; its passes in `modules/shadows/pagedShadow/denoise/denoisePass.ts`): its uniform ring, the
// scratch textures of each kind, the tile list's buffers and the groups over them; the sizes its
// passes make them at, the bytes they hold (`denoiseHeldBytes`, the set's count) and those a frame
// asks of the budget beyond them (`denoiseGrowth`, `pagedShadowAskedBytes`); and their release — where the
// denoise is off (`releaseDenoise`) and at the set's retirement (`releasePagedShadowDenoise` in
// `destroyEnginePagedShadow`: the session's close, the shadows module's stop, a set made again or dropped),
// whatever the denoise draws. No pass.
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import type { createCachedGroup } from '../../../../gpu/bind/cachedGroup.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { madeBytesOf, textureBytesOf } from '../../../../gpu/core/textureBytes.ts'
import { storageTextureDescriptor } from '../../../../gpu/core/storageTexture.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'
import { PAGED_SHADOW_DENOISE_PASS } from '../../../../diagnostic/time/stage/passLabels.ts'

/** The side of a group of the filter's kernels, and of a tile of the penumbra tile list in pixels (the filter's groups are one tile each). */
export const DENOISE_GROUP = 8

/** The masks the filter runs on: the suns' array, a per-light layer, and the one-pass projection's packed
 *  mask by the format its words make; and the suns' array again for the penumbra their disk spreads where they trace no
 *  ray (`penumbra`, `penumbraWgsl.ts`), which no denoise is. */
export type DenoiseKind = 'sun' | 'light' | 'r32uint' | 'rg32uint' | 'rgba32uint' | 'penumbra'

/** The format of the storage texture each kind is written in. */
export const DENOISE_FORMAT: Record<DenoiseKind, GPUTextureFormat> = {
  sun: 'r32float',
  light: 'rgba8unorm',
  r32uint: 'r32uint',
  rg32uint: 'rg32uint',
  rgba32uint: 'rgba32uint',
  penumbra: 'r32float',
}

/** The format of the cells the penumbra's reduction writes (`modules/shadows/pagedShadow/denoise/penumbraCellsWgsl.ts`), the second
 *  image of its two. */
export const PENUMBRA_CELLS_FORMAT: GPUTextureFormat = 'rgba32uint'

/** The suns whose penumbra the uniform carries (`DenoiseParams.suns`): a sun past them keeps the filtered read's edge. */
export const PENUMBRA_SUNS = 4

/** Whether a kind's mask is the suns' array, a layer a sun. */
export const sunsArray = (kind: DenoiseKind) => kind === 'sun' || kind === 'penumbra'

/** The words of the filter's uniform (`DenoiseParams`): twelve vectors of four. */
export const DENOISE_PARAM_WORDS = 48

/** @internal The stats of a tile are two words: the bits of what is above 0 and of what is below
 *  1. Read by name by `denoise.test.ts`. */
export const TILE_STAT_WORDS = 2

/** The passes a frame may encode: a slot of the uniform ring each; past them a mask is left as it is. */
export const RING_SLOTS = 1024

/** The two textures a kind's passes alternate between, with the mask. */
export interface Scratch {
  textures: [GPUTexture, GPUTexture]
  views: [GPUTextureView, GPUTextureView]
  width: number
  height: number
  layers: number
}

/** The tile list's buffers, for `capacity` tiles: the stats (two words a tile), the flags, the list (its count, then the tiles), the tiles of the penumbra's cells, the indirect arguments and the counter (always 0 between uses). */
export interface TileBuffers {
  capacity: number
  stats: GPUBuffer
  flags: GPUBuffer
  list: GPUBuffer
  /** The tiles of the penumbra's cells, for `sourced` tiles: none, a stand-in, until a penumbra asks them. */
  sources: GPUBuffer
  sourced: number
  args: GPUBuffer
  counter: GPUBuffer
}

/** What the denoise keeps for the shadow set it filters the masks of (`DenoiseHolder`): the uniform ring and the next slot, the
 *  scratch of each kind, the tile buffers. */
export interface DenoiseState {
  ring: GPUBuffer
  stride: number
  slot: number
  /** The number of the penumbra filter encoded last: the tiles it lists for its cells are stamped with it. */
  stamp: number
  scratch: Map<DenoiseKind, Scratch>
  tiles?: TileBuffers
  groups: WeakMap<GPUTextureView, DenoiseGroups>
}

/** The groups of one mask's passes, each made again only where what it names moved
 *  (`createCachedGroup`): the tile statistics', the marks', and the filter passes', which take turns
 *  between the mask and the two scratch images — never one a frame. */
export type DenoiseGroups = Record<
  'tiles' | 'mark' | 'cells' | 'filter',
  ReturnType<typeof createCachedGroup>
>

/** What holds the denoise's state: the shadow set (`EnginePagedShadow.denoise`), which gives it back with
 *  itself (`releasePagedShadowDenoise` in `destroyEnginePagedShadow`), as every pass's state of the set goes. */
export interface DenoiseHolder {
  denoise?: DenoiseState
}

/** The uniform ring's stride on a device of `limits`: a pass's words, at the alignment of a dynamic offset. */
export const ringStride = (limits: GPUSupportedLimits) => {
  const align = limits.minUniformBufferOffsetAlignment
  return ceilDiv(DENOISE_PARAM_WORDS * 4, align) * align
}

/** The tile buffers a larger list makes again: the arguments and the counter are kept, the counter
 *  0 between uses. */
const listsOf = (held: TileBuffers) => [held.stats, held.flags, held.list, held.sources]

export const retireTiles = (device: GPUDevice, held: TileBuffers) => {
  for (const buffer of listsOf(held)) retire(device, buffer)
}

/** The bytes of each list a capacity of `capacity` tiles takes (`tilesOf`): two words of stats a
 *  tile, a flag a tile, the list's count then its tiles; the last for a penumbra alone. */
export const TILE_LIST_BYTES = {
  stats: (capacity: number) => capacity * TILE_STAT_WORDS * 4,
  flags: (capacity: number) => capacity * 4,
  list: (capacity: number) => (capacity + 1) * 4,
  // The tiles of the penumbra's cells: the counter, the count, the list and a stamp a tile.
  sources: (capacity: number) => (2 * capacity + 2) * 4,
}
/** The bytes of the lists every filter reads for `capacity` tiles. */
const tileListBytes = (capacity: number) =>
  TILE_LIST_BYTES.stats(capacity) + TILE_LIST_BYTES.flags(capacity) + TILE_LIST_BYTES.list(capacity)
/** The tiles the list of the penumbra's cells is made for beside lists of `capacity` tiles: all of them once a `penumbra` was drawn. */
export const sourcesCapacity = (
  held: TileBuffers | undefined,
  capacity: number,
  penumbra: boolean,
) => (penumbra || held?.sourced ? capacity : 0)
/** The capacity lists for `tiles` tiles are made at, past one of `held` tiles: never under 1024. */
export const tileCapacity = (tiles: number, held: number) => Math.max(tiles, held, 1024)
/** The bytes of the indirect arguments and of the counter (`tilesOf`), kept while the lists are made again. */
export const TILE_ARGS_BYTES = 32,
  TILE_COUNTER_BYTES = 4
/** The 8 × 8 tiles of a span of `pixels`. */
export const tilesAcross = (pixels: number) => ceilDiv(pixels, DENOISE_GROUP)

/** The descriptor of one of the two images (`name`) a `kind`'s passes alternate between over a mask
 *  of `width` × `height`, `layers` of a suns' array. */
export const scratchDescriptor = (
  kind: DenoiseKind,
  width: number,
  height: number,
  layers: number,
  name: 'a' | 'b',
) =>
  kind === 'penumbra' && name === 'b'
    ? storageTextureDescriptor(
        `${PAGED_SHADOW_DENOISE_PASS}.scratch.${kind}.cells`,
        // Of a tile's 8 × 8 pixels, 4 × 4 cells, and under them 2 × 2 and one (`pnCellOrigin`), a layer a surface of each sun whose penumbra is drawn.
        [4 * tilesAcross(width), 6 * tilesAcross(height), 2 * Math.min(layers, PENUMBRA_SUNS)],
        PENUMBRA_CELLS_FORMAT,
      )
    : storageTextureDescriptor(
        `${PAGED_SHADOW_DENOISE_PASS}.scratch.${kind}.${name}`,
        [width, height, sunsArray(kind) ? layers : 1],
        DENOISE_FORMAT[kind],
      )
/** The bytes of a kind's two images over a mask of `width` × `height`, `layers` of a suns' array. */
const scratchBytes = (kind: DenoiseKind, width: number, height: number, layers: number) =>
  textureBytesOf(scratchDescriptor(kind, width, height, layers, 'a'))! +
  textureBytesOf(scratchDescriptor(kind, width, height, layers, 'b'))!

/** Every kind a denoise keeps images of: what its walks take, no map's iterator made. */
const KINDS = Object.keys(DENOISE_FORMAT) as DenoiseKind[]

/** The members of a denoise state, listed in place at each walk (`membersOf`). */
const members = frameRecord<(GPUBuffer | GPUTexture)[]>([])

/** What the denoise `state` holds, listed in `members`: its ring, its tile buffers — the lists while
 *  it holds any (`releaseDenoise` lets them go) — and every kind's two images. The one list its
 *  bytes are counted from (`denoiseHeldBytes`) and its set's retirement destroys
 *  (`releasePagedShadowDenoise`). */
function membersOf(state: DenoiseState) {
  members.length = 0
  members.push(state.ring)
  const { tiles } = state
  if (tiles) {
    // The lists (`listsOf`), named one by one: no list made a walk.
    if (tiles.capacity) members.push(tiles.stats, tiles.flags, tiles.list, tiles.sources)
    members.push(tiles.args, tiles.counter)
  }
  for (const kind of KINDS) {
    const scratch = state.scratch.get(kind)
    if (scratch) members.push(scratch.textures[0], scratch.textures[1])
  }
  return members
}

/** Bytes the denoise `held` keeps holds, each as the device ledger counted it (`membersOf`). */
export const denoiseHeldBytes = (held: DenoiseHolder) =>
  held.denoise ? madeBytesOf(membersOf(held.denoise)) : 0

/** The masks a frame's denoise filters, as the budget funds them before the frame (`pagedShadowAskedBytes`): the suns' (`sun`, or
 *  `penumbra` where their disk spreads one) over `sunLayers` layers, and the local lights' (their packed format, or `light`
 *  on the per-light path); none for a kind the frame leaves as written. */
export interface DenoiseKinds {
  suns: 'sun' | 'penumbra' | undefined
  sunLayers: number
  locals: Exclude<DenoiseKind, 'sun' | 'penumbra'> | undefined
}

/** Bytes the tile buffers `held` ask beyond what they hold for lists of `tiles` tiles (`tilesOf`): the arguments and the
 *  counter where none are held, the lists made — none held, or let go (`releaseDenoise`) — or grown. */
function tileGrowth(held: TileBuffers | undefined, tiles: number, penumbra: boolean) {
  const capacity = held?.capacity ?? 0
  const kept = held ? 0 : TILE_ARGS_BYTES + TILE_COUNTER_BYTES
  const next = capacity >= tiles ? capacity : tileCapacity(tiles, capacity)
  const lists =
    next === capacity ? 0 : tileListBytes(next) - (capacity ? tileListBytes(capacity) : 0)
  const sourced = sourcesCapacity(held, next, penumbra)
  const from = capacity ? held!.sourced : -1
  const sources =
    sourced === from
      ? 0
      : TILE_LIST_BYTES.sources(sourced) - (capacity ? TILE_LIST_BYTES.sources(from) : 0)
  return kept + lists + sources
}

/** Whether the images `held` serve a mask of `width` × `height`, `layers` of a suns' array: else they are made again
 *  (`scratchOf`). */
export const scratchFits = (held: Scratch, width: number, height: number, layers: number) =>
  held.width === width && held.height === height && held.layers === layers

/** Bytes the two images of `kind` ask beyond those `state` holds to filter a mask of `width` × `height`, `layers` of a
 *  suns' array (`scratchOf`): all of them where it holds none, the difference where it holds them at another size or
 *  over other layers (the suns going from one to three). */
function scratchGrowth(
  state: DenoiseState | undefined,
  kind: DenoiseKind,
  width: number,
  height: number,
  layers: number,
) {
  const held = state?.scratch.get(kind)
  if (!held) return scratchBytes(kind, width, height, layers)
  if (scratchFits(held, width, height, layers)) return 0
  return (
    scratchBytes(kind, width, height, layers) -
    scratchBytes(kind, held.width, held.height, held.layers)
  )
}

/**
 * Bytes the denoise `held` keeps asks beyond what it holds to filter the masks `kinds` names, of `width` × `height` — the
 * size every view's masks share (`sharedMaskSize`), so every view's rect lies within it —, each as its filters make it: its
 * uniform ring where it holds none yet (`stateOf`), its tile buffers (`tileGrowth`) for the tiles of that span, the most a
 * view's rect lists (`dispatchPasses`), and each kind's two images (`scratchGrowth`) — its first filter's included, made at
 * the first lit image, after a set is made again, or when the denoise is switched on. None where no kind is filtered.
 */
export function denoiseGrowth(
  held: DenoiseHolder | undefined,
  limits: GPUSupportedLimits,
  kinds: DenoiseKinds,
  width: number,
  height: number,
) {
  if (!kinds.suns && !kinds.locals) return 0
  const state = held?.denoise
  const tiles = tilesAcross(width) * tilesAcross(height)
  let bytes =
    (state ? 0 : RING_SLOTS * ringStride(limits)) +
    tileGrowth(state?.tiles, tiles, kinds.suns === 'penumbra')
  if (kinds.suns) bytes += scratchGrowth(state, kinds.suns, width, height, kinds.sunLayers)
  if (kinds.locals) bytes += scratchGrowth(state, kinds.locals, width, height, 1)
  return bytes
}

/** Lets the scratch textures and the tile buffers of the denoise `held` keeps go, where the denoise is off: it holds nothing then
 *  but its ring, the tiles' arguments and counter. */
export function releaseDenoise(device: GPUDevice, held: DenoiseHolder) {
  const state = held.denoise
  if (!state) return
  if (state.tiles?.capacity) {
    retireTiles(device, state.tiles)
    // The counter is 0 and stays: a new set of buffers keeps it.
    state.tiles = { ...state.tiles, capacity: 0, sourced: 0 }
  }
  if (!state.scratch.size) return
  for (const scratch of state.scratch.values())
    for (const texture of scratch.textures) retire(device, texture)
  state.scratch.clear()
}

/** Destroys every member the denoise `held` keeps (`membersOf`) — its ring, its tile buffers with their arguments and counter,
 *  its scratch images; those a release let go are retired already —, as the shadow set's retirement destroys its members once no
 *  frame can name them (`destroyEnginePagedShadow`), which alone calls it. The set's next filter makes them anew. */
export function releasePagedShadowDenoise(held: DenoiseHolder) {
  const state = held.denoise
  if (!state) return
  held.denoise = undefined
  for (const member of membersOf(state)) member.destroy()
}
