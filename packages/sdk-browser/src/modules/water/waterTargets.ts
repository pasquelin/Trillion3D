import { NEVER_SEEN } from '../../frame/backend/state/previousCamera.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { postSamplers } from '../../gpu/core/postSamplers.ts'
import {
  readThinWaterSetting,
  THIN_WATER_RULES,
  type ThinWaterValues,
} from '../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import { settingsWatch } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { readShadowSetting } from '../../../../sdk-core/src/contracts/shadowOptions.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { zeroImage } from '../../gpu/core/standIns.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  WATER_BINDINGS,
  WATER_NORMALS_FORMAT,
  WATER_PARAMS_WORDS,
  WATER_TILE_PIXELS,
} from './waterLayout.ts'
import { waterGroupLayout } from './waterPipelines.ts'
import { WATER_EXCLUSION_BINDING, type WaterSessionTable } from './waterExclusionTable.ts'
import {
  waterTextures,
  waterTileBuffers,
  waterViews,
  type WaterExtraTextures,
} from './waterTargetResources.ts'
import { waterRuns } from './waterRuns.ts'
import type { WaterBed } from './passes/waterBedMotion.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'

/** The settings the water reads each image, as a snapshot: read into one object, which says whether any moved. */
export type WaterSettings = ThinWaterValues

/**
 * THE WATER PASS'S TARGETS, made at the size of the render targets (`allocatedSize`), the image drawn in their
 * corner at its own size (`targetSize`): the passes set their viewport to it, and what reads a texture by a
 * fraction of its size aims at it, never at the margin (`writeWaterParams`). They hold the copy of the scene without the
 * water at `1 / factor` of it (its colour, and its depth in metres along the view), the depth the water is drawn
 * into before it is shaded (a copy of the scene's, written over where the water is nearest), the
 * water's surface (its normal and roughness, its reflectance and its flag), the mask of the refraction where a culling
 * asks it (`waterMasks`) and the separated sun where a filter shadows it (`waterKeepsSun`), neither made else, the tiles that hold water (two bits a tile, the
 * list, the indirect draw's arguments), the uniform and the groups that name them. Remade when the size,
 * the factor or what reads one of those two changes, the old ones retired after the image. A pass's group names what it reads alone,
 * never a texture it draws into (`waterGroupEntries`).
 */
export interface WaterTargets {
  width: number
  height: number
  factor: number
  /** The whole of the depth, which a copy of a depth texture covers (`copySceneDepth`, `handOverDepth`). */
  extent: [number, number]
  sceneColor: GPUTexture
  sceneDepth: GPUTexture
  waterDepth: GPUTexture
  mask: GPUTexture | undefined
  normals: GPUTexture
  specular: GPUTexture
  sun: GPUTexture | undefined
  views: {
    sceneColor: GPUTextureView
    sceneDepth: GPUTextureView
    waterDepth: GPUTextureView
    mask: GPUTextureView | undefined
    normals: GPUTextureView
    specular: GPUTextureView
    sun: GPUTextureView | undefined
  }
  tileMask: GPUBuffer
  tileList: GPUBuffer
  tileArgs: GPUBuffer
  tileDispatch: GPUBuffer
  tileCount: GPUBuffer
  params: GPUBuffer
  paramWords: Float32Array<ArrayBuffer>
  paramInts: Uint32Array<ArrayBuffer>
  /** The image (`WebgpuRun.frame`) the water's depth was drawn ahead of the lights for, or 0 (`encodeWaterDepth` notes it). */
  depthAheadFor: number
  /** Whether the last image that drew water in them is a view's beside the main one. */
  besideMain: boolean
  /** Whether the words the settings give the uniform were written, and for which separation. */
  written: boolean
  separate: boolean
  /** The settings this image reads, and whether any moved. */
  watch: ReturnType<typeof settingsWatch<typeof THIN_WATER_RULES>>
  /** The group of the shading, and of the composite. */
  shadeGroup: GPUBindGroup
  composite?: GPUBindGroup
  /** What the bed's motion keeps (`encodeBedMotion`), once an image asked it. */
  bed?: WaterBed
  /** The groups of the variant for a world that holds exclusion volumes, the record `waterExclusionsOf` answers: the session's table
   *  alone, and the shading's made on the view of that table it names (`WaterSessionTable`), again when that moves. */
  exclusionShade?: { view: GPUTextureView; table: GPUBindGroup; shade: GPUBindGroup }
  /** The groups of the sun's shadow draw, one for each mask it was made for (the projection's and the distance-field one both draw). */
  sunShadow?: WeakMap<GPUTextureView, GPUBindGroup>
  /** The groups of the copy, the mask, the tiles' kernels and the identifiers' kernel, made on the views of the scene's
   *  colour and depth they read (and again when those move). */
  scene?: {
    hdr: GPUTextureView
    depth: GPUTextureView
    copy: GPUBindGroup
    mask: GPUBindGroup
    kernels: GPUBindGroup
    /** The same kernels with the two depths swapped, for the list made once the water is shaded into the scene's depth. */
    shaded: GPUBindGroup
    ids?: { view: GPUTextureView; group: GPUBindGroup }
  }
}

