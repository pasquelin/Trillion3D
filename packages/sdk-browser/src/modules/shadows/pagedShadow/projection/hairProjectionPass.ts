/**
 * Host side of the projection onto the hair strands: the passes of the projection over the input
 * `strands` (`projectionWgsl.ts`, `../../../../lighting/shadows/pagedShadow/inputType.ts`, the pipelines and groups `projectionPipelines.ts` and
 * `projectionPass.ts` make for every input), into masks of the strands' own — the suns' (a layer a sun)
 * and the local lights' (the shares of the lights of the pixel's cell) —, after the opaque projection wrote
 * the frame's view uniform they both read. Each pass is an indirect dispatch over the list of all the tiles
 * with strands. Gated on the strands being valid for the view: given none, the masks are given back.
 */
import { stageSwapped } from '../../../../lighting/deferred/fullscreen.ts'
import { type HeldGroup, heldGroup } from '../../../../gpu/bind/bindIdentity.ts'
import { ensureSet, type HeldSet } from '../../../../gpu/core/heldTextures.ts'
import type { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { PAGED_SHADOW_PASS_PREFIX } from '../../../../diagnostic/time/stage/passLabels.ts'
import type { HairShadowSource } from '../../../hair/view/engine.ts'
import { HAIR_ALL_TILES_DISPATCH } from '../../../hair/visibility/engine.ts'
import {
  pagedShadowPerFrameSet,
  type PagedShadowResources,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import {
  onePassMaskFormat,
  PAGED_SHADOW_SUN_MASK_FORMAT,
} from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import {
  localsPipeline,
  passesOf,
  pipelinesFor,
  sunsPipeline,
  tablesGroup,
} from './projectionPipelines.ts'
import { pagedShadowProjectionReserve } from './projectionStore.ts'
import { sunCount } from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import {
  HAIR_STATES,
  releasePagedShadowHairProjection,
} from '../../../../lighting/shadows/pagedShadow/setHeld.ts'
import {
  groupExtras,
  passGroupFor,
  projectsLocals,
  type PagedShadowProjectionFrame,
  type PagedShadowProjectionSource,
  type PagedShadowProjectionTarget,
} from './projectionPass.ts'

const PASS = `${PAGED_SHADOW_PASS_PREFIX}projection.hair`
const PASS_DESCRIPTOR: GPUComputePassDescriptor = { label: PASS }

type MaskFormat = ReturnType<typeof onePassMaskFormat>

/** The mask images a set holds, each made where its mask is asked. */
type HairMaskImages = { sunsImage?: GPUTexture; localsImage?: GPUTexture }

/** The masks of the strands' projection: written in the pixels of the tiles with strands alone. */
export interface PagedShadowHairMasks {
  /** A layer a sun; none where the frame holds no sun. */
  readonly suns: GPUTextureView | undefined
  /** The shares of the shadowed local lights of the pixel's cell; none where the frame holds none. */
  readonly locals: GPUTextureView | undefined
  readonly localFormat: MaskFormat
  /** The size and the sun layers they were made for. */
  readonly width: number
  readonly height: number
  readonly sunLayers: number
}

/** Whether `masks` hold an image of `width` by `height` with `sunLayers` suns and, where `format` is
 *  given, the local lights' mask of that format. */
const masksFit = (
  masks: PagedShadowHairMasks,
  width: number,
  height: number,
  sunLayers: number,
  format: MaskFormat | undefined,
) =>
  masks.width >= width &&
  masks.height >= height &&
  (!sunLayers || (!!masks.suns && masks.sunLayers === sunLayers)) &&
  (!format || (!!masks.locals && masks.localFormat === format))

/** The masks of a set and the groups of the passes, kept on the set (`HAIR_STATES`). */
export interface HairProjectionHeld {
  masks?: PagedShadowHairMasks & HeldSet
  suns: HeldGroup
  locals: HeldGroup
}

const heldOf = (res: PagedShadowResources) => {
  let held = HAIR_STATES.get(res)
  if (!held) HAIR_STATES.set(res, (held = { suns: heldGroup(), locals: heldGroup() }))
  return held
}

/** The masks of the strands' projection of the last image of `res`, none while the strands are none for
 *  the view: what the lighting of the strands reads. */
export const pagedShadowHairMasks = (res: PagedShadowResources): PagedShadowHairMasks | undefined =>
  HAIR_STATES.get(res)?.masks

/** @internal The strands' masks of the asked size, the ones held where they fit — compared in place, their making not asked
 *  (`makeHairMasks`) —, else made (and grown only: a view that shrinks keeps the larger masks). */
export function ensureHairMasks(
  device: GPUDevice,
  held: HairProjectionHeld,
  target: PagedShadowProjectionTarget,
  width: number,
  height: number,
  sunLayers: number,
  format: PagedShadowProjectionTarget['localFormat'] | undefined,
) {
  if (!(held.masks && masksFit(held.masks, width, height, sunLayers, format)))
    held.masks = makeHairMasks(device, held, target, width, height, sunLayers, format)
  return held.masks
}

/** The masks `ensureHairMasks` makes, at the asked size: a view that shrinks keeps the larger masks. A function of its own: the
 *  closures that make them read the arguments, which would put them in a context every call made, the call that finds them
 *  held too. */
function makeHairMasks(
  device: GPUDevice,
  held: HairProjectionHeld,
  target: PagedShadowProjectionTarget,
  width: number,
  height: number,
  sunLayers: number,
  format: PagedShadowProjectionTarget['localFormat'] | undefined,
) {
  return ensureSet<HairMaskImages, PagedShadowHairMasks>(
    held.masks,
    device,
    {
      key: [width, height, sunLayers, format],
      what: 'the shadow masks of the hair strands',
      label: 'Trillion3D hair shadow masks',
    },
    (allocator) => ({
      sunsImage: sunLayers
        ? allocator.image('suns', [width, height, sunLayers], PAGED_SHADOW_SUN_MASK_FORMAT)
        : undefined,
      localsImage: format ? allocator.image('locals', [width, height], format) : undefined,
    }),
    (images) => ({
      suns: images.sunsImage?.createView({ dimension: '2d-array' }),
      locals: images.localsImage?.createView(),
      localFormat: target.localFormat,
      width,
      height,
      sunLayers,
    }),
  ).resources
}

/** What the strands' projection passes share: the device, the state and its groups, the frame and the strands. */
interface HairProjectionCommon {
  readonly device: GPUDevice
  readonly state: ReturnType<typeof pagedShadowProjectionReserve>
  readonly held: ReturnType<typeof heldOf>
  readonly p: ReturnType<typeof pipelinesFor>
  readonly frame: PagedShadowProjectionFrame
  readonly source: PagedShadowProjectionSource
  readonly hair: HairShadowSource
  readonly pass: GPUComputePassEncoder
}

/** The extras of a strands' pass's group (`groupExtras`): the strands, and the grid of the local
 *  lights' or the prefiltered distant shadow of the suns'. */
function hairExtras(
  hair: HairShadowSource,
  lightGrid: GPUBuffer | undefined,
  filterableMerged: GPUBuffer | undefined,
) {
  const asked = groupExtras()
  asked.strands = hair
  asked.lightGrid = lightGrid
  asked.filterableMerged = filterableMerged
  return asked
}

/** The suns' projection onto the strands, into `mask`. */
function encodeHairSuns(
  { device, state, held, p, frame, source, hair, pass }: HairProjectionCommon,
  pipeline: GPUComputePipeline,
  mask: GPUTextureView,
  res: PagedShadowResources,
) {
  pass.setPipeline(pipeline)
  pass.setBindGroup(
    1,
    passGroupFor(
      device,
      state,
      held.suns,
      passesOf(p, 'strands').sunsLayout,
      frame.hizDepth,
      source,
      mask,
      hairExtras(hair, undefined, res.filterable?.merged),
    ),
  )
  pass.dispatchWorkgroupsIndirect(hair.dispatchArgs, HAIR_ALL_TILES_DISPATCH)
}

/** The local lights' projection onto the strands, into `mask`, over the shadowed lights' grid. */
function encodeHairLocals(
  { device, state, held, frame, source, hair, pass }: HairProjectionCommon,
  pipeline: GPUComputePipeline,
  groupLayout: GPUBindGroupLayout,
  mask: GPUTextureView,
  lightGrid: GPUBuffer | undefined,
) {
  pass.setPipeline(pipeline)
  pass.setBindGroup(
    1,
    passGroupFor(
      device,
      state,
      held.locals,
      groupLayout,
      frame.hizDepth,
      source,
      mask,
      hairExtras(hair, lightGrid, undefined),
    ),
  )
  pass.dispatchWorkgroupsIndirect(hair.dispatchArgs, HAIR_ALL_TILES_DISPATCH)
}

/**
 * Projects the frame's lights (`writePagedShadowProjectionFrame`, written before) onto the strands `hair`: the
 * suns into a layer each of the suns' mask, the local lights, in one pass, into the local mask, both the
 * strands' own at the size of the view. The local lights' pass runs where the opaque one does
 * (`projectsLocals`: the one-pass mask made, the grid pruned): on the per-light path each light is
 * projected alone, which the lighting of the strands encodes. Returns the masks, none while the strands
 * are none for the view (`hair` undefined: the masks are given back), the blue noise is not made, or a
 * pipeline compiles. `source` and `target` are the opaque projection's (the light lists and the shadowed
 * lights' grid it reads); the lights are `frame`'s, the suns first.
 */
export function encodePagedShadowHairProjection(
  steps: ComputeRun,
  res: PagedShadowResources,
  frame: PagedShadowProjectionFrame,
  source: PagedShadowProjectionSource,
  target: PagedShadowProjectionTarget,
  hair: HairShadowSource | undefined,
): PagedShadowHairMasks | undefined {
  if (!hair) {
    releasePagedShadowHairProjection(res)
    return undefined
  }
  const { device, width, height, lights } = frame
  const state = pagedShadowProjectionReserve(device, res)
  if (!state.uniform || !state.blueNoiseView) return undefined
  const p = pipelinesFor(device, res.layout)
  const sunLayers = sunCount(lights)
  const locals = projectsLocals(lights, source, target)
  const suns = sunLayers ? sunsPipeline(p, 'strands') : undefined
  const local = locals ? localsPipeline(p, target.localFormat, 'strands') : undefined
  // Both asked, whatever the other answers (`stageSwapped`).
  const swapped = stageSwapped(device, suns, frame.gate)
  if (!(stageSwapped(device, local?.pipeline, frame.gate) && swapped)) return undefined
  const held = heldOf(res)
  const format = locals ? target.localFormat : undefined
  const masks = ensureHairMasks(device, held, target, width, height, sunLayers, format)
  if (!masks) return undefined
  const pass = steps.pass(PASS_DESCRIPTOR)
  pass.setBindGroup(
    0,
    pagedShadowPerFrameSet(state.tables, res, tablesGroup, p, p.pagedShadowLayout),
  )
  const common = { device, state, held, p, frame, source, hair, pass }
  const sunsCompiled = suns?.get()
  if (sunsCompiled && masks.suns) encodeHairSuns(common, sunsCompiled, masks.suns, res)
  const localsCompiled = local?.pipeline.get()
  if (local && localsCompiled && masks.locals)
    encodeHairLocals(common, localsCompiled, local.groupLayout, masks.locals, target.lightGrid)
  return masks
}
