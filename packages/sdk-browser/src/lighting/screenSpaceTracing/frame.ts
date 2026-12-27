import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { madeBytesOf } from '../../gpu/core/textureBytes.ts'
import { dispatchOn } from '../../gpu/core/computeStages.ts'
import { groupFor, type GroupCache } from '../../gpu/bind/cachedGroup.ts'
import { loadOnlyUsage } from '../../gpu/core/loadOnlyTarget.ts'
import { hizDepthBindEntries } from '../../visibility/hiz/gpu/pyramidTexture.ts'
import type { HizDepth } from '../../visibility/hiz/gpu/types.ts'
import type { ScreenReflectionQuality } from '../../../../sdk-core/src/contracts/screenSpaceTracingOptions.ts'
import {
  REDUCED_COLOR_MIPS,
  SCREEN_SPACE_GROUP_SIDE,
  SCREEN_SPACE_GROUP_THREADS,
  tileMaskBytes,
  reducedColorSize,
  screenGiConfig,
} from './screenSpaceQuality.ts'
import { SCREEN_SPACE_BINDINGS as B } from './rayCastWgsl.ts'
import { PREV_FRAME_BINDINGS } from './prevFrameWgsl.ts'
import { HALF_RES_BINDINGS } from './halfResWgsl.ts'
import { COMPOSE_INPUT_BINDING } from './composeWgsl.ts'
import { skyLightReadBindEntries, type SkyLightReadSet } from '../../modules/sky/read/engine.ts'
import { REFLECTION_SKY_LIGHT } from '../rays/view/viewLayout.ts'
import { TEMPORAL_HISTORY_BINDING } from './temporalWgsl.ts'
import { SCREEN_SPACE_VIEW_BYTES } from './screenSpaceView.ts'
import {
  SCREEN_REFLECTION_STENCIL_FORMAT,
  SCREEN_REFLECTION_STENCIL_REFERENCE,
  prevFrameReductionPipelines,
  screenDiffusePipeline,
  screenReflectionPipelines,
  screenHalfResPipeline,
  screenReflectionComposePipeline,
  screenReflectionTemporalPipeline,
  screenReflectionTilePipelines,
  screenSpaceLayouts,
} from './pipelines.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'
import { programStarted, type LandingGate } from '../deferred/compileLedger.ts'

const HDR = 'rgba16float' as const

/** The words of the tile buffer of arguments: the indirect draw's four, then the dispatch's three. */
const SCREEN_REFLECTION_TILE_ARGUMENT_WORDS = 7

/** What a pass of the screen-space traces reads of the frame: the view (ScreenSpaceView), the depth pyramid, the surface's targets, the
 *  vectors of the image, and the sampler of the image held. The image held (color) is the pass's own. */
export interface ScreenSpaceInputs {
  view: GPUBuffer
  depth: HizDepth
  normals: GPUTextureView
  flags: GPUTextureView
  lobes: GPUTextureView
  vectors: GPUTextureView
  sampler: GPUSampler
}

const makeTexture = (
  device: GPUDevice,
  label: string,
  w: number,
  h: number,
  format: GPUTextureFormat,
  usage: number,
  mips = 1,
) => device.createTexture({ label, size: [w, h], format, usage, mipLevelCount: mips })

/** The indirect light's targets: the last image's reduced chain, the light and its occlusion. */
const createIndirectTargets = (device: GPUDevice, width: number, height: number, ratio: 1 | 2) => {
  const [reducedWidth, reducedHeight] = reducedColorSize(width, height)
  const reduced = makeTexture(
    device,
    'Trillion3D screen space reduced colour',
    reducedWidth,
    reducedHeight,
    HDR,
    loadOnlyUsage(),
    REDUCED_COLOR_MIPS,
  )
  const diffuseSize = [ceilDiv(width, ratio), ceilDiv(height, ratio)] as const
  const levels = Array.from({ length: REDUCED_COLOR_MIPS }, (_, mip) =>
    reduced.createView({ baseMipLevel: mip, mipLevelCount: 1, dimension: '2d' }),
  )
  const diffuse = makeTexture(
    device,
    'Trillion3D screen diffuse light',
    diffuseSize[0],
    diffuseSize[1],
    HDR,
    loadOnlyUsage(),
  )
  const occlusion = makeTexture(
    device,
    'Trillion3D screen diffuse occlusion',
    diffuseSize[0],
    diffuseSize[1],
    'r32float',
    loadOnlyUsage(),
  )
  return {
    reduced,
    reducedView: reduced.createView(),
    levels,
    diffuse,
    diffuseView: diffuse.createView(),
    occlusion,
    occlusionView: occlusion.createView(),
  }
}

