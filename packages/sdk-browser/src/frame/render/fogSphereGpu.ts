import { retire, retireOrDestroy } from '../../gpu/core/frameRetire.ts'
import type { FogRead } from '../../lighting/fog/read.ts'
import type { FogSphereTiling } from '../../lighting/fog/localTiling.ts'
import type { WebgpuGpuState } from '../backend/state/gpu.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/**
 * What a view holds for the lists of the fog spheres (`../../modules/fog/localCullWgsl.ts`): the
 * buffer they are written into, made for the tile grid of the image and only while a view draws a
 * volume, and the fog's resources the programs bind, composed with it.
 */
export interface FogSphereGpu {
  /** The buffer of the lists, none while no volume is drawn. */
  tiles: GPUBuffer | undefined
  /** The fog's resources composed with the lists' buffer: the object last handed out, and what it
   *  was made of, so that the programs keep their groups while neither changed. */
  composed?: { base: FogRead; tiles: GPUBuffer; read: FogRead }
  /** The words last said too large for a binding, so that a size is said once. */
  saidTooLarge: number
  /** What this image's volumes are, set when they are published (`prepareFogSphere`) and taken by the
   *  passes that follow: how many volumes the view draws (`count`, none before an image draws one, the one
   *  count the passes follow), and — while `active`, the lists made — the tiling and whether the depth
   *  pyramid culls. One object, rewritten each image. */
  readonly plan: { active: boolean; count: number; tiling: FogSphereTiling; pyramid: boolean }
}

/** The label of the buffer of the lists (`useFogSphereTiles`). */
const FOG_SPHERE_TILES_LABEL = 'Trillion3D fog local volumes tiles'

/** The state the view holds for the lists, made at the first image that needs it. */
export const fogSphereGpuOf = (gpu: Pick<WebgpuGpuState, 'fogSphere'>): FogSphereGpu =>
  (gpu.fogSphere ??= {
    tiles: undefined,
    saidTooLarge: 0,
    plan: {
      active: false,
      count: 0,
      tiling: { size: 0, across: 0, down: 0, stride: 0, words: 0 },
      pyramid: false,
    },
  })

/** Bytes of the buffer of the lists. */
export const fogSphereBytes = (gpu: Pick<WebgpuGpuState, 'fogSphere'>) =>
  gpu.fogSphere?.tiles?.size ?? 0

/**
 * The buffer of the lists for `words` words: kept while it holds them and is not more than twice what
 * they need (the programs accept a larger buffer than the grid asks, `fogSphereTiled`), so that a
 * resize or a finer tile side within that range does not make the groups that name it again; else
 * made for them. A buffer still read by a pass in flight is released with it (`GPUBuffer.destroy`).
 */
export function useFogSphereTiles(
  device: GPUDevice,
  gpu: Pick<WebgpuGpuState, 'fogSphere'>,
  words: number,
) {
  const held = fogSphereGpuOf(gpu)
  const bytes = words * 4
  const size = held.tiles?.size ?? 0
  if (size < bytes || size > bytes * 2) {
    if (held.tiles) retire(device, held.tiles)
    held.tiles = device.createBuffer({
      label: FOG_SPHERE_TILES_LABEL,
      size: bytes,
      usage: GPUBufferUsage.STORAGE,
    })
  }
  return held.tiles
}

/** The buffer of the lists released: no volume is drawn. */
export function releaseFogSphereTiles(gpu: Pick<WebgpuGpuState, 'fogSphere'>) {
  if (!gpu.fogSphere?.tiles) return
  gpu.fogSphere.tiles.destroy()
  gpu.fogSphere.tiles = undefined
}

/** The view's state for the lists let go, the lists' buffer retired on `device` with the image
 *  that may still name it — the fog's stop (`../../modules/fog/release.ts`), a view let go
 *  (`disposeViewPasses`) —, destroyed at once where no device is given: the next image that draws
 *  a volume makes them again. Whether the view held a state. */
export function disposeFogSphere(gpu: Pick<WebgpuGpuState, 'fogSphere'>, device?: GPUDevice) {
  const held = gpu.fogSphere
  if (!held) return false
  retireOrDestroy(device, held.tiles)
  gpu.fogSphere = undefined
  return true
}

/**
 * What the programs that read the fog are bound to this image: the fog's resources (the cubemap and
 * the volume the image built, else the stand-ins; the sky light's cube in the place of the cubemap
 * while the sky light lights the fog) with the lists of the fog spheres — the
 * buffer made for this image's tiles, else the stand-in's one word, which a program finds too small
 * for the view's tiling and walks every volume. One object while neither changed. None before the
 * stand-ins exist.
 */
export function fogReadOf(rt: Pick<WebgpuPagesRuntime, 'gpu'>): FogRead | undefined {
  const { gpu } = rt
  const base = gpu.fogVolume?.skyRead ?? gpu.fogVolume?.read ?? gpu.deferred?.placeholders.fog
  const tiles = gpu.fogSphere?.tiles
  if (!base || !tiles) return base
  const held = gpu.fogSphere!.composed
  if (held?.base === base && held.tiles === tiles) return held.read
  const read = { ...base, tiles }
  gpu.fogSphere!.composed = { base, tiles, read }
  return read
}
