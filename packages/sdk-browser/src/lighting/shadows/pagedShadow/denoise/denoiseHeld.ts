// What the shadow mask denoise holds on a device (`denoisePass.ts`): its uniform ring, the scratch
// textures of each kind, the tile list's buffers and the groups over them, and their release — what
// the plan calls where the denoise is off and the session's close (`frame/io/metrics.ts`) and the
// shadows module's stop call, whatever the denoise draws. No pass.
import type { createCachedGroup } from '../../../../gpu/bind/cachedGroup.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import type { DenoiseKind } from '../../../../modules/shadows/engine.ts'

/** The two textures a kind's passes alternate between, with the mask. */
export interface Scratch {
  textures: [GPUTexture, GPUTexture]
  views: [GPUTextureView, GPUTextureView]
  width: number
  height: number
  layers: number
}

/** The tile list's buffers, for `capacity` tiles: the stats (two words a tile), the flags, the list (its count, then the tiles), the indirect arguments and the counter (always 0 between uses). */
export interface TileBuffers {
  capacity: number
  stats: GPUBuffer
  flags: GPUBuffer
  list: GPUBuffer
  args: GPUBuffer
  counter: GPUBuffer
}

/** What a device keeps: the uniform ring and the next slot, the scratch of each kind, the tile buffers. */
export interface DenoiseState {
  ring: GPUBuffer
  stride: number
  slot: number
  scratch: Map<DenoiseKind, Scratch>
  tiles?: TileBuffers
  groups: WeakMap<GPUTextureView, DenoiseGroups>
}

/** The groups of one mask's passes, each made again only where what it names moved
 *  (`createCachedGroup`): the tile statistics', the marks', and the filter passes', which take turns
 *  between the mask and the two scratch images — never one a frame. */
export type DenoiseGroups = Record<
  'tiles' | 'mark' | 'filter',
  ReturnType<typeof createCachedGroup>
>

export const states = new WeakMap<GPUDevice, DenoiseState>()

export const retireTiles = (device: GPUDevice, held: TileBuffers) => {
  // The arguments and the counter are kept: the counter is 0 between uses.
  for (const buffer of [held.stats, held.flags, held.list]) retire(device, buffer)
}

/** Lets the scratch textures and the tile buffers go, where the denoise is off: it holds nothing then. */
export function releaseDenoise(device: GPUDevice) {
  const state = states.get(device)
  if (!state) return
  if (state.tiles?.capacity) {
    retireTiles(device, state.tiles)
    // The counter is 0 and stays: a new set of buffers keeps it.
    state.tiles = { ...state.tiles, capacity: 0 }
  }
  if (!state.scratch.size) return
  for (const held of state.scratch.values())
    for (const texture of held.textures) retire(device, texture)
  state.scratch.clear()
}

/** Gives back everything the denoise holds on `device`, the session's handle — what `releaseDenoise`
 *  lets go, and what it keeps: the uniform ring, the tile list's arguments and counter —, retired, as
 *  an image being encoded may still name them, and forgets the device: the session's close
 *  (`disposeLighting`), after which no frame of it runs, and the shadows module's stop
 *  (`releaseShadows`), after which the next frame that denoises makes them anew. */
export function disposeDenoise(device: GPUDevice) {
  const state = states.get(device)
  if (!state) return
  releaseDenoise(device)
  states.delete(device)
  retire(device, state.ring)
  if (state.tiles)
    for (const buffer of [state.tiles.args, state.tiles.counter]) retire(device, buffer)
}
