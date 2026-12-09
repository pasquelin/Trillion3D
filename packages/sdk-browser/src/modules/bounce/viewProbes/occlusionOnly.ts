import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { createViewProbeParams } from './params.ts'
import {
  VIEW_PROBE_FORMATS as F,
  VIEW_PROBE_PARAMS_BYTES,
  type ViewProbeGeometry,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { geometryAt } from './view.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'

/** The tile of pixels the near occlusion of the diffuse grid is searched over, from its radius in pixels: the search reaches two tiles (`2 · sp.size.z`). */
const TILE_RANGE = [4, 64] as const

/** The settings a near occlusion run for another gather than the probes' runs on: the view's, with the tile of `tile` pixels (held to 4 and 64) and no short-range global illumination; none of the probes' passes runs, so nothing else of them is read. Made once
 *  for a settings object and a tile. */
const derived = new WeakMap<ViewProbeSettings, Map<number, ViewProbeSettings>>()
function tileSettings(base: ViewProbeSettings, tile: number) {
  const size = clamp(Math.round(tile), ...TILE_RANGE)
  let tiles = derived.get(base)
  if (!tiles) derived.set(base, (tiles = new Map()))
  let settings = tiles.get(size)
  if (!settings) {
    settings = { ...base, downsampleFactor: size, nearBounce: false }
    tiles.set(size, settings)
  }
  return settings
}

/** The settings the field's near occlusion runs on, over the tile its radius names. */
export const fieldOcclusionSettings = (base: ViewProbeSettings) =>
  tileSettings(base, base.diffuseGrid.nearOcclusionRadius)

/** Whether the field searches a near occlusion: the switch is on, its intensity above zero and its radius at least a pixel. */
export const fieldSearchesOcclusion = (base: ViewProbeSettings) =>
  base.occlusion && base.diffuseGrid.nearOcclusionRadius >= 1

/** The reach of the resampled gather's occlusion in pixels, `resampledGatherNearOcclusionMaxScreenTraceFraction` of the view's width. */
const reservoirReach = (base: ViewProbeSettings, width: number) =>
  base.values.resampledGatherNearOcclusionMaxScreenTraceFraction * width

/** Whether the resampled gather searches a near occlusion (`resampledGatherNearOcclusion`): its switch and the probes' occlusion are on, the strength above zero, and its reach at least a pixel across a view `width` pixels wide. */
export const reservoirSearchesOcclusion = (base: ViewProbeSettings, width: number) =>
  base.occlusion && base.values.resampledGatherNearOcclusion && reservoirReach(base, width) >= 1

/** The settings the resampled gather's near occlusion runs on: the tile is half its reach (the pass reaches two tiles). */
export const reservoirOcclusionSettings = (base: ViewProbeSettings, width: number) =>
  tileSettings(base, reservoirReach(base, width) / 2)

/**
 * THE FIELD'S NEAR OCCLUSION RESOURCES: the view probes' parameters (the occlusion pass reads the same uniform) with their writer, and the amount a texel of the pass writes, at the image's
 * size over the occlusion's reduction. Held by the view probes' store; made again where the size or the reduction moved.
 */
export interface FieldOcclusion {
  /** What the resources were made for: the image's size, the occlusion's reduction, whether it holds the bent normal, and the tile. */
  readonly width: number
  readonly height: number
  readonly downsample: number
  readonly bentNormal: boolean
  readonly tile: number
  readonly params: GPUBuffer
  readonly write: ReturnType<typeof createViewProbeParams>
  readonly previousInverse: Float64Array
  readonly view: GPUTextureView
  /** The geometry of the last image, and the settings it was made at: the run outlives settings the geometry reads and the
   *  resources do not (the adaptive probes and their share of the rows, the tracing and gather sides). */
  geometry: ViewProbeGeometry | undefined
  geometrySettings: ViewProbeSettings | undefined
  /** The pass's bind group and the identity of what it names (the surfaces' normals and flags, the noise, the layout). */
  group: GPUBindGroup | undefined
  readonly identity: ReturnType<typeof createWebgpuBindIdentity>
  /** What the pass answers of an image (`encodeTileOcclusion`): the amount it wrote, the pixels a texel stands for and whether it holds
   *  the bent normal, made with the resources. */
  readonly answer: {
    readonly view: GPUTextureView
    readonly reduction: number
    readonly bent: boolean
  }
  dispose(): void
}

/** The resources for an image of `size` at `settings` (`fieldOcclusionSettings`, `reservoirOcclusionSettings`): the held ones where they are those. */
export function ensureFieldOcclusion(
  held: FieldOcclusion | undefined,
  device: GPUDevice,
  size: readonly [number, number],
  settings: ViewProbeSettings,
): FieldOcclusion {
  if (
    held &&
    held.width === size[0] &&
    held.height === size[1] &&
    held.downsample === settings.occlusionDownsample &&
    held.bentNormal === settings.bentNormal &&
    held.tile === settings.downsampleFactor
  )
    return held
  if (held) held.dispose()
  return newFieldOcclusion(device, size, settings)
}

/** The resources of `ensureFieldOcclusion` made anew, in a function of their own: the scope their `dispose` captures, made where it
 *  was built, was made at every image that found the held ones. */
function newFieldOcclusion(
  device: GPUDevice,
  size: readonly [number, number],
  settings: ViewProbeSettings,
): FieldOcclusion {
  const params = uniformBuffer(
    device,
    'Trillion3D diffuse grid occlusion parameters',
    VIEW_PROBE_PARAMS_BYTES,
  )
  const texture = device.createTexture({
    label: 'Trillion3D diffuse grid occlusion',
    size: [
      ceilDiv(size[0], settings.occlusionDownsample),
      ceilDiv(size[1], settings.occlusionDownsample),
    ],
    format: settings.bentNormal ? F.bentOcclusion : F.occlusion,
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  })
  const view = texture.createView()
  const run: FieldOcclusion = {
    width: size[0],
    height: size[1],
    downsample: settings.occlusionDownsample,
    bentNormal: settings.bentNormal,
    tile: settings.downsampleFactor,
    params,
    write: createViewProbeParams(device, params),
    previousInverse: new Float64Array(16),
    view,
    geometry: undefined,
    geometrySettings: undefined,
    group: undefined,
    identity: createWebgpuBindIdentity(),
    answer: { view, reduction: settings.occlusionDownsample, bent: settings.bentNormal },
    dispose() {
      retire(device, params)
      retire(device, texture)
    },
  }
  return run
}

/** The geometry of an image of `size` at `settings`, held while the size and the settings object stand: settings resolved again
 *  where a value moved (`createSettingsReader`) make it again. */
export function fieldOcclusionGeometry(
  run: FieldOcclusion,
  size: readonly [number, number],
  settings: ViewProbeSettings,
) {
  if (run.geometrySettings !== settings) {
    run.geometry = undefined
    run.geometrySettings = settings
  }
  return (run.geometry = geometryAt(run.geometry, size, settings.downsampleFactor, settings))
}
