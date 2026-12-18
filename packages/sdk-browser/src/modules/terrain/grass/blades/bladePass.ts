import { frameRecord } from '../../../../frame/frameRecord.ts'
import { GRASS_BLADES_PASS_PREFIX } from '../../../../diagnostic/time/stage/passLabels.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import {
  computeBufferEntry,
  computeUniformEntry,
  storageTextureLayout,
} from '../../../../gpu/core/computeBindings.ts'
import { BLUE_NOISE_FORMAT, noiseViewOn } from '../../../../gpu/noise/blueNoiseTextures.ts'
import { graphFrameEntry } from '../../../../visibility/shader/graphFrameWgsl.ts'
import { createCachedGroup } from '../../../../gpu/bind/cachedGroup.ts'
import {
  preparedFullscreenCode,
  preparedPipeline,
} from '../../../../lighting/deferred/fullscreen.ts'
import { DEPTH_FORMAT } from '../../../../scene/targetFormats.ts'
import { clearedAttachment, loadedAttachment } from '../../../../gpu/core/passTargets.ts'
import {
  SURFACE_COLOURS_FORMAT,
  SURFACE_WORDS_FORMAT,
} from '../../../../materials/surface/surfaceOutputs.ts'
import {
  askHizSceneDepthBuild,
  hizSceneDepthPipelines,
} from '../../../../visibility/hiz/gpu/pipelines.ts'
import { WIND } from '../../../../scene/wind/windWgsl.ts'
import type { UniformBlock } from '../../../../gpu/core/uniformBlock.ts'
import type { GroundClipmap } from './groundClipmap.ts'
import { groundClipmapLayoutEntries } from './groundClipmapWgsl.ts'
import type { BladeLists } from './bladeLists.ts'
import { describePushUpdate, PUSH_FIELD_FORMAT, pushUpdateWgsl } from './pushWgsl.ts'
import { pushReadGroup, pushReadLayout, pushUpdateLayout } from './pushPass.ts'
import { grassLayProgram } from './layPass.ts'
import type { PushField } from './pushers.ts'
import {
  BLADE_CARD_RANGE,
  BLADE_DITHER_RANGE,
  BLADE_DRAW_ORDER,
  BLADE_LOD_VERTICES,
  BLADE_ONE_TRIANGLE_RANGE,
  BLADE_TOP_RANGE,
  bladeDrawArgsOffset,
} from './seedWgsl.ts'
import {
  BLADE_DRAW,
  BLADE_DRAW_BINDINGS,
  BLADE_DRAW_WGSL,
  BLADE_VECTOR_FORMAT,
} from './bladeWgsl.ts'

/**
 * THE BLADES' RASTER ON THE DEVICE (`bladeWgsl.ts` is its program): its seven pipelines, one a
 * range (`BLADE_LOD_VERTICES`) — the four levels of detail, nearest first, their blades of 13, 9,
 * 5 and 3 vertices; the fifth's, the near blades coming or going, of 13 vertices, their pixels cut
 * by the blue noise (`bladeFragmentDithered`); the sixth's, the other ranges' surplus in the
 * nearest's room from its top, of 13 vertices (`BLADE_TOP_RANGE`); the seventh's, the tufts' cards
 * of 6 vertices (`tuftVertex`, `tuftFragment`, `BLADE_CARD_RANGE`), drawn only for a variety whose
 * `tuftCards` is set, in place of its one-triangle range; the fifth's and the seventh's alone
 * discard —, their layout, the push field's pass, a variety's bind group, and the render pass that
 * draws the ranges of every variety into the surfaces the resolve wrote, nearest first, those that
 * discard last (`BLADE_DRAW_ORDER`): the base colour, the normal, the flags, the
 * thin transmission, the blades' own reprojection vectors (cleared to 0 by the pass), and the
 * depth — the depth pyramid built again over it once they are drawn (`encodeFromDepth`, whose
 * program the blades wait for with their own).
 */

/** @internal The raster's pass. */
export const GRASS_BLADES_DRAW_PASS = `${GRASS_BLADES_PASS_PREFIX}draw`
/** The pass that seals the blades into the depth pyramid built before them. */
export const GRASS_BLADES_SEAL_PASS = `${GRASS_BLADES_PASS_PREFIX}seal`

