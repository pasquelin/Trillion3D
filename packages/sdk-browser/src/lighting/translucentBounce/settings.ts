import { lightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import { viewProbeSettingsOf } from '../bounce/screen/settingsOf.ts'
import { WORLD_FIELD_RULES } from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import {
  readSetting,
  resolveSettingsStamped,
} from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  TRANSLUCENT_BOUNCE_RULES,
  type TranslucentBounceValues,
} from '../../../../sdk-core/src/contracts/translucentBounceOptions.ts'
import {
  LIGHT_DATA_PACKING_RULES,
  lightDataPackingOf,
} from '../../../../sdk-core/src/contracts/lightDataPackingOptions.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { sceneBuildsFogVolume } from '../../frame/render/fogSettings.ts'
import { litImageShown } from '../../frame/prepare/lit.ts'
import { bounceLitImage } from '../bounce/screen/cast.ts'
import { drawsVolumes } from '../../modules/volumes/engine.ts'
import { drawnBlendItems } from '../../blend/drawnItems.ts'

/** The volume's settings as this image reads them: one object, rewritten. */
const resolved = {} as TranslucentBounceValues
export const translucentBounceSettings = (rt: WebgpuPagesRuntime) =>
  resolveSettingsStamped(TRANSLUCENT_BOUNCE_RULES, rt.context, resolved)

/** Whether the scene holds anything that reads the volume, in view or not, so that one that comes into view finds it settled (`volumeRests` says when a water out of view needs none): a blended
 *  surface the transparent pass draws — not one a class move retired (`drawnBlendItems`) —, the fog's cells or a density volume
 *  its module draws (`drawsVolumes`). */
const hasReaders = (rt: WebgpuPagesRuntime) =>
  drawnBlendItems(rt.blendState) > 0 || readBesideBlends(rt)

/** Whether something other than a blended surface reads the volume: the fog's cells or a density volume. */
export const readBesideBlends = (rt: WebgpuPagesRuntime) =>
  sceneBuildsFogVolume(rt) || drawsVolumes(rt.context)

/** Whether the volume is made this image: the setting is on, the lit image is shown, the view probes cast (their parameters are the
 *  march's, and, where the cache is shared, they own the probe cache the cells read) and the scene holds something that reads it. */
export const wanted = (rt: WebgpuPagesRuntime, settings: TranslucentBounceValues) =>
  settings.translucentBounce && litImageShown(rt) && bounceLitImage(rt) && hasReaders(rt)

/** Whether the volume's kernels are asked ahead, off the frame (`askTranslucentBounce`): as `wanted`, a surface the scene declares
 *  that blends and whose pages have not joined yet reading it too (`ShadeCensus.blended`, #1677) — a session opened before its
 *  scene's cuts landed asks them at prepare, as it would for a blended page. The volume itself is made for what is drawn (`wanted`). */
export const wantedAhead = (rt: WebgpuPagesRuntime, settings: TranslucentBounceValues) =>
  settings.translucentBounce &&
  litImageShown(rt) &&
  bounceLitImage(rt) &&
  (hasReaders(rt) || !!rt.vis.shadeCensus?.blended)

/** The view distance, centimetres, at which and past which the end distance is the setting's own: under it the scale is the view distance over it. The field keeps
 *  the scene farther for the reflections' rays (`worldFieldTraceViewDistance`), which is no reason for a longer volume. */
const END_DISTANCE_VIEW_DISTANCE = 20000

/**
 * The depth of the volume's last slice, metres: the setting `translucentBounceEndDistance` scaled by the scene's view distance over
 * `END_DISTANCE_VIEW_DISTANCE`, the scale held to 0.1 to 1 and the result to the setting's own range, 0.01 to 1000. The scene's view
 * distance is `worldFieldTraceViewDistance`, the distance the scene is kept to while rays are marched through the world field. The grid's slices and the levels of the volume's own probe cache that cover it follow this one distance.
 */
export const translucentBounceEndDistanceOf = (
  rt: WebgpuPagesRuntime,
  v: TranslucentBounceValues,
) =>
  clamp(
    v.translucentBounceEndDistance *
      clamp(
        readSetting(WORLD_FIELD_RULES, rt.context, 'worldFieldTraceViewDistance') /
          END_DISTANCE_VIEW_DISTANCE,
        0.1,
        1,
      ),
    0.01,
    1000,
  )

/** The format of the volume's light this image: its own setting, or the shared lighting data format where its own is `global`. */
export const translucentBounceFormatSetting = (
  rt: WebgpuPagesRuntime,
  v: TranslucentBounceValues,
) =>
  lightDataPackingOf(
    v.translucentBounceLightingDataFormat,
    readSetting(LIGHT_DATA_PACKING_RULES, rt.context, 'lightDataPacking'),
  )

/** The probes the volume's cells read this image: its own cache's where it has one, the world's where shared, none where it reads no cache. */
export function translucencyCacheProbes(rt: WebgpuPagesRuntime, v: TranslucentBounceValues) {
  if (!v.translucentBounceProbeCache) return undefined
  return v.translucentBounceShareProbeCacheWithOpaque
    ? rt.bounce.probes
    : rt.bounce.translucency?.probes
}

/** The format the probe cache the volume reads stores its final maps in this image: that of the maps held, else what the view probes' settings
 *  ask of the device. */
export const translucencyCacheLight = (
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  v: TranslucentBounceValues,
) =>
  translucencyCacheProbes(rt, v)?.cache.views?.light ??
  lightAtlasFormat(viewProbeSettingsOf(rt).cache.light, device.features)