/** The confusion the denoiser spreads the reflections with (how far the closest ray went). */
const createConfusionTarget = (device: GPUDevice, width: number, height: number) => {
  const made = makeTexture(
    device,
    'Trillion3D screen reflection confusion',
    width,
    height,
    'r32float',
    loadOnlyUsage() | GPUTextureUsage.RENDER_ATTACHMENT,
  )
  return { texture: made, view: made.createView() }
}

/** The tile mask, the draw and dispatch arguments and the list of the tiles that trace. */
const createReflectionTileBuffers = (device: GPUDevice, tilesAcross: number, tilesDown: number) => {
  const buffer = (label: string, size: number, usage: number) =>
    device.createBuffer({ label, size, usage: usage | GPUBufferUsage.COPY_DST })
  return {
    tileMask: buffer(
      'Trillion3D screen reflection tile mask',
      tileMaskBytes(tilesAcross * tilesDown),
      GPUBufferUsage.STORAGE,
    ),
    tileArguments: buffer(
      'Trillion3D screen reflection tile arguments',
      4 * SCREEN_REFLECTION_TILE_ARGUMENT_WORDS,
      GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT,
    ),
    tileList: buffer(
      'Trillion3D screen reflection tile list',
      4 * Math.max(1, tilesAcross * tilesDown),
      GPUBufferUsage.STORAGE,
    ),
  }
}

/** The reflections' textures: the half-resolution colour, the reflections, their two histories and, where asked, the stencil. */
const createReflectionTextures = (
  device: GPUDevice,
  width: number,
  height: number,
  withStencil: boolean,
) => {
  const texture = (label: string, w: number, h: number, format: GPUTextureFormat, usage: number) =>
    makeTexture(device, label, w, h, format, usage)
  const halfRes = texture(
    'Trillion3D screen space half resolution colour',
    Math.max(1, ceilDiv(width, 2)),
    Math.max(1, ceilDiv(height, 2)),
    HDR,
    loadOnlyUsage(),
  )
  const reflection = texture(
    'Trillion3D screen reflections',
    width,
    height,
    HDR,
    loadOnlyUsage() | GPUTextureUsage.RENDER_ATTACHMENT,
  )
  const history = [0, 1].map((turn) =>
    texture(`Trillion3D screen reflection history ${turn}`, width, height, HDR, loadOnlyUsage()),
  )
  const stencil = withStencil
    ? texture(
        'Trillion3D screen reflections stencil',
        width,
        height,
        SCREEN_REFLECTION_STENCIL_FORMAT,
        GPUTextureUsage.RENDER_ATTACHMENT,
      )
    : undefined
  return { halfRes, reflection, history, stencil }
}