/** What the raster's pixels write, in the order of `BladeOut`. 8 + 8 + 4 + 8 + 4 = 32 bytes a
 *  pixel, the most every WebGPU device holds. */
const BLADE_TARGET_FORMATS: readonly GPUTextureFormat[] = [
  SURFACE_COLOURS_FORMAT,
  SURFACE_COLOURS_FORMAT,
  SURFACE_WORDS_FORMAT,
  SURFACE_COLOURS_FORMAT,
  BLADE_VECTOR_FORMAT,
]
/** The vectors' attachment, the last colour target. */
const VECTORS_TARGET = BLADE_TARGET_FORMATS.length - 1

const VERTEX = 1,
  FRAGMENT = 2

/** The raster's group 0 on `device` (`BLADE_DRAW_BINDINGS`). */
const bladeDrawLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    label: GRASS_BLADES_DRAW_PASS,
    entries: [
      computeUniformEntry(
        BLADE_DRAW_BINDINGS.draw,
        { minBindingSize: 4 * BLADE_DRAW.words },
        VERTEX | FRAGMENT,
      ),
      computeUniformEntry(BLADE_DRAW_BINDINGS.wind, { minBindingSize: 4 * WIND.words }, VERTEX),
      ...groundClipmapLayoutEntries(BLADE_DRAW_BINDINGS.ground, VERTEX),
      computeBufferEntry(BLADE_DRAW_BINDINGS.records, 'read-only-storage', VERTEX),
      // The graph frame and the blue noise the fifth range's and the tufts' pixels are cut by,
      // read by load.
      graphFrameEntry(BLADE_DRAW_BINDINGS.frame, FRAGMENT),
      {
        binding: BLADE_DRAW_BINDINGS.noise,
        visibility: FRAGMENT,
        ...storageTextureLayout(BLUE_NOISE_FORMAT),
      },
    ],
  }),
)

/** What the raster's pipelines are made of on a device: its program and its layout. */
type DrawProgram = { device: GPUDevice; module: GPUShaderModule; layout: GPUPipelineLayout }

/** A raster pipeline of `program`: `vertex`, then the fragment entry `fragment` into `targets`. */
const drawPipeline = (
  program: DrawProgram,
  vertex: GPUProgrammableStage,
  fragment: string,
  label: string,
  targets: readonly (GPUColorTargetState | null)[],
) =>
  preparedPipeline(program.device, {
    label: `${GRASS_BLADES_DRAW_PASS} ${label}`,
    layout: program.layout,
    vertex,
    fragment: { module: program.module, entryPoint: fragment, targets },
    // A strip a blade, both of its sides drawn: its pixel turns its normal to the side seen.
    primitive: { topology: 'triangle-strip', cullMode: 'none', frontFace: 'ccw' },
    // Reverse-Z: the nearer is the greater. Written, the early test keeps what lies behind out.
    depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'greater' },
  })

/** The blades' vertex stage of `program` for range `range`, a strip of `vertices`. */
const bladeStage = (
  program: DrawProgram,
  range: number,
  vertices: number,
): GPUProgrammableStage => ({
  module: program.module,
  entryPoint: 'bladeVertex',
  constants: { BLADE_RANGE: range, BLADE_ROWS: (vertices - 1) / 2 },
})

/** The seven pipelines of `program` into `targets`, one a range, their labels marked `still`. */
function drawRanges(
  program: DrawProgram,
  targets: readonly (GPUColorTargetState | null)[],
  still: string,
) {
  const ranges = BLADE_LOD_VERTICES.map((vertices, range) =>
    drawPipeline(
      program,
      bladeStage(program, range, vertices),
      'bladeFragment',
      `${vertices}${still}`,
      targets,
    ),
  )
  // The fifth range, the nearest's vertices, its pixels cut: no early depth test of its own,
  // drawn after the ranges that keep it (`BLADE_DRAW_ORDER`). The sixth, the surplus in the
  // nearest's room from its top. The seventh, the tufts' cards, their pixels cut too: a strip
  // of `BLADE_CARD_VERTICES` from a record of the one-triangle range's room, no override read.
  const nearest = BLADE_LOD_VERTICES[0]
  ranges.push(
    drawPipeline(
      program,
      bladeStage(program, BLADE_DITHER_RANGE, nearest),
      'bladeFragmentDithered',
      `${nearest} dithered${still}`,
      targets,
    ),
    drawPipeline(
      program,
      bladeStage(program, BLADE_TOP_RANGE, nearest),
      'bladeFragment',
      `${nearest} top${still}`,
      targets,
    ),
    drawPipeline(
      program,
      { module: program.module, entryPoint: 'tuftVertex' },
      'tuftFragment',
      `tufts${still}`,
      targets,
    ),
  )
  return ranges
}

