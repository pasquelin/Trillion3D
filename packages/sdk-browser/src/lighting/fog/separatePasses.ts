import { zeroImage } from '../../gpu/core/standIns.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { dispatchOn } from '../../gpu/core/computeStages.ts'
import { uniformBlock } from '../../gpu/core/uniformBlock.ts'
import { drawFullscreenTriangle } from '../../gpu/shader/fullscreenTriangle.ts'
import {
  FOG_BLUR_PASS,
  FOG_SEPARATE_PASS,
  FOG_UPSAMPLE_PASS,
} from '../../diagnostic/time/stage/passLabels.ts'
import { primedExtent as mipSide } from '../../frame/render/primedExtent.ts'
import type { PreparedPipeline } from '../deferred/fullscreen.ts'
import { clearedAttachment, loadedColourTarget } from '../../gpu/core/passTargets.ts'
import { programSwapped, type LandingGate } from '../deferred/compileLedger.ts'
import type { SeparateLook } from './separate.ts'
import type { createFogTemporalGpu, TemporalInput } from './separateTemporal.ts'
import {
  createSeparateTargets,
  releaseSeparateTargets,
  STEP_STRIDE,
  type TargetKit,
  type Targets,
} from './separateTargets.ts'
import { SEPARATE_BLUR_GROUP, SEPARATE_COMPOSE_BINDINGS as COMPOSE } from './separateWgsl.ts'

/**
 * THE PASSES AN IMAGE RUNS OVER THE FOG'S OWN TEXTURES (`separate.ts`): the textures held at a size
 * (`heldTargets`), the composition that writes them (`fogComposition`), the blur chain that builds
 * the colour texture's levels (`fogBlur`) and the upsample that lays them over the image
 * (`fogUpsample`), each reading the textures held (`current`) when it runs.
 */

/** The textures for `width` × `height`, `mips` levels, made on `kit` and made again when the size or
 *  the levels change; `forget` lets go of what was made over the textures let go. */
export function heldTargets(device: GPUDevice, kit: TargetKit, forget: () => void) {
  let targets: Targets | undefined
  function allocate(width: number, height: number, mips: number) {
    if (targets && targets.width === width && targets.height === height && targets.mips === mips)
      return targets
    release()
    return (targets = createSeparateTargets(device, kit, width, height, mips))
  }
  function release() {
    if (targets) releaseSeparateTargets(targets)
    targets = undefined
    forget()
  }
  return { allocate, release, current: () => targets!, peek: () => targets }
}

/** The composition's layout and its pipeline on a fog pass's layout (`composePipelines`). */
interface ComposePipelines {
  composeLayout: GPUBindGroupLayout
  composeFor: (fogLayout: GPUBindGroupLayout) => PreparedPipeline<GPURenderPipeline>
}

/** What the thin water shaded over the sky wrote, which the composition reads: its normals, its reflectance and the copy it refracts. */
export interface SkyWaterViews {
  readonly normals: GPUTextureView
  readonly specular: GPUTextureView
  readonly sceneColor: GPUTextureView
}

/** The composition into the textures `current`: its pass, the scattering's block and its group over
 *  the lit image it last read. */
export function fogComposition(
  device: GPUDevice,
  { composeLayout, composeFor }: ComposePipelines,
  current: () => Targets,
) {
  const { composeAttachments, composePass } = composePassOf()
  const scatter = uniformBlock(device, FOG_SEPARATE_PASS, 16)
  let composeGroup:
    { hdr: GPUTextureView; water: SkyWaterViews | undefined; group: GPUBindGroup } | undefined
  return {
    /** Whether the composition's pipeline on `fogLayout` is compiled, swapped in otherwise. */
    ready: (fogLayout: GPUBindGroupLayout, gate: LandingGate) =>
      programSwapped(device, composeFor(fogLayout), gate),
    draw(
      encoder: GPUCommandEncoder,
      fogLayout: GPUBindGroupLayout,
      fogGroup: GPUBindGroup,
      hdr: GPUTextureView,
      look: SeparateLook,
      water?: SkyWaterViews,
    ) {
      const t = current()
      scatter.words.f[0] = look.amountScale
      scatter.words.f[1] = look.amountPower
      scatter.send()
      if (composeGroup?.hdr !== hdr || composeGroup.water !== water) {
        const group = composeGroupOf(device, composeLayout, hdr, scatter.buffer, water)
        composeGroup = { hdr, water, group }
      }
      composeAttachments[0].view = t.colourFirst
      composeAttachments[1].view = t.sideView
      drawFullscreenTriangle(
        encoder,
        composePass,
        composeFor(fogLayout).get(),
        [fogGroup, composeGroup.group],
        look.width,
        look.height,
      )
    },
    forget: () => void (composeGroup = undefined),
    dispose: () => scatter.buffer.destroy(),
  }
}

/** The blur chain over the textures `current`, its values written again where the look or the levels
 *  moved; the temporal filter (`temporal`) writes the second level where asked. */
