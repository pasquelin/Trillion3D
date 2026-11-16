import { hasFloat32Filterable } from '../../../gpu/core/float32Filterable.ts'
import { CENTIMETRES_PER_METRE } from '../../../../../sdk-core/src/page/format.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { standInBuffer, standInTexture } from '../../../gpu/core/standIns.ts'
import { computeBufferEntry, computeTextureEntry } from '../../../gpu/core/computeBindings.ts'
import { lightAtlasSampleType, type LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { oncePerDeviceKey } from '../../../gpu/core/oncePerDevice.ts'
import { preparedPipeline } from '../../deferred/fullscreen.ts'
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
import { screenProbeSettingsOf } from '../../bounce/screen/settingsOf.ts'
import { surfaceHitEntries, surfaceHitLayoutEntries } from '../hitWgsl.ts'
import { surfaceHitReads } from '../frame.ts'
import { surfaceCacheLightOf } from '../light.ts'
import { probeSourceOf } from './radianceProbes.ts'
import type { ProbeDebug } from './probeTables.ts'
import { visualizeTonemapBindings } from './visualizeTonemap.ts'
import {
  SCENE_VISUALIZE_BINDINGS as B,
  SCENE_VISUALIZE_FLAG as FLAG,
  SCENE_VISUALIZE_FOG,
  SCENE_VISUALIZE_LIGHTS,
  SCENE_VISUALIZE_PARAM_WORDS,
  SCENE_VISUALIZE_SKY_LIGHT,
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
  type TileRect,
} from '../visualizeModes.ts'
import { TEXT_LINE } from '../../../diagnostic/see/textOverlay.ts'
import { encodeDedicatedRays } from './hardware/dedicatedRays.ts'
import { createSceneHardware } from './hardware/hardware.ts'
import { HARDWARE_PARAMS } from './hardware/layout.ts'
import { createHardwareTarget } from './hardware/target.ts'

/**
 * THE SCENE SEEN FROM THE CAMERA (`scene-visualization`, `sceneVisualizeWgsl.ts`): one full-screen draw over the display image, every pixel its own ray. The world's probes it
 * reads past the near trace are those the sphere view draws (`probeSourceOf`); where the world has none, or the view does not ask for them, a stand-in is bound and the trace
 * runs the whole distance.
 */

const LABEL = 'Trillion3D debug scene visualization'
/** The stage the draw reads in. */
const FRAGMENT = 2
/** The shortest trace the view asks for, in centimetres, and the least a trace may start at. */
const MIN_TRACE = 0.01
/** The farthest the trace of the reference goes, half of the world's size. */
const MAX_TRACE = 1048576

/** The bind group layout and pipeline for a device, the format the light is stored in, the scene view's mode and whether the draw writes the cache's feedback. */
const kernelOf = oncePerDeviceKey((device: GPUDevice, key: string) => {
  const [light, mode, feedback, compressed] = key.split('|') as [
    LightAtlasFormat,
    string,
    string,
    string,
  ]
  return makeKernel(device, light, Number(mode), feedback === 'true', compressed === 'true')
})
const kernel = (
  device: GPUDevice,
  light: LightAtlasFormat,
  mode: number,
  feedback: boolean,
  compressed: boolean,
) => kernelOf(device, `${light}|${mode}|${feedback}|${compressed}`)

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

/** The pixels the label sits from the foot of its tile. */
const LABEL_FOOT = 20

/** A stand-in texture and the view the draws bind of it, given back with the scene view. */
interface StandIn {
  readonly texture: GPUTexture
  readonly view: GPUTextureView
}

/** What the scene view keeps between images (`createSceneVisualize`): the parameters' words and a
 *  uniform for each draw, the maps' uniform, the stand-ins for what the world lacks, the target and
 *  the trace of the draws through the scene's triangles, and their words. */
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
  readonly maps: Float32Array<ArrayBuffer>
}

/** What an image of the scene view reads once for all its draws (`sceneImageOf`), and the render
 *  pass the draws share, begun by the first that rasters and ended by a compute draw. */
