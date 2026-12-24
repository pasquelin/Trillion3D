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
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { WATER_BINDINGS, WATER_PARAMS_WORDS, WATER_TILE_PIXELS } from './waterLayout.ts'
import { waterGroupLayout } from './waterPipelines.ts'
import { WATER_EXCLUSION_BINDING, type WaterSessionTable } from './waterExclusionTable.ts'
import { waterTextures, waterTileBuffers, waterViews } from './waterTargetResources.ts'
import { waterRuns } from './waterRuns.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'

/** The settings the water reads each image, as a snapshot: read into one object, which says whether any moved. */
export type WaterSettings = ThinWaterValues

/**
 * THE WATER PASS'S TARGETS, made at the size of the render targets (`allocatedSize`), the image drawn in their
 * corner at its own size (`targetSize`): the passes set their viewport to it, and what reads a texture by a
 * fraction of its size aims at it, never at the margin (`writeWaterParams`). They hold the copy of the scene without the
 * water at `1 / factor` of it (its colour, and its depth in metres along the view), the depth the water is drawn
 * into before it is shaded (`waterDepthMarked` says what it holds), the
 * mask of the refraction, the water's surface (its normal and roughness, its reflectance and its flag),
 * the separated sun where the programs keep it apart, the tiles that hold water (a bit a tile, the
 * list, the indirect draw's arguments), the uniform and the groups that name them. Remade when the size
 * or the factor changes, the old ones retired after the image. A pass's group names what it reads alone,
 * never a texture it draws into (`waterGroupEntries`).
 */
export interface WaterTargets {
  width: number
  height: number
  factor: number
  /** The whole of the depth, which a copy of a depth texture covers (`copySceneDepth`, `handOverDepth`). */
  extent: [number, number]
  sceneColor: GPUTexture
  /** The copy of the scene's depth, held while the images copy the scene and a pause after (`holdDepthCopy`). */
  sceneDepth: GPUTexture | undefined
  waterDepth: GPUTexture
  mask: GPUTexture
  normals: GPUTexture
  specular: GPUTexture
  sun: GPUTexture | undefined
  views: {
    sceneColor: GPUTextureView
    sceneDepth: GPUTextureView | undefined
    waterDepth: GPUTextureView
    mask: GPUTextureView
    normals: GPUTextureView
    specular: GPUTextureView
    sun: GPUTextureView | undefined
  }
  tileMask: GPUBuffer
  tileList: GPUBuffer
  /** The tiles that hold water and those beside them (`csWaterGrow`). */
  tileGrown: GPUBuffer
  tileArgs: GPUBuffer
  /** The draws of the list and of the grown list (`WATER_TILE_DRAWS`). */
  tileDraws: GPUBuffer
  tileDispatch: GPUBuffer
  tileCount: GPUBuffer
  params: GPUBuffer
  paramWords: Float32Array<ArrayBuffer>
  paramInts: Uint32Array<ArrayBuffer>
  /** The image (`WebgpuRun.frame`) the water's depth was drawn ahead of the lights for, or 0 (`encodeWaterDepth` notes it). */
  depthAheadFor: number
  /** Whether the words the settings give the uniform were written, and for which separation. */
  written: boolean
  separate: boolean
  masked: boolean
  /** The settings this image reads, and whether any moved. */
  watch: ReturnType<typeof settingsWatch<typeof THIN_WATER_RULES>>
  /** The groups of the sun's shadow draw, one for each mask it was made for (the projection's and the distance-field one both draw). */
  sunShadow?: WeakMap<GPUTextureView, GPUBindGroup>
  /** The groups on the scene this image lights, and those on the other of its two colour targets, which trade places at each image
   *  (`adoptLitImage`): neither is made again while the targets stand. */
  scene?: WaterSceneGroups
  sceneBefore?: WaterSceneGroups
  /** Those of the other way to read the scene (`WaterSceneGroups.tiled`), kept while the depth copy is (`holdDepthCopy`). */
  sceneAside?: { scene?: WaterSceneGroups; sceneBefore?: WaterSceneGroups }
  /** The last image (`WebgpuRun.frame`) that copied the scene. */
  copiedAt: number
}

