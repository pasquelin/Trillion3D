import type { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import {
  fogSphereLimits,
  type FogSphereLimits,
} from '../../../../sdk-core/src/contracts/volumetricFogOptions.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { localCullOf, type LocalCull } from './localCull.ts'
import type { FogSpherePlanSettings } from './localPlan.ts'
import { localSkyOf } from './localSky.ts'
import { fogSphereTiling } from '../../lighting/fog/localTiling.ts'
import { opaquePyramidOf } from '../../lighting/reflections/frame.ts'
import { storageBufferCap } from '../../session/memory/pools.ts'
import { litImageShown } from '../../frame/prepare/lit.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { fogSettingsOf } from '../../frame/render/fogSettings.ts'
import {
  fogSphereGpuOf,
  releaseFogSphereTiles,
  useFogSphereTiles,
} from '../../frame/render/fogSphereGpu.ts'
import { publishFogSphere } from './fogSphereView.ts'
import { skyLightReadOf } from '../../frame/render/skyLightState.ts'

/** The settings the plan is made under, rewritten in place each image. */
const planned: FogSpherePlanSettings & FogSphereLimits = {
  inVolume: true,
  onTranslucent: false,
  startDistance: 0,
  maxVolumeDensity: 0,
  maxCount: 0,
  tileSize: 0,
}

/**
 * THE FOG SPHERES OF THIS IMAGE, made ready before anything binds the fog's resources: the
 * volumes of the view written into the light buffer (`publishFogSphere`) and, once the culling pass is
 * compiled, the buffer of the lists of the volumes over each tile of the view, made for the tile grid
 * and held only while the view draws a volume (`useFogSphereTiles`). After the lights are pushed, before the
 * transparents' groups are bound. The tile side is the run's, never changed; a grid whose lists would
 * not fit a storage buffer of the device is not tiled, and said: the programs then walk every volume of
 * the view. A scene with none, drawn by the view in no image before, reads no setting; a session whose project
 * switch `fogSphereSupport` is off (`WebgpuPagesSetup.fogSphere`) makes nothing.
 */
export function prepareFogSphere(rt: WebgpuPagesRuntime, device: GPUDevice, cam: EngineCamera) {
  const buffer = rt.lights.buffer
  const volumes = rt.context.sceneFogSphere
  if (!rt.setup.fogSphere || !buffer || (!volumes?.count && !rt.gpu.fogSphere?.plan.count)) return
  const plan = fogSphereGpuOf(rt.gpu).plan
  plan.active = false
  plan.count = 0
  const settings = fogSettingsOf(rt)
  if (!volumes?.count || !settings.fogSpheres || !settings.fogEnabled || !litImageShown(rt)) {
    publishFogSphere(rt, device, buffer, cam)
    return void releaseFogSphereTiles(rt.gpu)
  }
  fogSphereLimits(settings, planned)
  planned.inVolume = settings.fogSphereInVolume
  planned.onTranslucent = settings.fogSphereOnTranslucent
  const size = rt.gpu.targetSize
  let tiling = localCullOf(device, rt.diag).ready(rt.run.gate)
    ? fogSphereTiling(size[0], size[1], planned.tileSize, planned.maxCount, plan.tiling)
    : undefined
  if (tiling && tiling.words * 4 > storageBufferCap(device.limits)) {
    sayTooLarge(rt, tiling.words)
    tiling = undefined
  }
  plan.count = publishFogSphere(rt, device, buffer, cam, planned, tiling)
  if (!plan.count || !tiling) return void releaseFogSphereTiles(rt.gpu)
  useFogSphereTiles(device, rt.gpu, tiling.words)
  plan.active = true
  plan.pyramid = settings.fogSphereUsesDepthPyramid
}

/**
 * The lists of the volumes over each tile written into their buffer, in the run `steps`: the pass that culls
 * them by the tile's frustum and, where the run asks for it (`fogSphereUsesDepthPyramid`) and the
 * image has built its depth pyramid (`opaquePyramidOf`), by what the pyramid hides. After the depth
 * pyramid, before the fog's volume; nothing where `prepareFogSphere` made no lists.
 */
export function encodeFogSphere(rt: WebgpuPagesRuntime, device: GPUDevice, steps: ComputeRun) {
  const { buffer } = rt.lights
  const tiles = rt.gpu.fogSphere?.tiles
  const plan = rt.gpu.fogSphere?.plan
  if (!buffer || !tiles || !plan?.active) return
  const hiz = plan.pyramid ? opaquePyramidOf(rt) : undefined
  const cull: LocalCull = localCullOf(device, rt.diag)
  cull.encode(steps, rt.run.gate, buffer, tiles, plan.tiling, plan.count, hiz)
}

/** Says, once for a size, that the lists of the tiles would not fit a storage binding. */
function sayTooLarge(rt: WebgpuPagesRuntime, words: number) {
  const held = fogSphereGpuOf(rt.gpu)
  if (held.saidTooLarge === words) return
  held.saidTooLarge = words
  rt.diag.diagnosticFailure(
    'fog-local-tiles-too-large',
    new Error(
      `the lists of the fog spheres over ${words} words of tiles do not fit a storage binding: not tiled; raise fogSphereTileSize`,
    ),
  )
}

/**
 * The sky light's term written into the fog spheres' block (`localSky.ts`), in the run `steps`, after the
 * sky light's capture of this image and before the passes that read the volumes: none where the view
 * draws no volume.
 */
export function encodeFogSphereSky(rt: WebgpuPagesRuntime, device: GPUDevice, steps: ComputeRun) {
  const buffer = rt.lights.buffer
  if (!buffer || !rt.gpu.fogSphere?.plan.count) return
  localSkyOf(device, rt.diag).encode(steps, rt.run.gate, buffer, skyLightReadOf(rt))
}