/** The raster's seven pipelines on `device`, one a range, and the push field's pass, prepared
 *  off the frame. */
export const bladeDrawPrograms = oncePerDevice((device: GPUDevice) => {
  const module = device.createShaderModule({ label: GRASS_BLADES_DRAW_PASS, code: BLADE_DRAW_WGSL })
  const layout = device.createPipelineLayout({
    label: GRASS_BLADES_DRAW_PASS,
    bindGroupLayouts: [bladeDrawLayout(device), pushReadLayout(device)],
  })
  const program: DrawProgram = { device, module, layout }
  const targets = BLADE_TARGET_FORMATS.map((format) => ({ format }))
  return {
    ranges: drawRanges(program, targets, ''),
    // The same with no vectors' target: a view whose wind and push field stand, every blade's own
    // vector 0 (`bladeTiltThen`), the word of none, which the velocity stage's patch leaves alone.
    stillRanges: drawRanges(
      program,
      targets.map((target, k) => (k === VECTORS_TARGET ? null : target)),
      ' still',
    ),
    push: preparedFullscreenCode(
      device,
      `${GRASS_BLADES_PASS_PREFIX}push field`,
      pushUpdateWgsl(),
      pushUpdateLayout(device),
      describePushUpdate().fragmentEntry,
      [{ format: PUSH_FIELD_FORMAT }],
    ),
  }
})

/** Asks every program the blades bind (`PassSlotCode.ask`), the pyramid's build over the depth
 *  they are sealed by among them: the frames wait for them. The tufts' cards' pipelines only where
 *  `tufts`, a variety of the world sown with them (`tuftCards`): a world with none never waits for
 *  their compile. */
export function askBladeDrawPrograms(device: GPUDevice, tufts: boolean) {
  const programs = bladeDrawPrograms(device)
  for (let r = 0; r < programs.ranges.length; r++) {
    if (r === BLADE_CARD_RANGE && !tufts) continue
    programs.ranges[r]!.ask()
    programs.stillRanges[r]!.ask()
  }
  programs.push.ask()
  grassLayProgram(device).ask()
  askHizSceneDepthBuild(device)
}

/** The raster's pipelines into `out`, by range, none while one of the blades' six compiles — or
 *  while the pyramid's build over the depth does, which seals them —: the blades are then drawn by
 *  none of them. The tufts' (`BLADE_CARD_RANGE`) asked and set only where `tufts`, a variety of the
 *  image sown with them, else left out; while it compiles it is left out too, and the varieties
 *  sown with tufts alone wait for it (`encodeBladeDraws`), the others drawn. */
export function bladeDrawPipelines(device: GPUDevice, out: BladePipelines, tufts: boolean) {
  const seal = hizSceneDepthPipelines(device)
  if (!seal.build.get() || !seal.full.get()) return false
  return madeRanges(bladeDrawPrograms(device).ranges, out, tufts, false)
}

/** The pipelines that write no vectors (`stillRanges`) into `out`, where all those the image draws
 *  are made — the tufts' among them where `tufts` —: those of a view whose wind and push field
 *  stand. False, `out` as it was, while one compiles. */
export function bladeStillPipelines(device: GPUDevice, out: BladePipelines, tufts: boolean) {
  return madeRanges(bladeDrawPrograms(device).stillRanges, out, tufts, tufts)
}

/** The raster's pipelines by range (`BLADE_DRAW_ORDER`), the tufts' left out where none is drawn. */
export type BladePipelines = (GPURenderPipeline | undefined)[]

/** The pipelines `ranges` made into `out`, where the blades' six are — and the tufts', where
 *  `needTufts` —; the tufts' set where `tufts` and made, left out else, never asked where not
 *  `tufts`. False, `out` as it was, while one it needs compiles. */