/** The groups that name the scene's colour `hdr` and depth `depth`, made on them (`waterSceneGroups`): the shading's and the
 *  composite's, the copy's, the mask's and the kernels'. */
export interface WaterSceneGroups {
  hdr: GPUTextureView
  depth: GPUTextureView
  /** Whether the water reads the scene where it was lit (`WaterFrame.tiled`), else its copy. */
  tiled: boolean
  shade: GPUBindGroup
  composite?: GPUBindGroup
  /** The groups of the variant for a world that holds exclusion volumes, the record `waterExclusionsOf` answers: the session's table
   *  alone, and the shading's made on the view of that table it names (`WaterSessionTable`), again when that moves. */
  exclusionShade?: { view: GPUTextureView; table: GPUBindGroup; shade: GPUBindGroup }
  copy: GPUBindGroup
  /** The scene's depth laid over the grown list, under the water's. */
  under: GPUBindGroup
  /** The water's colour and its depth laid over the list, on the scene. */
  over: GPUBindGroup
  mask: GPUBindGroup
  kernels: GPUBindGroup
  /** The same kernels with the two depths swapped, for the list made once the water is shaded into the scene's depth. */
  shaded: GPUBindGroup
  ids?: { view: GPUTextureView; group: GPUBindGroup }
}

function createTargets(
  device: GPUDevice,
  width: number,
  height: number,
  factor: number,
  separate: boolean,
) {
  const textures = waterTextures(device, width, height, factor, separate)
  const tiles = waterTileBuffers(
    device,
    ceilDiv(width, WATER_TILE_PIXELS),
    ceilDiv(height, WATER_TILE_PIXELS),
  )
  const params = uniformBuffer(device, 'Trillion3D water view', WATER_PARAMS_WORDS * 4)
  const paramWords = new Float32Array(WATER_PARAMS_WORDS)
  const views = { ...waterViews(textures), sceneDepth: undefined }
  return {
    width,
    height,
    factor,
    extent: [width, height],
    ...textures,
    sceneDepth: undefined,
    views,
    ...tiles,
    params,
    paramWords,
    paramInts: new Uint32Array(paramWords.buffer),
    depthAheadFor: NEVER_SEEN,
    copiedAt: NEVER_SEEN,
    written: false,
    separate: false,
    masked: false,
    watch: settingsWatch(THIN_WATER_RULES),
  } as WaterTargets
}

/** What the water reads behind it: the scene where it was lit (`tiled`), its depth as it is, else its copy. */
export const behindWater = (
  { views }: WaterTargets,
  { hdr, depth, tiled }: Pick<WaterSceneGroups, 'hdr' | 'depth' | 'tiled'>,
) => (tiled ? { color: hdr, depth } : { color: views.sceneColor, depth: views.sceneDepth! })

/** The shading's water group (`WATER_GROUP`, `waterGroupEntries`) of `targets` over `scene`: the scene behind the water (`behindWater`), its
 *  depth and the refraction mask, and with `exclusions` the volumes' table. */
export const waterShadeGroup = (
  device: GPUDevice,
  targets: WaterTargets,
  scene: Pick<WaterSceneGroups, 'hdr' | 'depth' | 'tiled'>,
  exclusions?: GPUTextureView,
) => {
  const { color, depth } = behindWater(targets, scene)
  return device.createBindGroup({
    label: 'Trillion3D water shade',
    layout: waterGroupLayout(device, 'shade', !!exclusions),
    entries: [
      { binding: WATER_BINDINGS.params, resource: { buffer: targets.params } },
      { binding: WATER_BINDINGS.color, resource: color },
      { binding: WATER_BINDINGS.depth, resource: depth },
      { binding: WATER_BINDINGS.mask, resource: targets.views.mask },
      { binding: WATER_BINDINGS.point, resource: postSamplers(device).point },
      ...(exclusions ? [{ binding: WATER_EXCLUSION_BINDING, resource: exclusions }] : []),
    ],
  })
}

