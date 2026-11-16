// What the diffuse grid keeps between two images, its release and its restart, apart from its
// pass (`modules/bounce/diffuseGrid/cache.ts`): the lights' encode gives it back where the image
// works no probe whatever the bounce does, the bounce's release at its stop and the session's close
// (`releaseBounce`), both by one rule (`releaseDiffuseGrid`), and the probes' sync restarts it,
// reading no kernel of it.
import { retireDisposable } from '../../gpu/core/frameRetire.ts'
import type { ViewProbeSettings } from '../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import type { LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import type { WebgpuBounceState } from '../../frame/backend/state/bounce.ts'
import type {
  FieldMaps,
  FieldPixels,
  ProbeHold,
  ProbeOffsets,
} from '../../modules/bounce/engine.ts'

/** What the diffuse grid keeps of its own cache of probes between two images (the second probe cache, as the translucent light volume
 *  keeps one); its pool is marked from the image's pixels (`MarkProbesUsedByGBuffer`: the image's depth and view, no view probes). */
export interface DiffuseGridHold extends ProbeHold {
  /** The irradiance and occlusion atlases of the probes and the pass that makes them (`createFieldMaps`), made with the probes. */
  maps: FieldMaps | undefined
  /** The move of the probes off the surfaces before they are traced (`probeCacheIrradianceProbeOffsetMode`), none where the mode is none. */
  offsets: ProbeOffsets | undefined
  /** The pixels' gather (`createFieldPixels`), at the size of the image and the reduction it was made for. */
  pixels: FieldPixels | undefined
  /** The view probes' settings object the shape and settings were made from: made again when it moved. */
  followed: ViewProbeSettings | undefined
  /** The format the cache's final maps, and the irradiance made from them, are stored in. */
  light: LightAtlasFormat | undefined
}

/** What `hold` keeps on the device — its probes, their maps and offsets, the pixels' gather — let
 *  go now, a making under way forgotten (it ends with `hold.making` changed), and retired on
 *  `device` (`retireDisposable`), their bytes given back at once: an image held may still bind
 *  them, and what the hold makes next is never given back with them. Nothing made where it kept
 *  none. */
export function retireDiffuseGrid(hold: DiffuseGridHold, device: GPUDevice | undefined) {
  const { probes, maps, offsets, pixels } = hold
  hold.probes =
    hold.maps =
    hold.offsets =
    hold.pixels =
    hold.key =
    hold.making =
      undefined
  // Each retired whole with the bytes it declares (`retireDisposable`); the offsets hold no GPU
  // resource, their dispose forgets the kernel they make.
  retireDisposable(device, probes)
  retireDisposable(device, maps)
  retireDisposable(device, pixels)
  offsets?.dispose()
}

/** The pixels' gather of `hold` let go now — made again at another size or reduction — and retired
 *  on `device`: an image held may still bind it. */
export function retireFieldPixels(hold: DiffuseGridHold, device: GPUDevice) {
  const { pixels } = hold
  hold.pixels = undefined
  retireDisposable(device, pixels)
}

/** The cache given back, let go whole — the next image that wants one makes it anew — and what it
 *  keeps retired (`retireDiffuseGrid`). */
export function releaseDiffuseGrid(
  bounce: Pick<WebgpuBounceState, 'diffuseGrid'>,
  device: GPUDevice | undefined,
) {
  const hold = bounce.diffuseGrid
  if (!hold) return
  bounce.diffuseGrid = undefined
  retireDiffuseGrid(hold, device)
}

/** The world's placements moved or arrived: the field's cache holds the light of a scene that was. */
export function restartDiffuseGrid(bounce: WebgpuBounceState) {
  bounce.diffuseGrid?.probes?.restart()
}