function madeRanges(
  ranges: ReturnType<typeof bladeDrawPrograms>['ranges'],
  out: BladePipelines,
  tufts: boolean,
  needTufts: boolean,
) {
  for (let r = 0; r < ranges.length; r++)
    if (r !== BLADE_CARD_RANGE && !ranges[r]!.get()) return false
  const cards = tufts ? ranges[BLADE_CARD_RANGE]!.get() : undefined
  if (needTufts && !cards) return false
  for (let r = 0; r < ranges.length; r++) out[r] = r === BLADE_CARD_RANGE ? cards : ranges[r]!.get()
  return true
}

/** A variety's drawing in a view: its uniform, the lists it was sown into this image and its
 *  clipmap, whether it was sown with tufts (`BLADE_CARDS`), its group made again where one of
 *  what it names changed. */
export interface BladeDraw {
  readonly uniform: UniformBlock
  readonly group: ReturnType<typeof createCachedGroup>
  lists: BladeLists | undefined
  ground: GroundClipmap | undefined
  tufts: boolean
}

/** What a variety's group names, written in place at each image. */
const named: unknown[] = frameRecord([])
/** The draw, the wind buffer, the graph frame and the blue noise the group is made for, read by
 *  `drawEntries`: one function for every group, never a closure an image. */
const naming = frameRecord({
  draw: undefined as unknown as BladeDraw,
  wind: undefined as unknown as GPUBuffer,
  frame: undefined as unknown as GPUBuffer,
  noise: undefined as unknown as GPUTextureView,
})
const drawEntries = (): GPUBindGroupEntry[] => {
  const { draw, wind, frame, noise } = naming,
    lists = draw.lists!,
    ground = draw.ground!
  return [
    { binding: BLADE_DRAW_BINDINGS.draw, resource: { buffer: draw.uniform.buffer } },
    { binding: BLADE_DRAW_BINDINGS.wind, resource: { buffer: wind } },
    { binding: BLADE_DRAW_BINDINGS.ground, resource: { buffer: ground.block } },
    { binding: BLADE_DRAW_BINDINGS.ground + 1, resource: ground.heightsView },
    { binding: BLADE_DRAW_BINDINGS.ground + 2, resource: ground.wordsView },
    { binding: BLADE_DRAW_BINDINGS.records, resource: { buffer: lists.records } },
    { binding: BLADE_DRAW_BINDINGS.frame, resource: { buffer: frame } },
    { binding: BLADE_DRAW_BINDINGS.noise, resource: noise },
  ]
}

/** `draw`'s group over the world's wind buffer `wind`, the graph frame `frame` and the blue noise
 *  `noise`, made again where its lists, its clipmap, the wind's buffer, the frame's or the noise
 *  changed, found again else at no allocation. */
function bladeDrawGroup(
  device: GPUDevice,
  draw: BladeDraw,
  wind: GPUBuffer,
  frame: GPUBuffer,
  noise: GPUTextureView,
) {
  named[0] = draw.uniform.buffer
  named[1] = wind
  named[2] = draw.ground!
  named[3] = draw.lists!.records
  named[4] = frame
  named[5] = noise
  naming.draw = draw
  naming.wind = wind
  naming.frame = frame
  naming.noise = noise
  const group = draw.group(
    device,
    bladeDrawLayout(device),
    named,
    drawEntries,
    GRASS_BLADES_DRAW_PASS,
  )
  // Named no longer once found: no closed session's draw nor buffer is held here.
  for (let k = 0; k < named.length; k++) named[k] = undefined
  naming.draw = undefined as unknown as BladeDraw
  naming.wind = undefined as unknown as GPUBuffer
  naming.frame = undefined as unknown as GPUBuffer
  naming.noise = undefined as unknown as GPUTextureView
  return group
}

/** The raster's pass over a view's targets, its views set in place at each image
 *  (`bladeDrawTargets`). */
export function bladeDrawPass(): GPURenderPassDescriptor & {
  colorAttachments: (GPURenderPassColorAttachment | null)[]
  depthStencilAttachment: GPURenderPassDepthStencilAttachment
  /** The vectors' attachment, set in `colorAttachments` where the vectors are drawn. */
  vectors: GPURenderPassColorAttachment
} {
  // The vectors cleared: 0 where no blade moved by itself.
  const vectors = clearedAttachment()
  return {
    label: GRASS_BLADES_DRAW_PASS,
    vectors,
    colorAttachments: BLADE_TARGET_FORMATS.map((_, k) =>
      k === VECTORS_TARGET ? vectors : loadedAttachment(),
    ),
    depthStencilAttachment: {
      view: undefined as unknown as GPUTextureView,
      depthLoadOp: 'load',
      depthStoreOp: 'store',
    },
  }
}

