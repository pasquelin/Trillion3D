import { storageTexture } from '../../gpu/core/storageTexture.ts'
import { sequentialEntries } from '../../gpu/core/computeBindings.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'
import {
  FOG_BLUR_PASS,
  FOG_SEPARATE_PASS,
  FOG_UPSAMPLE_PASS,
} from '../../diagnostic/time/stage/passLabels.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import type { PreparedPipeline } from '../deferred/fullscreen.ts'
import type { ComputeProgram } from '../../gpu/core/computeStages.ts'
import { blurSteps, type BlurStep } from './separatePlan.ts'
import {
  SEPARATE_BLUR_BINDINGS as BLUR,
  SEPARATE_SIDE_FORMAT,
  SEPARATE_UPSAMPLE_BINDINGS as UPSAMPLE,
} from './separateWgsl.ts'
import { attachmentDescriptor } from '../../gpu/core/attachmentTexture.ts'

/**
 * THE TEXTURES OF THE FOG DRAWN INTO TEXTURES OF ITS OWN (`separate.ts`), of the size the image's targets are
 * allocated at (the rect drawn is their corner): the
 * colour texture with its levels, the side texture, the filtered chain, and the groups and uniforms
 * of the blur steps and of the upsample that bind them.
 */

/** Bytes between the uniforms of the blur steps: the offset a uniform binding is aligned to. */
export const STEP_STRIDE = 256
/** Bytes a blur step's uniform holds: the step's values and the sizes of the rect drawn. */
const STEP_BYTES = 32

/** The textures of a size and what binds them. */
export interface Targets {
  readonly width: number
  readonly height: number
  readonly mips: number
  readonly textures: GPUTexture[]
  readonly bytes: number
  readonly colourFirst: GPUTextureView
  /** The colour texture's second level, none with one level: where the temporal filter writes. */
  readonly colourSecond: GPUTextureView | undefined
  readonly sideView: GPUTextureView
  readonly upsampleGroup: GPUBindGroup
  readonly steps: readonly {
    readonly step: BlurStep
    readonly group: GPUBindGroup
    readonly stage: PreparedPipeline<GPUComputePipeline>
    readonly offset: number
  }[]
  readonly stepBuffer: GPUBuffer
  readonly upsampleLook: GPUBuffer
}

const BYTES_PER_TEXEL = { colour: 8, side: 4 }

/** What the textures are made on: the blur stages by kind, the upsample's layout and the sampler. */
export interface TargetKit {
  readonly stages: Record<BlurStep['kind'], ComputeProgram<PreparedPipeline<GPUComputePipeline>>>
  readonly upsampleLayout: GPUBindGroupLayout
  readonly sampler: GPUSampler
}

/** The textures for `width` × `height`, `mips` levels, with their groups. */
export function createSeparateTargets(
  device: GPUDevice,
  kit: TargetKit,
  width: number,
  height: number,
  mips: number,
): Targets {
  const { upsampleLayout, sampler } = kit
  const size = [width, height] as const
  const colour = storageTexture(device, FOG_SEPARATE_PASS, size, HDR_FORMAT, {
    also: GPUTextureUsage.RENDER_ATTACHMENT,
    mips,
  })
  const side = device.createTexture(
    attachmentDescriptor(FOG_SEPARATE_PASS, size, SEPARATE_SIDE_FORMAT),
  )
  const textures = [colour, side]
  const steps = blurSteps(mips)
  const stepBuffer = uniformBuffer(device, FOG_BLUR_PASS, Math.max(1, steps.length) * STEP_STRIDE)
  const blurred =
    mips > 1 ? storageTexture(device, FOG_BLUR_PASS, size, HDR_FORMAT, { mips }) : undefined
  if (blurred) textures.push(blurred)
  const wholeBlurred = blurred?.createView({ dimension: '2d' })
  const upsampleLook = uniformBuffer(device, FOG_UPSAMPLE_PASS, 16)
  const sideView = side.createView()
  const stepGroups = blurStepGroups(device, kit, steps, stepBuffer, colour, blurred, wholeBlurred)
  const colourWhole = colour.createView({ dimension: '2d' })
  return {
    width,
    height,
    mips,
    textures,
    bytes: targetBytes(width, height, mips, !!blurred),
    colourFirst: levelOf(colour, 0),
    colourSecond: mips > 1 ? levelOf(colour, 1) : undefined,
    sideView,
    stepBuffer,
    upsampleLook,
    steps: stepGroups,
    upsampleGroup: device.createBindGroup({
      label: FOG_UPSAMPLE_PASS,
      layout: upsampleLayout,
      entries: [
        ...sequentialEntries([colourWhole, sideView, sampler]),
        { binding: UPSAMPLE.look, resource: { buffer: upsampleLook } },
      ],
    }),
  }
}

/** Level `at` of `texture`, alone. */
const levelOf = (texture: GPUTexture, at: number) =>
  texture.createView({ dimension: '2d', baseMipLevel: at, mipLevelCount: 1 })

/** The bytes the textures hold: the colour texture with its levels, the filtered chain where there is one, the side texture. */
const targetBytes = (width: number, height: number, mips: number, blurred: boolean) =>
  Math.ceil(
    width *
      height *
      (BYTES_PER_TEXEL.colour * (blurred ? 2 : 1) * (mips > 1 ? 4 / 3 : 1) + BYTES_PER_TEXEL.side),
  )

/** The blur steps' groups, each with its stage and its uniform's offset in `stepBuffer`. */
function blurStepGroups(
  device: GPUDevice,
  { stages, sampler }: TargetKit,
  steps: readonly BlurStep[],
  stepBuffer: GPUBuffer,
  colour: GPUTexture,
  blurred: GPUTexture | undefined,
  wholeBlurred: GPUTextureView | undefined,
) {
  return steps.map((step, at) => {
    const stage = stages[step.kind]
    // Down: the level above it into the level; filter: the level into the filtered texture;
    // blend: the filtered chain into the level.
    const read =
      step.kind === 'blend'
        ? wholeBlurred!
        : levelOf(colour, step.level - (step.kind === 'downsample' ? 1 : 0))
    const write =
      step.kind === 'filter' ? levelOf(blurred!, step.level) : levelOf(colour, step.level)
    return {
      step,
      stage: stage.pipeline,
      offset: at * STEP_STRIDE,
      group: device.createBindGroup({
        label: FOG_BLUR_PASS,
        layout: stage.layout,
        entries: [
          {
            binding: BLUR.look,
            resource: { buffer: stepBuffer, offset: at * STEP_STRIDE, size: STEP_BYTES },
          },
          { binding: BLUR.source, resource: read },
          { binding: BLUR.sampler, resource: sampler },
          { binding: BLUR.level, resource: write },
        ],
      }),
    }
  })
}

/** Lets go of the textures and buffers of `targets`. */
export function releaseSeparateTargets(targets: Targets) {
  for (const texture of targets.textures) texture.destroy()
  targets.stepBuffer.destroy()
  targets.upsampleLook.destroy()
}