interface SceneImage {
  readonly rt: WebgpuPagesRuntime
  readonly encoder: GPUCommandEncoder
  readonly targetView: GPUTextureView
  readonly size: readonly [number, number]
  readonly view: ProbeDebug
  readonly tone: NonNullable<ReturnType<typeof visualizeTonemapBindings>>
  readonly lights: GPUBuffer
  readonly source: ReturnType<typeof probeSourceOf>
  readonly light: LightAtlasFormat
  readonly reads: ReturnType<typeof surfaceHitReads>
  readonly cache: boolean
  readonly farSky: boolean
  readonly settings: ReturnType<typeof screenProbeSettingsOf>
  readonly fog: ReturnType<NonNullable<WebgpuPagesRuntime['gpu']['reflection']>['settings']>
  readonly fogRead: ReturnType<typeof rayFogReadOf>
  readonly compressed: boolean
  readonly labels: SceneLabel[]
  pass?: GPURenderPassEncoder
}

/** One draw of the image: the mode, the tile of the overview it fills (-1 the whole view) and the
 *  tiles a row holds (`visualizeDrawsOf`). */
type SceneDraw = ReturnType<typeof visualizeDrawsOf>[number]

/** The uniform of draw number `draw`. */
const paramsBufferOf = (device: GPUDevice, kept: SceneKept, draw: number) =>
  (kept.paramsBuffers[draw] ??= device.createBuffer({
    label: `${LABEL} parameters ${draw}`,
    size: kept.params.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  }))

/** What the image reads once for all its draws, the maps' uniform written and the stand-in of the
 *  light's final map made; none where the lighting is not there to read. */
function sceneImageOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  kept: SceneKept,
  image: Pick<SceneImage, 'encoder' | 'targetView' | 'size' | 'view' | 'labels'>,
): SceneImage | undefined {
  const tone = visualizeTonemapBindings(rt)
  const deferred = rt.gpu.deferred
  const reflection = rt.gpu.reflection
  const lights = rt.lights.buffer
  if (!tone || !deferred || !reflection || !lights) return undefined
  const source = probeSourceOf(rt)
  const light = source?.light ?? surfaceCacheLightOf(rt, device)
  const reads = surfaceHitReads(rt, device, undefined, light)
  const cache = image.view.sceneTraceRadianceCache && !!source
  const farSky = !!source?.skyKept
  const settings = screenProbeSettingsOf(rt)
  const fog = reflection.settings(rt.context, waterFrontOf(rt))
  const fogRead = rayFogReadOf(rt.gpu, deferred.placeholders)
  const { maps, finals } = kept
  maps.set([0, 0, 0, 0, 0, 0, source?.resolution[0] ?? 1, source?.resolution[2] ?? 1], 0)
  device.queue.writeBuffer(kept.mapsBuffer, 0, maps)
  if (!finals.has(light)) {
    const texture = standInTexture(device, `${LABEL} final`, light)
    finals.set(light, { texture, view: texture.createView() })
  }
  const compressed = !!rt.surfaceCache?.atlases?.compressed
  return {
    ...image,
    rt,
    tone,
    lights,
    source,
    light,
    reads,
    cache,
    farSky,
    settings,
    fog,
    fogRead,
    compressed,
  }
}

/** The labels of draw `each`'s mode, at the foot of its tile `rect`. */
function tileLabels(labels: SceneLabel[], rect: TileRect, mode: number) {
  const label = visualizeLabelOf(mode)
  if (label)
    label.split('\n').forEach((text, line) =>
      labels.push({
        text,
        x: rect.x + 2 * OVERVIEW_TILE_MARGIN,
        y: rect.y + rect.height - LABEL_FOOT + line * TEXT_LINE,
      }),
    )
}

/** Writes the parameters of the draw over `rect`, traced as far as `maxTrace` centimetres, into
 *  `kept`'s words. */
