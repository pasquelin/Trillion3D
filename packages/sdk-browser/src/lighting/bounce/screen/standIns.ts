import { standInBuffer, standInTexture } from '../../../gpu/core/standIns.ts'
import { oncePerSharedDeviceKey } from '../../../gpu/core/deviceTenure.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import type { HeldAllocation } from '../../../gpu/core/deviceLedger.ts'
import { madeBytesOf } from '../../../gpu/core/textureBytes.ts'
import { VECTOR_FORMAT } from '../../../post/taa/velocityWgsl.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { BOUNCE_ATLAS_FORMAT } from '../atlas.ts'
import { CACHE_PDF_WORDS, radianceCacheFormats } from '../cache/cacheLayout.ts'
import { BOUNCE_GRID_BYTES } from '../uniform.ts'
import { SCREEN_PROBE_PARAMS_BYTES } from './screenProbeLayout.ts'

/**
 * The engine's one stand-in of no radiance cache, what a program binds in its place where it is not
 * made — the screen probes' kernels, the translucency volume's trace, the reflections' forward
 * programs —, whose levels cover no point (the grid's zeroes): the screen probes' parameters, the
 * levels' uniform, the cell table and the three maps in the formats the cache keeps them in
 * (`light`). Sampled or read only: made once in the device's tenure for a format
 * (`oncePerSharedDeviceKey`), given back at its end with the engine's other stand-ins.
 */
export const noRadianceCache = oncePerSharedDeviceKey(
  (device: GPUDevice, light: LightAtlasFormat) => {
    const F = radianceCacheFormats(light)
    const uniform = GPUBufferUsage.UNIFORM
    const map = (name: string, format: GPUTextureFormat) =>
      standInTexture(device, `Trillion3D cache none ${name}`, format).createView()
    return {
      params: standInBuffer(
        device,
        'Trillion3D cache none parameters',
        SCREEN_PROBE_PARAMS_BYTES,
        uniform,
      ),
      grid: standInBuffer(device, 'Trillion3D cache none levels', BOUNCE_GRID_BYTES, uniform),
      table: standInTexture(device, 'Trillion3D cache none table', BOUNCE_ATLAS_FORMAT, {
        dimension: '2d',
      }).createView({ dimension: '2d-array' }),
      final: map('final', F.final),
      raw: map('raw', F.raw),
      sky: map('sky', F.sky),
      /** The format the final map is stored in. */
      light,
    }
  },
)

/** What the screen probes' kernels bind for the radiance cache where there is none
 *  (`createStandIns`): the engine's stand-in of no cache (`noRadianceCache`) and the lobes they add
 *  to, a few words nothing reads, their own — a kernel writes them. */
export type NoCache = ReturnType<typeof noRadianceCache> & { pdf: GPUBuffer }

/** A stand-in made for the device that asks it, `make` making it — its view and what to destroy —,
 *  made again for another device or another `key`, the one before retired on its device (an image
 *  still encoded may bind it): `take` lets it go and answers what it made. */
function heldStandIn<V, K>(
  make: (device: GPUDevice, key: K) => { view: V; made: (GPUTexture | GPUBuffer)[] },
) {
  let held: { device: GPUDevice; key: K; view: V; made: (GPUTexture | GPUBuffer)[] } | undefined
  const take = () => {
    const made = held?.made ?? []
    held = undefined
    return made
  }
  return {
    of(device: GPUDevice, key: K) {
      if (held && (held.device !== device || held.key !== key)) {
        const was = held.device
        for (const resource of take()) retire(was, resource)
      }
      held ??= { device, key, ...make(device, key) }
      return held.view
    },
    take,
  }
}

/** A texture of one texel of zero, `label`, in `format`, its view as `view` asks. */
const texelOf =
  (label: string, format: GPUTextureFormat, view?: GPUTextureViewDescriptor) =>
  (device: GPUDevice) => {
    const texture = standInTexture(device, label, format)
    return { view: texture.createView(view), made: [texture] }
  }

/** The stand-in of no radiance cache, the final map stored as `light`, with lobes of the store's own. */
function noCacheOf(device: GPUDevice, light: LightAtlasFormat) {
  const pdf = device.createBuffer({
    label: 'Trillion3D empty radiance cache lobes',
    size: CACHE_PDF_WORDS * 4,
    usage: GPUBufferUsage.STORAGE,
  })
  const view: NoCache = { ...noRadianceCache(device, light), pdf }
  return { view, made: [pdf] }
}

/** What the screen probes' kernels bind where what they read does not exist: the surfaces' vectors of an image that drew none — a texel
 *  of zero —, the poses of an image with no cut (a texel of zero: no placement moves) and the radiance cache where there is none — the
 *  engine's stand-in (`noRadianceCache`) and lobes of their own. Made for the device when first asked, given back by `dispose`, or let go
 *  by `detach`. */
export function createStandIns() {
  const vectors = heldStandIn(texelOf('Trillion3D empty surface vectors', VECTOR_FORMAT))
  const poses = heldStandIn(
    texelOf('Trillion3D empty poses', 'rgba32uint', { dimension: '2d-array' }),
  )
  const cache = heldStandIn(noCacheOf)
  /** The stand-ins made let go, each made anew at its next ask: answers them as a part — their bytes
   *  and what destroys them —, for a caller whose image may still name them to retire whole
   *  (`ScreenProbeStore.release`, `retireDisposable`); none where none was made. */
  const detach = (): HeldAllocation | undefined => {
    const made = [vectors.take(), poses.take(), cache.take()].flat()
    if (!made.length) return undefined
    return {
      bytes: madeBytesOf(made),
      dispose: () => made.forEach((resource) => resource.destroy()),
    }
  }
  return {
    vectors: (device: GPUDevice) => vectors.of(device, undefined),
    poses: (device: GPUDevice) => poses.of(device, undefined),
    cache: (device: GPUDevice, light: LightAtlasFormat) => cache.of(device, light),
    detach,
    dispose: () => detach()?.dispose(),
  }
}
