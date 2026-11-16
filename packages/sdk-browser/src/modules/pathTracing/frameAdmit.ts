import { clampLowWins } from '../../../../math/src/scalar/reals.ts'
import { nextPow2 } from '../../../../math/src/scalar/integers.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { ledgerAdmitted, ledgerRoom } from '../../gpu/core/deviceLedger.ts'
import { retireDisposable } from '../../gpu/core/frameRetire.ts'
import { createBlocks } from './blocks.ts'
import { admitCloudMap, cloudRefusalHolds, tracedCloudsOf } from './cloudFrame.ts'
import { forgetDenoiseHistory } from './encodeDenoise.ts'
import type { PathTracingState } from './frameState.ts'
import type { PathTracingSettings } from './framePlan.ts'
import {
  PathTracingGpu,
  airBytesOf,
  lightRoom,
  pathTracingBytes,
  tileSideOf,
  tilesOf,
  volumeTablesBytes,
} from './gpuState.ts'
import { skyTableSize } from '../../lighting/skyTable/skyTableWgsl.ts'
import { PT_STEPS } from './viewWgsl.ts'

/** The tiles, the bounce levels and the room each of the resources needs, as one key: a view whose key moved is made again — the hits
 *  with a copy's words beside where they carry them (`copies`). */
export function resourcesOf(
  device: GPUDevice,
  settings: PathTracingSettings,
  size: readonly [number, number],
  lightCount: number,
  skySize: number,
  airHeld: boolean,
  weighted: boolean,
  copies = false,
) {
  const tile = tileSideOf(device, settings.pathTracingDispatchSize)
  const tiles = tilesOf(size, tile)
  const bounces = settings.pathTracingMaxBounces
  const capacity = lightRoom(lightCount)
  const grid = clampLowWins(settings.pathTracingLightGridMaxCount, 1, capacity)
  const resolution = nextPow2(settings.pathTracingLightGridResolution)
  const sky = skySize === 0 ? 2 : skyTableSize(skySize, device.limits.maxTextureDimension2D)
  // The held air's table and its parameters are made as the settings ask, so the table's side is part of the key and of what the ledger is asked for. The clouds' map is made again in place and admitted on its own (`admitCloudMap`; its bytes follow the tables, `PathTracingGpu.inPlaceBytes`), so that the clouds' textures arriving, or a refusal of the map, does not make the view again.
  const airSide = airHeld ? settings.pathTracingAtmosphereOpticalDepthLUTResolution : 0
  const tables = airBytesOf(airSide)
  const key = [
    size,
    tile,
    bounces,
    capacity,
    grid,
    resolution,
    sky,
    airSide,
    weighted,
    copies,
  ].join('|')
  return {
    tile,
    tiles,
    depth: bounces,
    capacity,
    grid,
    resolution,
    sky,
    tables,
    airSide,
    weighted,
    copies,
    key,
  }
}

/** What the tracer's resources are made for (`resourcesOf`). */
export type PathTracingRoom = ReturnType<typeof resourcesOf>

/**
 * The tracer's resources for `room` held by `state`, admitted by the device's budget where the room's key moved — the run then starts
 * over on them, without the history of the denoiser they replace. False where the budget refuses them, which is asked again only once
 * the key or the budget's room moved.
 */
export function admitResources(
  state: PathTracingState,
  device: GPUDevice,
  room: PathTracingRoom,
  size: [number, number],
) {
  if (room.key === state.gpuKey) return true
  if (state.refused?.key === room.key && state.refused.room === ledgerRoom(device)) return false
  const levels = room.depth + 2
  const blockCount = room.tiles.length * levels * PT_STEPS
  const old = state.gpu
  state.gpu = undefined
  state.gpuKey = ''
  const asked = pathTracingBytes(
    size,
    room.tile,
    levels,
    blockCount,
    room.resolution,
    room.capacity,
    room.grid,
    room.sky,
    room.tables,
    room.weighted,
    room.copies,
  )
  // The resources replaced are given back with the image that may still name them (`retireDisposable`), their bytes counted as the
  // new ones' room.
  const heldBytes = old ? state.bytes + old.inPlaceBytes() : 0
  const admitted = ledgerAdmitted(device, {
    held: old && {
      bytes: heldBytes,
      dispose: () => retireDisposable(device, { bytes: heldBytes, dispose: () => old.destroy() }),
    },
    asked,
    what: 'the path tracer',
    make: () =>
      new PathTracingGpu(
        device,
        [size[0], size[1]],
        room.tile,
        levels,
        blockCount,
        room.resolution,
        room.capacity,
        room.grid,
        room.sky,
        room.airSide,
        room.weighted,
        room.copies,
      ),
  })
  if (!admitted.value) {
    state.refused = { key: room.key, room: ledgerRoom(device) }
    return false
  }
  state.refused = undefined
  state.gpu = admitted.value
  state.bytes = asked - room.tables
  state.blocks = createBlocks(blockCount)
  state.gpuKey = room.key
  state.run = undefined
  forgetDenoiseHistory(state.denoise)
  return true
}

/**
 * The clouds the paths march this image, on the resources `state` holds: those of the sky's clouds part, over the traced air (`air`);
 * their code is compiled into the trace and the finish only then. The map is made again in place when its side moved: the budget admits
 * it as it does the tracer's resources, and refuses it softly, the image going on without clouds; it is given back whenever the clouds
 * are no more wanted (a view of the payload only suspends them, `held`).
 */
export function admitClouds(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  state: PathTracingState,
  settings: PathTracingSettings,
  held: boolean,
  air: boolean,
) {
  const gpu = state.gpu!
  const cloudSide = settings.pathTracingCloudAccelerationMapResolution
  const wanted = tracedCloudsOf(rt, device, settings, held, state.tracedClouds)
  const refused = wanted && cloudRefusalHolds(state.cloudsRefused, cloudSide, ledgerRoom(device))
  const mapped = !!wanted && !refused && admitCloudMap(device, gpu, cloudSide)
  if (mapped) state.cloudsRefused = undefined
  else {
    gpu.releaseCloudMap()
    if (wanted && !refused)
      state.cloudsRefused = {
        side: cloudSide,
        room: ledgerRoom(device),
        missing: volumeTablesBytes(0, cloudSide),
      }
  }
  return mapped && air ? wanted : undefined
}