function writeTileParams(
  { params, words }: SceneKept,
  image: SceneImage,
  rect: TileRect,
  tiled: boolean,
  maxTrace: number,
) {
  const { size, settings, fog, view, cache, farSky, tone } = image
  params.set(
    [
      size[0],
      size[1],
      settings.values.screenProbeRadianceCacheReprojectionRadiusScale,
      fog.fogSkyDistance,
      clamp(view.sceneMinTrace, MIN_TRACE, 1000),
      clamp(maxTrace, MIN_TRACE, MAX_TRACE),
      0,
      0,
      rect.x,
      rect.y,
      rect.width,
      rect.height,
    ],
    0,
  )
  words.set(
    [
      (cache ? FLAG.cache : 0) |
        (view.sceneHiRes ? FLAG.hiRes : 0) |
        (farSky ? FLAG.sky : 0) |
        (fog.heightFog ? FLAG.fog : 0) |
        (tiled ? FLAG.tiled : 0),
      view.sceneToneMap && tone.baked ? 1 : 0,
      0,
      0,
    ],
    12,
  )
}

/** The group draw number `at` of mode `mode` binds with the kernel `made`. */
function tileGroup(
  device: GPUDevice,
  kept: SceneKept,
  image: SceneImage,
  made: ReturnType<typeof kernel>,
  at: number,
  hit: ReturnType<typeof sceneVisualizeHit>,
) {
  const { source, tone, reads, lights, fogRead, rt, light } = image
  return device.createBindGroup({
    layout: made.layout,
    entries: [
      { binding: B.grid, resource: { buffer: source?.probes.uniform ?? kept.grid } },
      { binding: B.table, resource: source?.probes.table ?? kept.table.view },
      { binding: B.params, resource: { buffer: paramsBufferOf(device, kept, at) } },
      { binding: B.maps, resource: { buffer: kept.mapsBuffer } },
      { binding: B.final, resource: source?.final ?? kept.finals.get(light)!.view },
      { binding: B.sky, resource: source?.sky ?? kept.sky.view },
      ...tone.resources.map((resource, k) => ({ binding: B.tone + k, resource })),
      ...skyLightReadBindEntries(SCENE_VISUALIZE_SKY_LIGHT, skyLightReadOf(rt)),
      ...surfaceHitEntries(hit, reads.field, reads.hit),
      { binding: SCENE_VISUALIZE_LIGHTS, resource: { buffer: lights } },
      ...rayFogBindEntries(SCENE_VISUALIZE_FOG, true, fogRead),
    ],
  })
}

/** Rasters draw number `at` of mode `mode` over `rect` by the march of the field, in the render
 *  pass the draws share. */
function rasterTile(
  device: GPUDevice,
  kept: SceneKept,
  image: SceneImage,
  draw: { at: number; mode: number; rect: TileRect; tiled: boolean; reach: number },
) {
  const { at, mode, rect } = draw
  const { view, encoder } = image
  const feedback = view.sceneSurfaceCacheFeedback && VISUALIZE_LAST_USED_MODES.includes(mode)
  const made = kernel(device, image.light, mode, feedback, image.compressed)
  const pipeline = made.draw.get()
  if (!pipeline) return
  writeTileParams(kept, image, rect, draw.tiled, draw.reach)
  device.queue.writeBuffer(paramsBufferOf(device, kept, at), 0, kept.params)
  const pass = (image.pass ??= encoder.beginRenderPass({
    label: LABEL,
    colorAttachments: [{ view: image.targetView, loadOp: 'load', storeOp: 'store' }],
  }))
  pass.setViewport(rect.x, rect.y, rect.width, rect.height, 0, 1)
  pass.setScissorRect(rect.x, rect.y, rect.width, rect.height)
  pass.setPipeline(pipeline)
  const hit = sceneVisualizeHit(mode, feedback, image.compressed)
  pass.setBindGroup(0, tileGroup(device, kept, image, made, at, hit))
  pass.draw(3)
}

/** Draws number `at` of the image, `each`: its labels, then the dedicated reflection rays, the
 *  trace through the scene's triangles or the march of the field. */