/** The targets of the screen-space traces for an image of width × height, ratio (1 or 2) pixels per texel of the indirect light. */
export function createScreenSpaceTargets(
  device: GPUDevice,
  width: number,
  height: number,
  ratio: 1 | 2,
  withStencil: boolean,
) {
  const tilesAcross = ceilDiv(width, SCREEN_SPACE_GROUP_SIDE)
  const tilesDown = ceilDiv(height, SCREEN_SPACE_GROUP_SIDE)
  const groups: GroupCache['groups'] = new Map()
  /** The indirect light's targets, made at the first ask. */
  let indirect: ReturnType<typeof createIndirectTargets> | undefined
  const indirectTargets = () => (indirect ??= createIndirectTargets(device, width, height, ratio))
  /** The confusion target, made at the first ask. */
  let confusion: ReturnType<typeof createConfusionTarget> | undefined
  const confusionTarget = () => (confusion ??= createConfusionTarget(device, width, height))
  const { halfRes, reflection, history, stencil } = createReflectionTextures(
    device,
    width,
    height,
    withStencil,
  )
  const tiles = createReflectionTileBuffers(device, tilesAcross, tilesDown)
  return {
    width,
    height,
    ratio,
    reflection,
    reflectionView: reflection.createView(),
    stencilView: stencil?.createView(),
    halfRes,
    halfResView: halfRes.createView(),
    confusionTarget,
    indirectTargets,
    reducedLevel: (mip: number) => indirectTargets().levels[mip],
    groups,
    history,
    historyViews: history.map((t) => t.createView()),
    tilesAcross,
    tilesDown,
    ...tiles,
    /** The bytes its textures and tile buffers hold, the indirect light's and the confusion's as made:
     *  what a retire of them declares. */
    get bytes() {
      const made: (GPUTexture | GPUBuffer)[] = [reflection, halfRes, ...history]
      if (stencil) made.push(stencil)
      if (confusion) made.push(confusion.texture)
      if (indirect) made.push(indirect.reduced, indirect.diffuse, indirect.occlusion)
      made.push(tiles.tileMask, tiles.tileArguments, tiles.tileList)
      return madeBytesOf(made)
    },
    destroy() {
      for (const t of [reflection, halfRes, stencil, ...history]) t?.destroy()
      confusion?.texture.destroy()
      indirect?.reduced.destroy()
      indirect?.diffuse.destroy()
      indirect?.occlusion.destroy()
      tiles.tileMask.destroy()
      tiles.tileArguments.destroy()
      tiles.tileList.destroy()
    },
  }
}
export type ScreenSpaceTargets = ReturnType<typeof createScreenSpaceTargets>

/** The uniform buffer of a view. */
export const createScreenSpaceViewBuffer = (device: GPUDevice) =>
  uniformBuffer(device, 'Trillion3D screen space view', SCREEN_SPACE_VIEW_BYTES)

/** The entries of a pass's group that are the inputs (inputEntries), color the image its rays read. */
export const inputGroupEntries = (
  inputs: ScreenSpaceInputs,
  color: GPUTextureView,
): GPUBindGroupEntry[] => [
  { binding: B.view, resource: { buffer: inputs.view } },
  ...hizDepthBindEntries(B.hiz, inputs.depth),
  { binding: B.normals, resource: inputs.normals },
  { binding: B.flags, resource: inputs.flags },
  { binding: B.lobes, resource: inputs.lobes },
  { binding: B.color, resource: color },
  { binding: B.colorSampler, resource: inputs.sampler },
  { binding: B.vectors, resource: inputs.vectors },
]

/** What a pass's group depends on besides its own outputs: the inputs and the image its rays read. */
export const inputDeps = (inputs: ScreenSpaceInputs, color: GPUTextureView) =>
  inputDepsInto([], inputs, color)

/** `inputDeps` written over `out` in place, cut to its count — a list its caller holds from image to
 *  image: emptied by `length = 0`, it gave its store back and the next write made one —, and returned. */
export function inputDepsInto(out: unknown[], inputs: ScreenSpaceInputs, color: GPUTextureView) {
  let n = 0
  out[n++] = inputs.view
  const { resources } = inputs.depth
  for (let at = 0; at < resources.length; at++) out[n++] = resources[at]
  out[n++] = inputs.normals
  out[n++] = inputs.flags
  out[n++] = inputs.lobes
  out[n++] = inputs.vectors
  out[n++] = inputs.sampler
  out[n++] = color
  if (out.length !== n) out.length = n
  return out
}

/**
 * THE LAST LIT IMAGE REDUCED (two compute passes; reduceFirst over the view's pixels, reduceLower over every eighth): previous is
 * the image held and previousDepth the depth it kept; the chain lands in targets.reduced. The lit image and the depth each take turns
 * between two textures, one an image: `turn` keeps a group for each. Nothing while a stage is compiling.
 */