/** What the programs bind where the mask or the separated sun is not made, and read none of (`water.modes.y`, `water.filters.y`). */
export const noWaterImage = oncePerDevice((device) =>
  zeroImage(device, WATER_NORMALS_FORMAT).createView(),
)

function createTargets(
  device: GPUDevice,
  width: number,
  height: number,
  factor: number,
  extra: WaterExtraTextures,
) {
  const textures = waterTextures(device, width, height, factor, extra)
  const { tileMask, tileList, tileArgs, tileDispatch, tileCount } = waterTileBuffers(
    device,
    ceilDiv(width, WATER_TILE_PIXELS),
    ceilDiv(height, WATER_TILE_PIXELS),
  )
  const params = uniformBuffer(device, 'Trillion3D water view', WATER_PARAMS_WORDS * 4)
  const paramWords = new Float32Array(WATER_PARAMS_WORDS)
  const views = waterViews(textures)
  const targets = {
    width,
    height,
    factor,
    extent: [width, height],
    ...textures,
    views,
    tileMask,
    tileList,
    tileArgs,
    tileDispatch,
    tileCount,
    params,
    paramWords,
    paramInts: new Uint32Array(paramWords.buffer),
    depthAheadFor: NEVER_SEEN,
    besideMain: false,
    written: false,
    separate: false,
    watch: settingsWatch(THIN_WATER_RULES),
  } as WaterTargets
  targets.shadeGroup = waterShadeGroup(device, targets)
  return targets
}

/** The shading's water group (`WATER_GROUP`, `waterGroupEntries`) of `targets`: the scene's copy, its depth and the refraction mask (a zero image
 *  where none is made), and with
 *  `exclusions` the volumes' table. */
export const waterShadeGroup = (
  device: GPUDevice,
  targets: WaterTargets,
  exclusions?: GPUTextureView,
) =>
  device.createBindGroup({
    label: 'Trillion3D water shade',
    layout: waterGroupLayout(device, 'shade', !!exclusions),
    entries: [
      { binding: WATER_BINDINGS.params, resource: { buffer: targets.params } },
      { binding: WATER_BINDINGS.color, resource: targets.views.sceneColor },
      { binding: WATER_BINDINGS.depth, resource: targets.views.sceneDepth },
      { binding: WATER_BINDINGS.mask, resource: targets.views.mask ?? noWaterImage(device) },
      { binding: WATER_BINDINGS.point, resource: postSamplers(device).point },
      ...(exclusions ? [{ binding: WATER_EXCLUSION_BINDING, resource: exclusions }] : []),
    ],
  })

/** `free` of every texture and buffer of `targets`. */
const freeTargets = (targets: WaterTargets, free: (resource: { destroy(): void }) => void) => {
  const { sceneColor, sceneDepth, waterDepth, mask, normals, specular, sun } = targets
  for (const resource of [sceneColor, sceneDepth, waterDepth, mask, normals, specular, sun])
    if (resource) free(resource)
  if (targets.bed)
    for (const held of [...targets.bed.textures, targets.bed.movers.texture, targets.bed.since])
      free(held)
  for (const resource of [
    targets.tileMask,
    targets.tileList,
    targets.tileArgs,
    targets.tileDispatch,
    targets.tileCount,
    targets.params,
  ])
    free(resource)
}

/** The water's targets given back while the session lives on (the water module stopped,
 *  `../passes/waterRelease.ts`): every texture and buffer retired with the image that may still name
 *  it, the groups made on them with them; the session's exclusion table stays, which the passes that
 *  cut a water surface by it read whatever the module says. Whether there were any. */
export function releaseWaterTargets(
  blendState: { waterTargets: WaterTargets | undefined },
  device: GPUDevice,
) {
  const held = blendState.waterTargets
  if (!held) return false
  freeTargets(held, (resource) => retire(device, resource))
  blendState.waterTargets = undefined
  return true
}