function drawSceneTile(
  device: GPUDevice,
  kept: SceneKept,
  image: SceneImage,
  each: SceneDraw,
  at: number,
) {
  const { rt, encoder, targetView, size, view } = image
  const rect = tileRectOf(size, each.tile, each.perRow)
  const tiled = each.tile >= 0
  tileLabels(image.labels, rect, each.mode)
  if (each.mode === VISUALIZE_MODE.dedicatedReflectionRays) {
    // A compute draw cannot lie inside the render pass the others share.
    image.pass?.end()
    image.pass = undefined
    const { target, hardwareWords } = kept
    encodeDedicatedRays(
      rt,
      device,
      encoder,
      target,
      hardwareWords,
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
  // The reflection view traces as far as the reflections do.
  const reach =
    each.mode === VISUALIZE_MODE.reflectionView
      ? image.settings.values.screenProbeMaxTraceDistance * CENTIMETRES_PER_METRE
      : view.sceneMaxTrace
  if (view.sceneHardware) {
    image.pass?.end()
    image.pass = undefined
    if (
      kept.hardware.encode(rt, encoder, targetView, size, view, at, each.mode, rect, tiled, reach)
    )
      return
  }
  rasterTile(device, kept, image, { at, mode: each.mode, rect, tiled, reach })
}

/** Draws the view over `targetView` (`size` display pixels), the tiles of the overview mode one after the other; the labels to write over it, none where it could not draw. */
function encodeSceneVisualize(
  device: GPUDevice,
  kept: SceneKept,
  rt: WebgpuPagesRuntime,
  shown: Pick<SceneImage, 'encoder' | 'targetView' | 'size' | 'view'>,
): SceneLabel[] {
  const labels: SceneLabel[] = []
  const image = sceneImageOf(rt, device, kept, { ...shown, labels })
  if (!image) return labels
  const draws = visualizeDrawsOf(shown.view.sceneMode)
  draws.forEach((each, at) => drawSceneTile(device, kept, image, each, at))
  image.pass?.end()
  return labels
}

/** The pass that draws the scene seen from the camera, its parameters and the stand-ins for what the world lacks, kept between images. */
export function createSceneVisualize(device: GPUDevice) {
  const params = new Float32Array(SCENE_VISUALIZE_PARAM_WORDS)
  const mapsBuffer = device.createBuffer({
    label: `${LABEL} maps`,
    size: 48,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const grid = standInBuffer(device, `${LABEL} levels`, BOUNCE_GRID_BYTES, GPUBufferUsage.UNIFORM)
  const tableTexture = standInTexture(device, `${LABEL} table`, 'rgba32float')
  const table = { texture: tableTexture, view: tableTexture.createView({ dimension: '2d-array' }) }
  const skyTexture = standInTexture(device, `${LABEL} sky`, 'r32float')
  const sky = { texture: skyTexture, view: skyTexture.createView() }
  // The draws through the scene's triangles (`hardware/`) and the dedicated reflection rays view write to a texture of their own, laid over the display.
  const target = createHardwareTarget(device)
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
    hardwareWords: new Uint32Array(HARDWARE_PARAMS.words),
    maps: new Float32Array(12),
  }
  return {
    /** Draws the view over `targetView` (`encodeSceneVisualize`); the labels to write over it. */
    encode: (
      rt: WebgpuPagesRuntime,
      encoder: GPUCommandEncoder,
      targetView: GPUTextureView,
      size: readonly [number, number],
      view: ProbeDebug,
    ): SceneLabel[] => encodeSceneVisualize(device, kept, rt, { encoder, targetView, size, view }),
    dispose() {
      kept.hardware.dispose()
      target.dispose()
      for (const buffer of kept.paramsBuffers) buffer.destroy()
      mapsBuffer.destroy()
      grid.destroy()
      // The stand-ins for what the world lacks, made with the view and by its draws.
      table.texture.destroy()
      sky.texture.destroy()
      for (const { texture } of kept.finals.values()) texture.destroy()
      kept.finals.clear()
    },
  }
}

/** The pass that draws the scene seen from the camera (`createSceneVisualize`). */
export type SceneVisualize = ReturnType<typeof createSceneVisualize>
