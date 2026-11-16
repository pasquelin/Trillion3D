// What the irradiance field keeps between two images, its release and its restart, apart from its
// pass (`modules/bounce/irradianceField/cache.ts`): the lights' encode gives it back where the image
// works no probe whatever the bounce does, the bounce's release at its stop and the session's close
// (`releaseBounce`), both by one rule (`releaseIrradianceField`), and the probes' sync restarts it,
// reading no kernel of it.
import { retireOrDestroy } from '../../gpu/core/frameRetire.ts'
import type { ScreenProbeSettings } from '../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import type { LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import type { WebgpuBounceState } from '../../frame/backend/state/bounce.ts'
import type {
  FieldMaps,
  FieldPixels,
  ProbeHold,
  ProbeOffsets,
} from '../../modules/bounce/engine.ts'

/** What the irradiance field keeps of its own cache of probes between two images (the second radiance cache, as the translucency volume
 *  keeps one); its pool is marked from the image's pixels (`MarkProbesUsedByGBuffer`: the image's depth and view, no screen probes). */
export interface IrradianceFieldHold extends ProbeHold {
  /** The irradiance and occlusion atlases of the probes and the pass that makes them (`createFieldMaps`), made with the probes. */
  maps: FieldMaps | undefined
  /** The move of the probes off the surfaces before they are traced (`radianceCacheIrradianceProbeOffsetMode`), none where the mode is none. */
  offsets: ProbeOffsets | undefined
  /** The pixels' gather (`createFieldPixels`), at the size of the image and the reduction it was made for. */
  pixels: FieldPixels | undefined
  pixelsKey: string | undefined
  /** The screen probes' settings object the shape and settings were made from: made again when it moved. */
  followed: ScreenProbeSettings | undefined
  /** The format the cache's final maps, and the irradiance made from them, are stored in. */
  light: LightAtlasFormat | undefined
}

/** The probes given back, and any being made forgotten (the making ends with `hold.making` changed). */
export function dropIrradianceField(hold: IrradianceFieldHold) {
  hold.probes?.dispose()
  hold.maps?.dispose()
  hold.offsets?.dispose()
  hold.pixels?.dispose()
  hold.probes =
    hold.maps =
    hold.offsets =
    hold.pixels =
    hold.pixelsKey =
    hold.key =
    hold.making =
      undefined
}

/** The cache given back, let go whole — the next image that wants one makes it anew — and retired
 *  on `device` (`retireOrDestroy`): an image held may still bind its atlases. */
export function releaseIrradianceField(
  bounce: Pick<WebgpuBounceState, 'irradianceField'>,
  device: GPUDevice | undefined,
) {
  const hold = bounce.irradianceField
  if (!hold) return
  bounce.irradianceField = undefined
  retireOrDestroy(device, { destroy: () => dropIrradianceField(hold) })
}

/** The world's placements moved or arrived: the field's cache holds the light of a scene that was. */
export function restartIrradianceField(bounce: WebgpuBounceState) {
  bounce.irradianceField?.probes?.restart()
}