/** Gives the water's targets and the session's exclusion table back, at dispose. */
export function disposeWaterTargets(blendState: {
  waterTargets: WaterTargets | undefined
  waterTable: WaterSessionTable | undefined
}) {
  if (blendState.waterTargets)
    freeTargets(blendState.waterTargets, (resource) => resource.destroy())
  blendState.waterTargets = undefined
  blendState.waterTable?.held.records.destroy()
  blendState.waterTable = undefined
}

/** Whether the image draws thin water as far as the scene, the module's word and the settings
 *  go: the plan holds a water item, the water module runs and `thinWater` is on
 *  (`waterRuns`). */
export const waterWanted = (rt: WebgpuPagesRuntime) =>
  rt.blendState.waterItems.length > 0 && waterRuns(rt)

/** Whether the water's depth is drawn ahead of the lights: the water is drawn (`waterWanted`) with its
 *  depth pass (`thinWaterDepthPrepass`). */
export const waterDepthPrepassWanted = (rt: WebgpuPagesRuntime) =>
  waterWanted(rt) && readThinWaterSetting(rt, 'thinWaterDepthPrepass')

/** Whether the sun's shadow on the water is asked of the projection of the shadow maps: the programs hold its trace and its switch is
 *  on, each setting read alone. */
export const waterProjectionAsked = (rt: WebgpuPagesRuntime) =>
  readThinWaterSetting(rt, 'thinWaterShadersSupportPagedShadowFiltering') &&
  readThinWaterSetting(rt, 'thinWaterPagedShadowFiltering')

/** Whether the sun's shadow on the water is asked of the classic distance-field cascade: the scene has fields, the shadows are the
 *  classic ones, the programs hold the field shadow and its switch is on, each setting read alone. */
export const waterFieldAsked = (rt: WebgpuPagesRuntime) =>
  !!rt.distanceFields &&
  !readShadowSetting(rt, 'shadowVirtualEnable') &&
  readThinWaterSetting(rt, 'thinWaterShadersSupportFieldShadow') &&
  readThinWaterSetting(rt, 'thinWaterFieldShadow')

/** Whether a filter reads the separated sun, whose target is held as long: either shadow of the sun laid on it afterwards. */
export const waterKeepsSun = (rt: WebgpuPagesRuntime) =>
  waterProjectionAsked(rt) || waterFieldAsked(rt)

/** Whether the refraction is masked: a culling holds a range, and the water's depth is drawn first, which the mask is made from. */
export const waterMasks = (rt: WebgpuPagesRuntime) =>
  readThinWaterSetting(rt, 'thinWaterRefractionCulling') &&
  readThinWaterSetting(rt, 'thinWaterDepthPrepass') &&
  (readThinWaterSetting(rt, 'thinWaterRefractionDistanceCulling') > 0 ||
    readThinWaterSetting(rt, 'thinWaterRefractionFresnelCulling') > 0 ||
    readThinWaterSetting(rt, 'thinWaterRefractionDepthCulling') > 0)

/** The water targets of the image, at the size of the scene's depth — the render targets' own, which the
 *  water's passes attach beside theirs and whose whole extent the water's depth copies (`copySceneDepth`) —,
 *  made or remade when it moves, the setting's factor does (`thinWaterRefractionDownsample`) or a setting brings or drops
 *  what reads the mask or the separated sun. */
export function waterTargetsOf(rt: WebgpuPagesRuntime, device: GPUDevice): WaterTargets {
  const { width, height } = rt.gpu.depthTexture!,
    factor = readThinWaterSetting(rt, 'thinWaterRefractionDownsample'),
    masked = waterMasks(rt),
    separate = waterKeepsSun(rt)
  const held = rt.blendState.waterTargets
  if (
    held &&
    held.width === width &&
    held.height === height &&
    held.factor === factor &&
    !!held.mask === masked &&
    !!held.sun === separate &&
    !(held.bed && !readThinWaterSetting(rt, 'thinWaterSteadyBed'))
  )
    return held
  // The targets of another size, factor or set given back as the module's stop gives them back.
  releaseWaterTargets(rt.blendState, device)
  return (rt.blendState.waterTargets = createTargets(device, width, height, factor, {
    masked,
    separate,
  }))
}

/** The scene's depth with the water drawn into it, where the water's depth pass was drawn ahead of this
 *  image's lights, so that the sun's page marking reads it (`pagedShadowPixelPageMarkingWgsl` `water`). Targets
 *  remade since hold none. */
export function waterDepthMarked(rt: WebgpuPagesRuntime) {
  const targets = rt.blendState.waterTargets
  return targets?.depthAheadFor === rt.run.frame ? targets.views.waterDepth : undefined
}
