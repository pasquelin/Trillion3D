import { hasFloat32Filterable } from '../../../gpu/core/float32Filterable.ts'
import {
  createWebgpuBindIdentity,
  type WebgpuBindIdentity,
} from '../../../gpu/bind/bindIdentity.ts'
import { retireOrDestroy } from '../../../gpu/core/frameRetire.ts'
import { CENTIMETRES_PER_METRE } from '../../../../../sdk-core/src/page/format.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { standInBuffer, standInTexture } from '../../../gpu/core/standIns.ts'
import { computeBufferEntry, computeTextureEntry } from '../../../gpu/core/computeBindings.ts'
import { lightAtlasSampleType, type LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { oncePerDeviceKey } from '../../../gpu/core/oncePerDevice.ts'
import { preparedPipeline } from '../../deferred/fullscreen.ts'
import { loadedColourTarget } from '../../../gpu/core/passTargets.ts'
import { toneReadEntries } from '../../toneLutRead.ts'
import { DISPLAY_FORMAT } from '../../../scene/targetFormats.ts'
import { skyLightReadOf } from '../../../frame/render/skyLightState.ts'
import {
  skyLightReadBindEntries,
  skyLightReadLayoutEntries,
} from '../../../modules/sky/read/engine.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { atlasEntry } from '../../bounce/atlas.ts'
import { BOUNCE_GRID_BYTES } from '../../bounce/uniform.ts'
import { viewProbeSettingsOf } from '../../bounce/screen/settingsOf.ts'
import { surfaceHitEntries, surfaceHitLayoutEntries, surfaceHitNames } from '../hitWgsl.ts'
import { surfaceHitReads } from '../frame.ts'
import { surfaceAtlasLightOf } from '../light.ts'
import { probeSourceOf } from './radianceProbes.ts'
import type { ProbeDebug } from './probeTables.ts'
import { visualizeTonemapBindings, type VisualizeTonemapBindings } from './visualizeTonemap.ts'
import {
  SCENE_VISUALIZE_BINDINGS as B,
  SCENE_VISUALIZE_FLAG as FLAG,
  SCENE_VISUALIZE_FOG,
  SCENE_VISUALIZE_LIGHTS,
  SCENE_VISUALIZE_PARAM_WORDS,
  SCENE_VISUALIZE_SKY_LIGHT,
  sceneKernelKey,
  sceneKernelOf,
  sceneVisualizeHit,
  sceneVisualizeWgsl,
} from './sceneVisualizeWgsl.ts'
import { rayFogBindEntries, rayFogLayoutEntries, rayFogReadOf } from '../../rays/view/rayFog.ts'
import { waterFrontOf } from '../../../modules/water/engine.ts'
import {
  VISUALIZE_LAST_USED_MODES,
  VISUALIZE_MODE,
  visualizeDrawsOf,
  visualizeLabelOf,
  visualizeTracesScene,
  tileRectOf,
  OVERVIEW_TILE_MARGIN,
  type HeldRect,
  type TileRect,
  type VisualizeDraw,
} from '../visualizeModes.ts'
import { TEXT_LINE } from '../../../diagnostic/see/textOverlay.ts'
import { encodeDedicatedRays } from './hardware/dedicatedRays.ts'
import { createSceneHardware } from './hardware/hardware.ts'
import { HARDWARE_PARAMS } from './hardware/layout.ts'
import { createHardwareTarget } from './hardware/target.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'

/**
 * THE SCENE SEEN FROM THE CAMERA (`scene-visualization`, `sceneVisualizeWgsl.ts`): one full-screen draw over the display image, every pixel its own ray. The world's probes it
 * reads past the near trace are those the sphere view draws (`probeSourceOf`); where the world has none, or the view does not ask for them, a stand-in is bound and the trace
 * runs the whole distance. An image whose draws keep their size and resources makes nothing: what it reads and writes is kept by the view and rewritten in place, each draw's
 * group kept while what it names stands.
 */

const LABEL = 'Trillion3D debug scene visualization'
/** The stage the draw reads in. */
const FRAGMENT = 2
/** The shortest trace the view asks for, in centimetres, and the least a trace may start at. */
const MIN_TRACE = 0.01
/** The farthest the trace goes, half of the world's size. */
const MAX_TRACE = 1048576

/** The bind group layout and pipeline for a device, the format the light is stored in, the scene view's mode and whether the draw writes the cache's feedback, by their key
 *  (`sceneKernelKey`). */
const kernelOf = oncePerDeviceKey((device: GPUDevice, key: number) => {
  const { light, mode, feedback, compressed } = sceneKernelOf(key)
  return makeKernel(device, light, mode, feedback, compressed)
})

function makeKernel(
  device: GPUDevice,
  light: LightAtlasFormat,
  mode: number,
  feedback: boolean,
  compressed: boolean,
) {
  const filterableMip = hasFloat32Filterable(device.features)
  const seen = (entries: GPUBindGroupLayoutEntry[]) =>
    entries.map((entry) => ({ ...entry, visibility: entry.visibility | FRAGMENT }))
  const layout = device.createBindGroupLayout({
    label: LABEL,
    entries: [
      computeBufferEntry(B.grid, 'uniform', FRAGMENT),
      ...seen([atlasEntry(B.table)]),
      computeBufferEntry(B.params, 'uniform', FRAGMENT),
      computeBufferEntry(B.maps, 'uniform', FRAGMENT),
      computeTextureEntry(B.final, lightAtlasSampleType(light), '2d', FRAGMENT),
      computeTextureEntry(B.sky, 'unfilterable-float', '2d', FRAGMENT),
      computeBufferEntry(B.tone, 'uniform', FRAGMENT),
      ...toneReadEntries(B.tone + 1, FRAGMENT),
      ...skyLightReadLayoutEntries(SCENE_VISUALIZE_SKY_LIGHT, FRAGMENT),
      ...seen(
        surfaceHitLayoutEntries(
          sceneVisualizeHit(mode, feedback, compressed),
          light,
          filterableMip,
        ),
      ),
      computeBufferEntry(SCENE_VISUALIZE_LIGHTS, 'read-only-storage', FRAGMENT),
      ...seen(rayFogLayoutEntries(SCENE_VISUALIZE_FOG, true)),
    ],
  })
  const module = device.createShaderModule({
    label: LABEL,
    code: sceneVisualizeWgsl(light, mode, feedback, compressed, filterableMip),
  })
  return {
    layout,
    draw: preparedPipeline(device, {
      label: LABEL,
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      vertex: { module, entryPoint: 'fullscreen' },
      fragment: { module, entryPoint: 'sceneVisualizeFs', targets: [{ format: DISPLAY_FORMAT }] },
      primitive: { topology: 'triangle-list' },
    }).ask(),
  }
}

/** A line of text the draw asks to be written over the image: at the pixel `x`, `y` (display pixels). */
export interface SceneLabel {
  readonly text: string
  readonly x: number
  readonly y: number
}

/** A label as the view keeps it, rewritten at each image. */
type HeldLabel = { -readonly [K in keyof SceneLabel]: SceneLabel[K] }

/** The pixels the label sits from the foot of its tile. */
const LABEL_FOOT = 20

/** The lines of each mode's label (`visualizeLabelOf`), split once: none for a mode with none. */
const labelLines = new Map<number, readonly string[]>()
function labelLinesOf(mode: number) {
  let lines = labelLines.get(mode)
  if (!lines) {
    const label = visualizeLabelOf(mode)
    labelLines.set(mode, (lines = label ? label.split('\n') : []))
  }
  return lines
}

/** A stand-in texture and the view the draws bind of it, given back with the scene view. */
interface StandIn {
  readonly texture: GPUTexture
  readonly view: GPUTextureView
}

/** A draw's group, kept while what it names stands (`createWebgpuBindIdentity`). */
interface KeptGroup {
  readonly identity: WebgpuBindIdentity
  group?: GPUBindGroup
}

/** What an image of the scene view reads once for all its draws (`sceneImageOf`), and the render
 *  pass the draws share, begun by the first that rasters and ended by a compute draw: one record
 *  the view keeps, rewritten at each image. */
interface SceneImage {
  rt: WebgpuPagesRuntime
  encoder: GPUCommandEncoder
  targetView: GPUTextureView
  size: readonly [number, number]
  view: ProbeDebug
  tone: VisualizeTonemapBindings
  lights: GPUBuffer
  source: ReturnType<typeof probeSourceOf>
  light: LightAtlasFormat
  readonly reads: ReturnType<typeof surfaceHitReads>
  cache: boolean
  farSky: boolean
  settings: ReturnType<typeof viewProbeSettingsOf>
  fog: ReturnType<NonNullable<WebgpuPagesRuntime['gpu']['reflection']>['settings']>
  fogRead: ReturnType<typeof rayFogReadOf>
  compressed: boolean
  pass?: GPURenderPassEncoder
}

/** What the scene view keeps between images (`createSceneVisualize`): the parameters' words and a
 *  uniform for each draw, the maps' uniform, the stand-ins for what the world lacks, the target and
 *  the trace of the draws through the scene's triangles and their words, the image's record, the
 *  labels and the rectangle of the draw being drawn, and the group of each draw. */
interface SceneKept {
  readonly params: Float32Array<ArrayBuffer>
  readonly words: Uint32Array<ArrayBuffer>
  readonly paramsBuffers: GPUBuffer[]
  readonly mapsBuffer: GPUBuffer
  readonly grid: GPUBuffer
  readonly table: StandIn
  readonly sky: StandIn
  readonly finals: Map<LightAtlasFormat, StandIn>
  readonly target: ReturnType<typeof createHardwareTarget>
  readonly hardware: ReturnType<typeof createSceneHardware>
  readonly hardwareWords: Uint32Array<ArrayBuffer>
  readonly hardwareFloats: Float32Array<ArrayBuffer>
  readonly maps: Float32Array<ArrayBuffer>
  readonly image: SceneImage
  readonly labels: SceneLabel[]
  readonly labelsHeld: HeldLabel[]
  readonly rect: HeldRect
  readonly groups: KeptGroup[]
}

/** The render pass the raster draws share, its one attachment rewritten at each image. */
const { target: sharedAttachment, descriptor: sharedPass } = loadedColourTarget(LABEL)

/** The uniform of draw number `draw`. */
const paramsBufferOf = (device: GPUDevice, kept: SceneKept, draw: number) =>
  (kept.paramsBuffers[draw] ??= uniformBuffer(
    device,
    `${LABEL} parameters ${draw}`,
    kept.params.byteLength,
  ))

/** What the image reads once for all its draws written into `kept.image`, the maps' uniform written
 *  and the stand-in of the light's final map made; none where the lighting is not there to read. */
function sceneImageOf(rt: WebgpuPagesRuntime, device: GPUDevice, kept: SceneKept) {
  const tone = visualizeTonemapBindings(rt)
  const deferred = rt.gpu.deferred
  const reflection = rt.gpu.reflection
  const lights = rt.lights.buffer
  if (!tone || !deferred || !reflection || !lights) return undefined
  const { image, maps, finals } = kept
  const source = probeSourceOf(rt)
  const light = source?.light ?? surfaceAtlasLightOf(rt, device)
  image.rt = rt
  image.tone = tone
  image.lights = lights
  image.source = source
  image.light = light
  surfaceHitReads(rt, device, image.reads, light)
  image.cache = image.view.sceneTraceProbeCache && !!source
  image.farSky = !!source?.skyKept
  image.settings = viewProbeSettingsOf(rt)
  image.fog = reflection.settings(rt.context, waterFrontOf(rt))
  image.fogRead = rayFogReadOf(rt.gpu, deferred.placeholders)
  image.compressed = !!rt.surfaceAtlas?.atlases?.compressed
  image.pass = undefined
  maps.fill(0, 0, 6)
  maps[6] = source?.resolution[0] ?? 1
  maps[7] = source?.resolution[2] ?? 1
  device.queue.writeBuffer(kept.mapsBuffer, 0, maps)
  if (!finals.has(light)) {
    const texture = standInTexture(device, `${LABEL} final`, light)
    finals.set(light, { texture, view: texture.createView() })
  }
  return image
}

/** The labels of draw `each`'s mode, at the foot of its tile `rect`, added to the image's. */
function tileLabels(kept: SceneKept, rect: TileRect, mode: number) {
  const lines = labelLinesOf(mode)
  const { labels, labelsHeld } = kept
  for (let line = 0; line < lines.length; line++) {
    const label = (labelsHeld[labels.length] ??= { text: '', x: 0, y: 0 })
    label.text = lines[line]!
    label.x = rect.x + 2 * OVERVIEW_TILE_MARGIN
    label.y = rect.y + rect.height - LABEL_FOOT + line * TEXT_LINE
    labels.push(label)
  }
}

/** Writes the parameters of the draw over `rect`, traced as far as `maxTrace` centimetres, into
 *  `kept`'s words, one by one. */
function writeTileParams(
  { params, words }: SceneKept,
  image: SceneImage,
  rect: TileRect,
  tiled: boolean,
  maxTrace: number,
) {
  const { size, settings, fog, view, cache, farSky, tone } = image
  params[0] = size[0]
  params[1] = size[1]
  params[2] = settings.values.viewProbeCacheReprojectionRadiusScale
  params[3] = fog.fogSkyDistance
  params[4] = clamp(view.sceneMinTrace, MIN_TRACE, 1000)
  params[5] = clamp(maxTrace, MIN_TRACE, MAX_TRACE)
  params[6] = params[7] = 0
  params[8] = rect.x
  params[9] = rect.y
  params[10] = rect.width
  params[11] = rect.height
  words[12] =
    (cache ? FLAG.cache : 0) |
    (view.sceneHiRes ? FLAG.hiRes : 0) |
    (farSky ? FLAG.sky : 0) |
    (fog.heightFog ? FLAG.fog : 0) |
    (tiled ? FLAG.tiled : 0)
  words[13] = view.sceneToneMap && tone.baked ? 1 : 0
  words[14] = words[15] = 0
}

/** The group draw number `at` of mode `mode` binds with the kernel `made`, made again only where
 *  what it names moved. */
function tileGroup(
  device: GPUDevice,
  kept: SceneKept,
  image: SceneImage,
  made: ReturnType<typeof kernelOf>,
  at: number,
  mode: number,
  feedback: boolean,
) {
  const { source, tone, reads, lights, fogRead, rt, light } = image
  const sky = skyLightReadOf(rt)
  const grid = source?.probes.uniform ?? kept.grid
  const table = source?.probes.table ?? kept.table.view
  const final = source?.final ?? kept.finals.get(light)!.view
  const skyMap = source?.sky ?? kept.sky.view
  const params = paramsBufferOf(device, kept, at)
  const held = (kept.groups[at] ??= { identity: createWebgpuBindIdentity() })
  const { next } = held.identity
  next[0] = made.layout
  next[1] = grid
  next[2] = table
  next[3] = params
  next[4] = kept.mapsBuffer
  next[5] = final
  next[6] = skyMap
  for (let k = 0; k < 4; k++) next[7 + k] = tone.resources[k]
  next[11] = sky
  next[12] = lights
  next[13] = fogRead
  surfaceHitNames(next, 14, reads.hit, reads.field)
  if (held.identity.moved())
    held.group = device.createBindGroup({
      layout: made.layout,
      entries: [
        { binding: B.grid, resource: { buffer: grid } },
        { binding: B.table, resource: table },
        { binding: B.params, resource: { buffer: params } },
        { binding: B.maps, resource: { buffer: kept.mapsBuffer } },
        { binding: B.final, resource: final },
        { binding: B.sky, resource: skyMap },
        ...tone.resources.map((resource, k) => ({ binding: B.tone + k, resource })),
        ...skyLightReadBindEntries(SCENE_VISUALIZE_SKY_LIGHT, sky),
        ...surfaceHitEntries(
          sceneVisualizeHit(mode, feedback, image.compressed),
          reads.field,
          reads.hit,
        ),
        { binding: SCENE_VISUALIZE_LIGHTS, resource: { buffer: lights } },
        ...rayFogBindEntries(SCENE_VISUALIZE_FOG, true, fogRead),
      ],
    })
  return held.group!
}

/** Rasters draw number `at` of mode `mode` over `rect` by the march of the field, in the render
 *  pass the draws share. */
function rasterTile(
  device: GPUDevice,
  kept: SceneKept,
  image: SceneImage,
  at: number,
  mode: number,
  rect: TileRect,
  tiled: boolean,
  reach: number,
) {
  const { view, encoder } = image
  const feedback = view.sceneSurfaceAtlasFeedback && VISUALIZE_LAST_USED_MODES.includes(mode)
  const made = kernelOf(device, sceneKernelKey(image.light, mode, feedback, image.compressed))
  const pipeline = made.draw.get()
  if (!pipeline) return
  writeTileParams(kept, image, rect, tiled, reach)
  device.queue.writeBuffer(paramsBufferOf(device, kept, at), 0, kept.params)
  if (!image.pass) {
    sharedAttachment.view = image.targetView
    image.pass = encoder.beginRenderPass(sharedPass)
    sharedAttachment.view = undefined as unknown as GPUTextureView
  }
  const { pass } = image
  pass.setViewport(rect.x, rect.y, rect.width, rect.height, 0, 1)
  pass.setScissorRect(rect.x, rect.y, rect.width, rect.height)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, tileGroup(device, kept, image, made, at, mode, feedback))
  pass.draw(3)
}

