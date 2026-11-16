import { standInTexture } from '../../../gpu/core/standIns.ts'
import { VECTOR_FORMAT } from '../../../post/taa/velocityWgsl.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { CACHE_PDF_WORDS, radianceCacheFormats } from '../cache/cacheLayout.ts'

/** The stand-ins of the radiance cache's maps (`createStandIns`). */
export interface NoCache {
  final: GPUTextureView
  raw: GPUTextureView
  sky: GPUTextureView
  /** The lobes the screen probes add to: a few words nothing reads. */
  pdf: GPUBuffer
  /** The format the final map is stored in. */
  light: LightAtlasFormat
}

/** A stand-in made for the device that asks it, `make` making it — its view and what to destroy —,
 *  made again for another device or another `key`: `take` lets it go and answers what it made. */
function heldStandIn<V, K>(
  make: (device: GPUDevice, key: K) => { view: V; made: { destroy(): void }[] },
) {
  let held: { device: GPUDevice; key: K; view: V; made: { destroy(): void }[] } | undefined
  const take = () => {
    const made = held?.made ?? []
    held = undefined
    return made
  }
  return {
    of(device: GPUDevice, key: K) {
      if (!held || held.device !== device || held.key !== key) {
        for (const resource of take()) resource.destroy()
        held = { device, key, ...make(device, key) }
      }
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

/** The radiance cache's maps of texels of zero and its lobes, the final map stored as `light`. */
function noCacheOf(device: GPUDevice, light: LightAtlasFormat) {
  const texture = (name: string, format: GPUTextureFormat) =>
    standInTexture(device, `Trillion3D empty radiance cache ${name}`, format)
  const formats = radianceCacheFormats(light)
  const pdf = device.createBuffer({
    label: 'Trillion3D empty radiance cache lobes',
    size: CACHE_PDF_WORDS * 4,
    usage: GPUBufferUsage.STORAGE,
  })
  const [final, raw, sky] = [
    texture('final', formats.final),
    texture('raw', formats.raw),
    texture('sky', formats.sky),
  ]
  const views: NoCache = {
    final: final.createView(),
    raw: raw.createView(),
    sky: sky.createView(),
    pdf,
    light,
  }
  return { view: views, made: [final, raw, sky, pdf] }
}

/** What the screen probes' kernels bind where what they read does not exist: the surfaces' vectors of an image that drew none — a texel
 *  of zero —, the poses of an image with no cut (a texel of zero: no placement moves) and the radiance cache where there is none — texels of zero. Made for the
 *  device when first asked, given back by `dispose`, or let go by `detach`. */
export function createStandIns() {
  const vectors = heldStandIn(texelOf('Trillion3D empty surface vectors', VECTOR_FORMAT))
  const poses = heldStandIn(
    texelOf('Trillion3D empty poses', 'rgba32uint', { dimension: '2d-array' }),
  )
  const cache = heldStandIn(noCacheOf)
  /** The stand-ins made let go, each made anew at its next ask: answers what destroys those let
   *  go, for a caller whose image may still name them to retire (`ScreenProbeStore.release`); none
   *  where none was made. */
  const detach = () => {
    const made = [vectors.take(), poses.take(), cache.take()].flat()
    return made.length ? () => made.forEach((resource) => resource.destroy()) : undefined
  }
  return {
    vectors: (device: GPUDevice) => vectors.of(device, undefined),
    poses: (device: GPUDevice) => poses.of(device, undefined),
    cache: (device: GPUDevice, light: LightAtlasFormat) => cache.of(device, light),
    detach,
    dispose: () => detach()?.(),
  }
}