/** `free` of every texture and buffer of `targets`. */
const freeTargets = (targets: WaterTargets, free: (resource: { destroy(): void }) => void) => {
  const { sceneColor, sceneDepth, waterDepth, mask, normals, specular, sun } = targets
  for (const resource of [sceneColor, sceneDepth, waterDepth, mask, normals, specular, sun])
    if (resource) free(resource)
  for (const resource of [
    targets.tileMask,
    targets.tileList,
    targets.tileGrown,
    targets.tileDraws,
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

/** Whether the settings let the water's passes run over its tiles alone (`WaterFrame.tiled`), whatever the camera:
 *  `thinWaterTiledSceneColorCopy` asks it, with the depth pass that says where the water is. The scene is copied whole where the water does
 *  not see it as it was lit: a copy at half its size (`thinWaterRefractionDownsample`), or the fog laid behind the water
 *  (`thinWaterUnderwaterFogWhenCameraIsAboveWater`). */
export const waterTilesAllowed = (rt: Parameters<typeof readThinWaterSetting>[0]) =>
  readThinWaterSetting(rt, 'thinWaterDepthPrepass') &&
  readThinWaterSetting(rt, 'thinWaterTiledSceneColorCopy') &&
  readThinWaterSetting(rt, 'thinWaterRefractionDownsample') === 1 &&
  !readThinWaterSetting(rt, 'thinWaterUnderwaterFogWhenCameraIsAboveWater')

/** Whether an image may write the water's vectors over its tiles: water is drawn, its velocity asked, over the tiles alone. */
export const waterTileVelocityWanted = (rt: WebgpuPagesRuntime) =>
  waterWanted(rt) &&
  readThinWaterSetting(rt, 'thinWaterVelocityOutputPass') !== 'none' &&
  waterTilesAllowed(rt)

/** Whether the programs keep the sun apart from the rest of the water's light: either project switch that
 *  asks for the separated term (`thinWaterShadersSupportFieldShadow`,
 *  `thinWaterShadersSupportPagedShadowFiltering`), read when the session opens, a later write refused by name. */
export const waterSeparates = (rt: {
  context: Parameters<typeof readThinWaterSetting>[0]['context']
}) =>
  readThinWaterSetting(rt, 'thinWaterShadersSupportFieldShadow') ||
  readThinWaterSetting(rt, 'thinWaterShadersSupportPagedShadowFiltering')

/** The water targets of the image, at the size of the scene's depth — the render targets' own, which the
 *  water's passes attach beside theirs and whose whole extent the water's depth copies (`copySceneDepth`) —,
 *  made or remade when it moves or the setting's factor does (`thinWaterRefractionDownsample`). */
export function waterTargetsOf(rt: WebgpuPagesRuntime, device: GPUDevice): WaterTargets {
  const { width, height } = rt.gpu.depthTexture!,
    factor = readThinWaterSetting(rt, 'thinWaterRefractionDownsample')
  const held = rt.blendState.waterTargets
  if (held && held.width === width && held.height === height && held.factor === factor) return held
  // The targets of another size or factor given back as the module's stop gives them back.
  releaseWaterTargets(rt.blendState, device)
  return (rt.blendState.waterTargets = createTargets(
    device,
    width,
    height,
    factor,
    waterSeparates(rt),
  ))
}

/** The water's depth, where its depth pass was drawn ahead of this image's lights, so that the sun's page marking reads it
 *  (`pagedShadowPixelPageMarkingWgsl` `water`). Targets remade since hold none. On the tiles that hold water and those beside them it is
 *  the nearer of the scene and the water. Elsewhere, where the water's passes run over its tiles alone (`WaterFrame.tiled`), it holds none
 *  of the scene: the far plane, or water the scene hides. A reader takes water for what is NEARER than the scene's depth, never for
 *  what differs from it. */
export function waterDepthMarked(rt: WebgpuPagesRuntime) {
  const targets = rt.blendState.waterTargets
  return targets?.depthAheadFor === rt.run.frame ? targets.views.waterDepth : undefined
}