/** Ends the render pass the raster draws share, where one is begun: a compute draw cannot lie
 *  inside it, nor the image's end. */
function endShared(image: SceneImage) {
  image.pass?.end()
  image.pass = undefined
}

/** @internal The centimetres the draw of mode `mode` traces to: the reflection view as far as a reflection's ray goes
 *  (`reflectionMaxTraceDistance`, `ReflectionSettings.traceDistance`), so that it shows what such a ray meets — the march
 *  ends where the field's last clipmap does in any case —; every other mode as far as the view asks (`showTraceDistanceMax`). */
export const sceneReachOf = (
  mode: number,
  view: Pick<SceneImage['view'], 'sceneMaxTrace'>,
  image: Pick<SceneImage, 'fog'>,
) =>
  mode === VISUALIZE_MODE.reflectionView
    ? image.fog.traceDistance * CENTIMETRES_PER_METRE
    : view.sceneMaxTrace

/** Draws number `at` of the image, `each`: its labels, then the dedicated reflection rays, the
 *  trace through the scene's triangles or the march of the field. */
function drawSceneTile(
  device: GPUDevice,
  kept: SceneKept,
  image: SceneImage,
  each: VisualizeDraw,
  at: number,
) {
  const { rt, encoder, targetView, size, view } = image
  const rect = tileRectOf(size, each.tile, each.perRow, kept.rect)
  const tiled = each.tile >= 0
  tileLabels(kept, rect, each.mode)
  if (each.mode === VISUALIZE_MODE.dedicatedReflectionRays) {
    endShared(image)
    const { target, hardwareWords, hardwareFloats } = kept
    encodeDedicatedRays(
      rt,
      device,
      encoder,
      target,
      hardwareWords,
      hardwareFloats,
      targetView,
      size,
      view,
      at,
      rect,
      tiled,
    )
    return
  }
  if (!visualizeTracesScene(each.mode)) return
  const reach = sceneReachOf(each.mode, view, image)
  if (view.sceneHardware) {
    endShared(image)
    if (
      kept.hardware.encode(rt, encoder, targetView, size, view, at, each.mode, rect, tiled, reach)
    )
      return
  }
  rasterTile(device, kept, image, at, each.mode, rect, tiled, reach)
}