export function fogBlur(
  device: GPUDevice,
  temporal: ReturnType<typeof createFogTemporalGpu>,
  current: () => Targets,
) {
  // What the blur's buffers were last written for.
  let written: (SeparateLook & { mips: number }) | undefined
  return {
    run(encoder: GPUCommandEncoder, look: SeparateLook, filtered?: TemporalInput) {
      const t = current()
      const second = t.colourSecond
      const secondDone = !!filtered && !!second
      if (secondDone) temporal.run(encoder, t.colourFirst, second, t, look, filtered)
      if (blurValuesStale(written, t, look)) {
        writeBlurValues(device, t, look)
        written = { ...look, mips: t.mips }
      }
      if (t.steps.length) encodeBlurSteps(encoder, t, look, secondDone)
      return secondDone
    },
    forget: () => void (written = undefined),
  }
}

/** The upsample over the textures `current`, its pass over the lit image it loads and keeps. */
export function fogUpsample(upsample: PreparedPipeline<GPURenderPipeline>, current: () => Targets) {
  // The pass's view set at each image.
  const { target: upsampleAttachment, descriptor: upsamplePass } =
    loadedColourTarget(FOG_UPSAMPLE_PASS)
  return (encoder: GPUCommandEncoder, hdr: GPUTextureView, look: SeparateLook) => {
    const t = current()
    upsampleAttachment.view = hdr
    drawFullscreenTriangle(
      encoder,
      upsamplePass,
      upsample.get(),
      t.upsampleGroup,
      look.width,
      look.height,
    )
  }
}

/** Whether the blur's values were written for another look or other levels than `look` over `t`. */
const blurValuesStale = (
  written: (SeparateLook & { mips: number }) | undefined,
  t: Targets,
  look: SeparateLook,
) =>
  !written ||
  written.mips !== t.mips ||
  written.width !== look.width ||
  written.height !== look.height ||
  written.blurScale !== look.blurScale ||
  written.blurControl !== look.blurControl ||
  written.maxLuminance !== look.maxLuminance ||
  written.spread !== look.spread

/** The blur chain's steps of `t` in one pass, the first downsample left out where the temporal filter
 *  wrote the second level (`secondDone`). */
function encodeBlurSteps(
  encoder: GPUCommandEncoder,
  t: Targets,
  look: SeparateLook,
  secondDone: boolean,
) {
  const pass = encoder.beginComputePass({ label: FOG_BLUR_PASS })
  for (const { step, stage, group } of t.steps) {
    if (secondDone && step.kind === 'downsample' && step.level === 1) continue
    dispatchOn(
      pass,
      stage,
      group,
      ceilDiv(mipSide(look.width, step.level), SEPARATE_BLUR_GROUP),
      ceilDiv(mipSide(look.height, step.level), SEPARATE_BLUR_GROUP),
    )
  }
  pass.end()
}

/** The composition's pass: the colour texture's first level cleared to no fog (nothing added, the
 *  image kept whole) and the side texture, their views set at each image. */
function composePassOf() {
  const composeAttachments = [clearedAttachment([0, 0, 0, 1]), clearedAttachment([0, 1, 0, 0])]
  const composePass: GPURenderPassDescriptor = {
    label: FOG_SEPARATE_PASS,
    colorAttachments: composeAttachments,
  }
  return { composeAttachments, composePass }
}

/** The composition's group over the lit image `hdr`, the scattering's block `scatter` and what the water shaded over the sky wrote. */
const composeGroupOf = (
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  hdr: GPUTextureView,
  scatter: GPUBuffer,
  water?: SkyWaterViews,
) => {
  const none = (format: GPUTextureFormat) => zeroImage(device, format).createView()
  return device.createBindGroup({
    label: FOG_SEPARATE_PASS,
    layout,
    entries: [
      { binding: COMPOSE.sceneColor, resource: hdr },
      { binding: COMPOSE.scatter, resource: { buffer: scatter } },
      { binding: COMPOSE.waterNormals, resource: water?.normals ?? none(HDR_FORMAT) },
      { binding: COMPOSE.waterSurface, resource: water?.specular ?? none('rgba8uint') },
      { binding: COMPOSE.waterCopy, resource: water?.sceneColor ?? none(HDR_FORMAT) },
    ],
  })
}

/** Writes the values the blur's steps of `t` and the upsample read for `look`. */
function writeBlurValues(device: GPUDevice, t: Targets, look: SeparateLook) {
  const bytes = new Float32Array((t.steps.length * STEP_STRIDE) / 4 || 4)
  t.steps.forEach(({ step, offset }) => {
    // The level the step reads beside the one it writes: the one above, the same, the one below.
    const beside = step.level + (step.kind === 'downsample' ? -1 : step.kind === 'blend' ? 1 : 0)
    bytes.set(
      [
        look.blurScale,
        look.blurControl,
        look.maxLuminance,
        step.kind === 'blend' ? step.level : 0,
        mipSide(look.width, step.level),
        mipSide(look.height, step.level),
        mipSide(look.width, beside),
        mipSide(look.height, beside),
      ],
      offset / 4,
    )
  })
  device.queue.writeBuffer(t.stepBuffer, 0, bytes)
  device.queue.writeBuffer(
    t.upsampleLook,
    0,
    new Float32Array([look.spread, t.mips - 1, look.width / t.width, look.height / t.height]),
  )
}