export function encodeReducedColor(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  targets: ScreenSpaceTargets,
  inputs: ScreenSpaceInputs,
  previous: GPUTextureView,
  previousDepth: GPUTextureView,
  turn: number,
) {
  const stages = prevFrameReductionPipelines(device)
  const layouts = screenSpaceLayouts(device)
  const first = groupFor(
    device,
    targets,
    `reduceFirst${turn % 2}`,
    layouts.reduceFirst,
    [...inputDeps(inputs, previous), previousDepth],
    () => [
      ...inputGroupEntries(inputs, previous),
      { binding: PREV_FRAME_BINDINGS.prevDepth, resource: previousDepth },
      { binding: B.out, resource: targets.reducedLevel(0) },
      { binding: B.outSecond, resource: targets.reducedLevel(1) },
    ],
  )
  const lower = groupFor(
    device,
    targets,
    `reduceLower${turn % 2}`,
    layouts.reduceLower,
    inputDeps(inputs, previous),
    () => [
      ...inputGroupEntries(inputs, previous),
      { binding: PREV_FRAME_BINDINGS.higher, resource: targets.reducedLevel(1) },
      { binding: B.out, resource: targets.reducedLevel(2) },
      { binding: B.outSecond, resource: targets.reducedLevel(3) },
      { binding: PREV_FRAME_BINDINGS.outThird, resource: targets.reducedLevel(4) },
    ],
  )
  const pass = encoder.beginComputePass({ label: 'Trillion3D screen space reduction' })
  dispatchOn(
    pass,
    stages.first,
    first,
    ceilDiv(targets.width, SCREEN_SPACE_GROUP_SIDE),
    ceilDiv(targets.height, SCREEN_SPACE_GROUP_SIDE),
  )
  pass.end()
  const second = encoder.beginComputePass({ label: 'Trillion3D screen space reduction lower' })
  const divisor = SCREEN_SPACE_GROUP_THREADS
  dispatchOn(
    second,
    stages.lower,
    lower,
    ceilDiv(targets.width, divisor),
    ceilDiv(targets.height, divisor),
  )
  second.end()
}

/** The indirect diffuse light (one compute pass) at the quality level, its rays reading the reduced chain: the light in targets.diffuse,
 *  the occlusion in targets.occlusion. */
export function encodeScreenDiffuse(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  targets: ScreenSpaceTargets,
  inputs: ScreenSpaceInputs,
  level: number,
) {
  const { tileX, tileY } = screenGiConfig(level)
  const group = groupFor(
    device,
    targets,
    'diffuse',
    screenSpaceLayouts(device).diffuse,
    inputDeps(inputs, targets.indirectTargets().reducedView),
    () => [
      ...inputGroupEntries(inputs, targets.indirectTargets().reducedView),
      { binding: B.out, resource: targets.indirectTargets().diffuseView },
      { binding: B.outSecond, resource: targets.indirectTargets().occlusionView },
    ],
  )
  const pass = encoder.beginComputePass({ label: 'Trillion3D screen space diffuse' })
  dispatchOn(
    pass,
    screenDiffusePipeline(device, level),
    group,
    ceilDiv(ceilDiv(targets.width, targets.ratio), tileX),
    ceilDiv(ceilDiv(targets.height, targets.ratio), tileY),
  )
  pass.end()
}

/** How the reflections run: their level, whether they run over the tiles (tiles, with the tiles tinted when show), behind a stencil
 *  (stencil) or as a compute pass (compute). The tiles come first, then the stencil: a compute pass runs where neither is asked. */
export interface ScreenReflectionPlan {
  quality: ScreenReflectionQuality
  tiles: boolean
  show: boolean
  stencil: boolean
  compute: boolean
  /** Whether the trace also writes how far its rays went (`targets.confusionTarget()`), for the denoiser. */
  denoise: boolean
}

/** What the passes of the reflections share: the device and encoder, the targets and inputs, the image the rays read, the plan and the inputs' dependencies. */
interface ReflectionPassContext {
  device: GPUDevice
  encoder: GPUCommandEncoder
  targets: ScreenSpaceTargets
  inputs: ScreenSpaceInputs
  color: GPUTextureView
  plan: ScreenReflectionPlan
  deps: readonly unknown[]
}