/** The surfaces' views a view's raster draws into (`bladeDrawPass`), in the order of
 *  `BLADE_TARGET_FORMATS` — the vectors' none where the pipelines write none
 *  (`bladeStillPipelines`) —, then the depth. */
export type BladeDrawTargets = readonly (GPUTextureView | undefined)[]

/** Each variety's group, found once an image before its ranges are drawn. */
const groups: GPUBindGroup[] = frameRecord([])

/** Whether a variety sown with tufts or not (`BladeDraw.tufts`) draws range `r`: the cards in place
 *  of the one-triangle range, whose draw then holds none (`bladeDrawArgs`). */
const drawsRange = (tufts: boolean, r: number) =>
  r === BLADE_CARD_RANGE ? tufts : !tufts || r !== BLADE_ONE_TRIANGLE_RANGE

/** The draws of a view's varieties `draws` (each sown this image) into `pass`
 *  (`bladeDrawPass`) over `targets`, `size` the image drawn, in `BLADE_DRAW_ORDER`: every
 *  variety's nearest range and its room's top, then every one's middle, its farthest and its one
 *  triangle — nearest first, so the early depth test keeps the most out —, then the tufts' cards
 *  of those sown with tufts, then every one's fifth range, the cards' and the fifth's pixels cut by
 *  the blue noise over the graph frame `frame` (the device's noise, asked here). A range no variety
 *  draws sets no pipeline: with no tufts, six draws a variety, as with them. A variety sown with
 *  tufts is drawn only once their pipeline is made (`pipelines[BLADE_CARD_RANGE]`), never its blades
 *  without its cards. The draws encoded.
 *  Allocates nothing once its groups are made. */
export function encodeBladeDraws(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  pass: ReturnType<typeof bladeDrawPass>,
  targets: BladeDrawTargets,
  size: readonly [number, number],
  pipelines: Readonly<BladePipelines>,
  draws: readonly BladeDraw[],
  wind: GPUBuffer,
  field: PushField,
  frame: GPUBuffer,
) {
  const colours = BLADE_TARGET_FORMATS.length,
    count = draws.length,
    // The tufts' pipeline still compiling: the varieties sown with tufts wait for it, undrawn.
    cards = pipelines[BLADE_CARD_RANGE] !== undefined
  // No vectors' view: the pipelines write none, the target neither bound nor cleared.
  const vectors = targets[VECTORS_TARGET]
  pass.colorAttachments[VECTORS_TARGET] = vectors ? pass.vectors : null
  for (let k = 0; k < colours; k++) {
    const attachment = pass.colorAttachments[k]
    if (attachment) attachment.view = targets[k]!
  }
  pass.depthStencilAttachment.view = targets[colours]!
  const render = encoder.beginRenderPass(pass)
  render.setViewport(0, 0, size[0], size[1], 0, 1)
  render.setBindGroup(1, pushReadGroup(field))
  groups.length = count
  // The device's blue noise, asked at the frame's entry while blades grow (`askBlueNoise`): the
  // neutral texel bound till it lands, the graph frame saying so (`bladeDitherCut`).
  const noise = noiseViewOn(device)
  for (let k = 0; k < count; k++) groups[k] = bladeDrawGroup(device, draws[k]!, wind, frame, noise)
  let encoded = 0
  // Counted, not iterated: an iterator a frame is an allocation.
  for (let o = 0; o < BLADE_DRAW_ORDER.length; o++) {
    const r = BLADE_DRAW_ORDER[o]!
    let set = false
    for (let k = 0; k < count; k++) {
      const draw = draws[k]!
      if ((draw.tufts && !cards) || !drawsRange(draw.tufts, r)) continue
      if (!set) render.setPipeline(pipelines[r]!)
      set = true
      render.setBindGroup(0, groups[k]!)
      render.drawIndirect(draw.lists!.args, bladeDrawArgsOffset(r))
      encoded++
    }
  }
  render.end()
  // Held no longer: the next image finds them again.
  for (let k = 0; k < count; k++) groups[k] = undefined as unknown as GPUBindGroup
  return encoded
}