/** Draws the view over `targetView` (`size` display pixels), the tiles of the overview mode one after the other; the labels to write over it, none where it could not draw: the
 *  view's own list, rewritten at each image. */
function encodeSceneVisualize(
  device: GPUDevice,
  kept: SceneKept,
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  targetView: GPUTextureView,
  size: readonly [number, number],
  view: ProbeDebug,
): readonly SceneLabel[] {
  const { labels } = kept
  labels.length = 0
  const { image: held } = kept
  held.encoder = encoder
  held.targetView = targetView
  held.size = size
  held.view = view
  const image = sceneImageOf(rt, device, kept)
  if (!image) return labels
  const draws = visualizeDrawsOf(view.sceneMode)
  for (let at = 0; at < draws.length; at++) drawSceneTile(device, kept, image, draws[at]!, at)
  endShared(image)
  return labels
}

/** The pass that draws the scene seen from the camera, its parameters and the stand-ins for what the world lacks, kept between images. */
export function createSceneVisualize(device: GPUDevice) {
  const params = new Float32Array(SCENE_VISUALIZE_PARAM_WORDS)
  const mapsBuffer = uniformBuffer(device, `${LABEL} maps`, 48)
  const grid = standInBuffer(device, `${LABEL} levels`, BOUNCE_GRID_BYTES, GPUBufferUsage.UNIFORM)
  const tableTexture = standInTexture(device, `${LABEL} table`, 'rgba32float')
  const table = { texture: tableTexture, view: tableTexture.createView({ dimension: '2d-array' }) }
  const skyTexture = standInTexture(device, `${LABEL} sky`, 'r32float')
  const sky = { texture: skyTexture, view: skyTexture.createView() }
  // The draws through the scene's triangles (`hardware/`) and the dedicated reflection rays view write to a texture of their own, laid over the display.
  const target = createHardwareTarget(device)
  const hardwareWords = new Uint32Array(HARDWARE_PARAMS.words)
  const kept: SceneKept = {
    params,
    words: new Uint32Array(params.buffer),
    // A draw each of a tile of the overview: its own parameters.
    paramsBuffers: [],
    mapsBuffer,
    grid,
    table,
    sky,
    finals: new Map(),
    target,
    hardware: createSceneHardware(device, target),
    hardwareWords,
    hardwareFloats: new Float32Array(hardwareWords.buffer),
    maps: new Float32Array(12),
    image: { reads: {} } as SceneImage,
    labels: [],
    labelsHeld: [],
    rect: { x: 0, y: 0, width: 0, height: 0 },
    groups: [],
  }
  return {
    /** Draws the view over `targetView` (`encodeSceneVisualize`); the labels to write over it. */
    encode: (
      rt: WebgpuPagesRuntime,
      encoder: GPUCommandEncoder,
      targetView: GPUTextureView,
      size: readonly [number, number],
      view: ProbeDebug,
    ) => encodeSceneVisualize(device, kept, rt, encoder, targetView, size, view),
    /** Gives back what the view holds, each buffer and texture retired on `on` — the device the
     *  owner holds now — with the image that may still name it, destroyed at once where it holds
     *  none: its trace's and its target's, its uniforms and its stand-ins, made with the view and
     *  by its draws. */
    dispose(on: GPUDevice | undefined) {
      kept.hardware.dispose(on)
      target.dispose(on)
      for (const buffer of kept.paramsBuffers) retireOrDestroy(on, buffer)
      kept.paramsBuffers.length = 0
      retireOrDestroy(on, mapsBuffer)
      retireOrDestroy(on, grid)
      retireOrDestroy(on, table.texture)
      retireOrDestroy(on, sky.texture)
      for (const { texture } of kept.finals.values()) retireOrDestroy(on, texture)
      kept.finals.clear()
      kept.groups.length = 0
    },
  }
}

/** The pass that draws the scene seen from the camera (`createSceneVisualize`). */
export type SceneVisualize = ReturnType<typeof createSceneVisualize>