/** The tile lists: a clear of the mask and of the arguments, the mark pass, the list pass. */
function encodeReflectionTiles(c: ReflectionPassContext) {
  const { device, encoder, targets, inputs, color } = c
  const stages = screenReflectionTilePipelines(device)
  encoder.clearBuffer(targets.tileMask)
  encoder.clearBuffer(targets.tileArguments)
  const tileGroup = groupFor(
    device,
    targets,
    'tiles',
    screenSpaceLayouts(device).tiles,
    c.deps,
    () => [
      ...inputGroupEntries(inputs, color),
      { binding: B.out, resource: { buffer: targets.tileMask } },
      { binding: B.outSecond, resource: { buffer: targets.tileArguments } },
      { binding: B.list, resource: { buffer: targets.tileList } },
    ],
  )
  const pass = encoder.beginComputePass({ label: 'Trillion3D screen reflection tiles' })
  dispatchOn(pass, stages.mark, tileGroup, targets.tilesAcross, targets.tilesDown)
  pass.end()
  const lists = encoder.beginComputePass({ label: 'Trillion3D screen reflection tile lists' })
  dispatchOn(
    lists,
    stages.list,
    tileGroup,
    ceilDiv(targets.tilesAcross, SCREEN_SPACE_GROUP_SIDE),
    ceilDiv(targets.tilesDown, SCREEN_SPACE_GROUP_SIDE),
  )
  lists.end()
}

/** The depth-stencil attachment of a pass over the stencil (undefined where there is none). */
const stencilAttachment = (stencilView: GPUTextureView | undefined, load: GPULoadOp) =>
  stencilView && {
    depthStencilAttachment: {
      view: stencilView,
      stencilClearValue: 0,
      stencilLoadOp: load,
      stencilStoreOp: 'store' as const,
    },
  }

/** The draw pipeline of the reflections: over the tiles (shown or not), or over the whole view, behind the stencil or not. */
const reflectionDraw = (
  pipelines: ReturnType<typeof screenReflectionPipelines>,
  tiled: boolean,
  shown: boolean,
  stenciled: boolean,
) =>
  tiled
    ? shown
      ? pipelines.tiledShown
      : pipelines.tiled
    : stenciled
      ? pipelines.fullscreenStenciled
      : pipelines.fullscreen

/**
 * Whether every program the screen reflections of `plan` bind is compiled — the trace (its compute stage, or its draw and the stencil it
 * marks first), the tiles' stages, the half-resolution copy (`halfRes`), the temporal filter (`temporal`) and the composition. While one
 * is not, each is started, the session's first image's included, no frame held, and its landing tells `gate` (`programStarted`): no image
 * waits for the reflections (#1677); the view is drawn without them meanwhile, as the image before any lit one held. Every one is started
 * at each call, not the first missing alone, so they compile together. The denoiser's stages are its own (`encodeDenoise`).
 */
export function screenReflectionProgramsStarted(
  device: GPUDevice,
  gate: LandingGate,
  plan: ScreenReflectionPlan,
  halfRes: boolean,
  temporal: boolean,
) {
  const pipelines = screenReflectionPipelines(device, plan.quality, plan.denoise)
  let ready = programStarted(device, screenReflectionComposePipeline(device), gate)
  if (halfRes) ready = programStarted(device, screenHalfResPipeline(device), gate) && ready
  if (temporal)
    ready = programStarted(device, screenReflectionTemporalPipeline(device), gate) && ready
  if (plan.tiles) {
    const tiles = screenReflectionTilePipelines(device)
    ready = programStarted(device, tiles.mark, gate) && ready
    ready = programStarted(device, tiles.list, gate) && ready
  }
  if (plan.compute && !plan.tiles && !plan.stencil)
    return programStarted(device, pipelines.compute, gate) && ready
  const stenciled = plan.stencil && !plan.tiles
  if (stenciled) ready = programStarted(device, pipelines.stencil, gate) && ready
  const draw = reflectionDraw(pipelines, plan.tiles, plan.show, stenciled)
  return programStarted(device, draw, gate) && ready
}

/** The draws of the reflections: over the whole view (behind the stencil it marks first, where asked) or over the tiles by an indirect draw. */
function encodeReflectionDraws(
  c: ReflectionPassContext,
  pipelines: ReturnType<typeof screenReflectionPipelines>,
  confusion: GPUTextureView | undefined,
  tiled: boolean,
) {
  const { device, encoder, targets, inputs, color, plan } = c
  // The draws bind no storage texture: their targets are attached.
  const drawGroup = groupFor(
    device,
    targets,
    'reflectionDraw',
    screenSpaceLayouts(device).reflectionDraw,
    c.deps,
    () => [
      ...inputGroupEntries(inputs, color),
      { binding: B.list, resource: { buffer: targets.tileList } },
    ],
  )
  const stenciled = plan.stencil && !tiled && targets.stencilView !== undefined
  const draw = reflectionDraw(pipelines, tiled, plan.show, stenciled)
  const stencilPass = stenciled ? pipelines.stencil.get() : undefined
  const pipeline = draw.get()
  if (!pipeline || (stenciled && !stencilPass)) return
  const colorAttachments = (loadOp: GPULoadOp): GPURenderPassColorAttachment[] => [
    { view: targets.reflectionView, loadOp, clearValue: [0, 0, 0, 0], storeOp: 'store' },
    // No ray cast is a confusion of -1.
    ...(confusion
      ? [{ view: confusion, loadOp, clearValue: [-1, 0, 0, 0], storeOp: 'store' as const }]
      : []),
  ]
  if (stenciled && stencilPass) {
    const marking = encoder.beginRenderPass({
      label: 'Trillion3D screen reflections stencil',
      colorAttachments: colorAttachments('clear'),
      ...stencilAttachment(targets.stencilView, 'clear'),
    })
    marking.setPipeline(stencilPass)
    marking.setBindGroup(0, drawGroup)
    marking.setStencilReference(SCREEN_REFLECTION_STENCIL_REFERENCE)
    marking.draw(3)
    marking.end()
  }
  const pass = encoder.beginRenderPass({
    label: 'Trillion3D screen reflections',
    colorAttachments: colorAttachments(stenciled ? 'load' : 'clear'),
    ...(stenciled && stencilAttachment(targets.stencilView, 'load')),
  })
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, drawGroup)
  if (stenciled) pass.setStencilReference(SCREEN_REFLECTION_STENCIL_REFERENCE)
  if (tiled) pass.drawIndirect(targets.tileArguments, 0)
  else pass.draw(3)
  pass.end()
}

/**
 * THE SCREEN REFLECTIONS: the tile lists first when the plan runs over tiles (a clear, the mark pass, the list pass), then the trace into
 * targets.reflection — a compute pass, or a draw over the whole view, behind the stencil it marks first, or over the tiles by an
 * indirect draw. color is the image the rays read (the image held, or this image's half-resolution twin).
 */
export function encodeScreenReflections(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  targets: ScreenSpaceTargets,
  inputs: ScreenSpaceInputs,
  color: GPUTextureView,
  plan: ScreenReflectionPlan,
) {
  const layouts = screenSpaceLayouts(device)
  const pipelines = screenReflectionPipelines(device, plan.quality, plan.denoise)
  const confusion = plan.denoise ? targets.confusionTarget().view : undefined
  const deps = inputDeps(inputs, color)
  const context: ReflectionPassContext = { device, encoder, targets, inputs, color, plan, deps }
  const group = groupFor(
    device,
    targets,
    plan.denoise ? 'reflectionDenoised' : 'reflection',
    plan.denoise ? layouts.reflectionDenoised : layouts.reflection,
    confusion ? [...deps, confusion] : deps,
    () => [
      ...inputGroupEntries(inputs, color),
      { binding: B.out, resource: targets.reflectionView },
      ...(confusion ? [{ binding: B.outSecond, resource: confusion }] : []),
      { binding: B.list, resource: { buffer: targets.tileList } },
    ],
  )
  const tiled = plan.tiles
  if (tiled) encodeReflectionTiles(context)
  if (plan.compute && !tiled && !plan.stencil) {
    const pass = encoder.beginComputePass({ label: 'Trillion3D screen reflections' })
    dispatchOn(
      pass,
      pipelines.compute,
      group,
      ceilDiv(targets.width, SCREEN_SPACE_GROUP_SIDE),
      ceilDiv(targets.height, SCREEN_SPACE_GROUP_SIDE),
    )
    pass.end()
    return
  }
  encodeReflectionDraws(context, pipelines, confusion, tiled)
}

/**
 * THE TEMPORAL FILTER OF THE SCREEN REFLECTIONS (one compute pass): the new reflections (`targets.reflection`) are blended with the history of
 * the image before (`turn` is the image's rank: the two history textures take turns being read and written) and the result, in
 * `targets.historyViews[turn % 2]`, is the filtered reflection the composition reads and the next image's history.
 */
export function encodeScreenReflectionTemporal(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  targets: ScreenSpaceTargets,
  inputs: ScreenSpaceInputs,
  turn: number,
) {
  const read = targets.historyViews[(turn + 1) % 2]
  const write = targets.historyViews[turn % 2]
  const group = groupFor(
    device,
    targets,
    `temporal${turn % 2}`,
    screenSpaceLayouts(device).temporal,
    [...inputDeps(inputs, targets.reflectionView), read, write],
    () => [
      ...inputGroupEntries(inputs, targets.reflectionView),
      { binding: TEMPORAL_HISTORY_BINDING, resource: read },
      { binding: B.out, resource: write },
    ],
  )
  const pass = encoder.beginComputePass({ label: 'Trillion3D screen reflection temporal' })
  dispatchOn(
    pass,
    screenReflectionTemporalPipeline(device),
    group,
    ceilDiv(targets.width, SCREEN_SPACE_GROUP_SIDE),
    ceilDiv(targets.height, SCREEN_SPACE_GROUP_SIDE),
  )
  pass.end()
}

/**
 * THE REFLECTIONS COMPOSED INTO THE TARGET the opaque resolve reads (one compute pass): the traced image `traced` (the reflections, or the
 * temporal filter's result) plus, where the rays did not hit, the sky light's radiance along the reflected direction (`sky`), written in layer 0
 * of `target`, a view of the whole 2d-array.
 */
export function encodeScreenReflectionCompose(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  targets: ScreenSpaceTargets,
  inputs: ScreenSpaceInputs,
  traced: GPUTextureView,
  target: GPUTextureView,
  sky: SkyLightReadSet,
) {
  const layouts = screenSpaceLayouts(device)
  const group = groupFor(
    device,
    targets,
    'compose',
    layouts.compose,
    [...inputDeps(inputs, targets.reflectionView), traced, target],
    () => [
      ...inputGroupEntries(inputs, targets.reflectionView),
      { binding: COMPOSE_INPUT_BINDING, resource: traced },
      { binding: B.out, resource: target },
    ],
  )
  const skyGroup = groupFor(
    device,
    targets,
    'sky',
    layouts.sky,
    [sky.cube, sky.sampler, sky.harmonics, sky.params],
    () => skyLightReadBindEntries(REFLECTION_SKY_LIGHT, sky),
  )
  const pass = encoder.beginComputePass({ label: 'Trillion3D screen reflection compose' })
  const pipeline = screenReflectionComposePipeline(device).get()
  if (pipeline) {
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, group)
    pass.setBindGroup(REFLECTION_SKY_LIGHT.group, skyGroup)
    pass.dispatchWorkgroups(
      ceilDiv(targets.width, SCREEN_SPACE_GROUP_SIDE),
      ceilDiv(targets.height, SCREEN_SPACE_GROUP_SIDE),
    )
  }
  pass.end()
}

/** The last lit image `source` halved (one compute pass), into `targets.halfResView`: what the reflections' rays read when `screenReflectionHalfResColor` is on. */
export function encodeHalfResColor(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  targets: ScreenSpaceTargets,
  source: GPUTextureView,
) {
  const group = groupFor(
    device,
    targets,
    'halfRes',
    screenSpaceLayouts(device).halfRes,
    [source],
    () => [
      { binding: HALF_RES_BINDINGS.source, resource: source },
      { binding: HALF_RES_BINDINGS.result, resource: targets.halfResView },
    ],
  )
  const pass = encoder.beginComputePass({ label: 'Trillion3D screen space half resolution' })
  dispatchOn(
    pass,
    screenHalfResPipeline(device),
    group,
    ceilDiv(ceilDiv(targets.width, 2), SCREEN_SPACE_GROUP_SIDE),
    ceilDiv(ceilDiv(targets.height, 2), SCREEN_SPACE_GROUP_SIDE),
  )
  pass.end()
}
