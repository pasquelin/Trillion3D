import { ComputeRun } from '../../../gpu/core/lazyComputePass.ts'
import {
  BLOCK_STRIDE,
  CUBE_FACES,
  FILTER_GROUP_SIDE,
  capturedIrradianceMip,
  groupsOver,
  irradianceMip,
} from './layout.ts'
import { writeBlock } from './captureInputs.ts'
import type { CappedIrradiance } from './cappedIrradiance.ts'
import type { cubeFilterStages } from './cubeFilterPipelines.ts'
import type { SkyLightTargets } from './targets.ts'

/**
 * THE CAPTURE'S COMPUTE STAGES over the cube: the mips, the filter by roughness and the harmonics'
 * sum, from the filtered cube (the real-time capture's) or from the captured cube's mips before the
 * filter (a captured scene's, a specified cubemap's). Each dispatch reads a block of the filter
 * buffer at a slot of its own, `slot` counting them in a frame (`beginFrame`).
 */
/** What the mips and the filter read of a capture's targets: the cube's side and mips, the block of the filter and the bind groups of the
 *  passes — the downsample of each mip, the convolve of each filtered cube (`w`) and mip — which the sky light's targets and a cube
 *  capture's array both make. */
export type FilterTargets = Pick<SkyLightTargets, 'width' | 'mips'> & {
  readonly blocks: Pick<SkyLightTargets['blocks'], 'filter'>
  readonly groups: {
    readonly downsample: readonly (GPUBindGroup | undefined)[]
    readonly convolve: readonly (readonly GPUBindGroup[])[]
  }
}

/** The four stages of the cube's passes (`cubeFilterStages`). */
export type FilterPipelines = ReturnType<typeof cubeFilterStages>

export interface FilterStage {
  readonly device: GPUDevice
  /** The stages that follow one another, one compute pass but on a frame timed per pass: begun on
   *  the frame's encoder by the caller (`encodeRealTime`, `finishCapture`). */
  readonly steps: ComputeRun
  readonly pipelines: FilterPipelines
  /** The next free slot of the filter blocks. */
  slot: number
  readonly words: Uint32Array
  /** The sky light's second sum (`cappedIrradiance.ts`); none for a cube capture's cubes. */
  readonly capped?: CappedIrradiance
}

export const createFilterStage = (
  device: GPUDevice,
  pipelines: FilterPipelines,
  capped?: CappedIrradiance,
): FilterStage => ({
  device,
  steps: new ComputeRun(),
  pipelines,
  slot: 0,
  words: new Uint32Array(4),
  capped,
})

const MIPS_PASS: GPUComputePassDescriptor = { label: 'Trillion3D sky light mips' }
const FILTER_PASS: GPUComputePassDescriptor = { label: 'Trillion3D sky light filter' }
const HARMONICS_PASS: GPUComputePassDescriptor = { label: 'Trillion3D sky light harmonics' }

/** A filtering block's slot, written: `mip`, the cube's mips, the first face. */
function filterSlot(stage: FilterStage, t: FilterTargets, mip: number, faceFirst: number) {
  stage.words.set([mip, t.mips, faceFirst, 0])
  const at = stage.slot++ * BLOCK_STRIDE
  writeBlock(stage.device, t.blocks.filter, at, stage.words)
  return at
}

/** Mips `mipFirst` to `mipLast` in the pass `label`, each by `pipeline` over `groups[mip]`, faces
 *  `faceFirst` for `faceCount`. */
function encodeMips(
  stage: FilterStage,
  t: FilterTargets,
  label: GPUComputePassDescriptor,
  pipeline: GPUComputePipeline | undefined,
  groups: readonly (GPUBindGroup | undefined)[],
  mipFirst: number,
  mipLast: number,
  faceFirst: number,
  faceCount: number,
) {
  if (!pipeline) return
  const pass = stage.steps.pass(label)
  pass.setPipeline(pipeline)
  for (let mip = mipFirst; mip <= mipLast; mip++) {
    pass.setBindGroup(0, groups[mip]!, [filterSlot(stage, t, mip, faceFirst)])
    const side = groupsOver(t.width >> mip, FILTER_GROUP_SIDE)
    pass.dispatchWorkgroups(side, side, faceCount)
  }
}

/** Mips `1` to the last of the captured cube, each from the one above. */
export const mipChain = (stage: FilterStage, t: FilterTargets) =>
  encodeMips(
    stage,
    t,
    MIPS_PASS,
    stage.pipelines.downsample.get(),
    t.groups.downsample,
    1,
    t.mips - 1,
    0,
    CUBE_FACES,
  )

/** Mips `mipFirst` to `mipLast` of filtered cube `w`, faces `faceFirst` for `faceCount`. */
export const filter = (
  stage: FilterStage,
  t: FilterTargets,
  w: number,
  mipFirst: number,
  mipLast: number,
  faceFirst: number,
  faceCount: number,
) =>
  encodeMips(
    stage,
    t,
    FILTER_PASS,
    stage.pipelines.convolve.get(),
    t.groups.convolve[w],
    mipFirst,
    mipLast,
    faceFirst,
    faceCount,
  )

/** The harmonics' sum over `group`, reading the cube at `mip`, set `w`; then, in the same pass, the capped one a mirror reads. */
function sumHarmonics(
  stage: FilterStage,
  t: SkyLightTargets,
  mip: number,
  pipeline: GPUComputePipeline | undefined,
  group: GPUBindGroup,
  w: 0 | 1,
) {
  if (!pipeline) return
  stage.words.set([mip, 0, 0, 0])
  writeBlock(stage.device, t.blocks.irradiance, 0, stage.words)
  const pass = stage.steps.pass(HARMONICS_PASS)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  pass.dispatchWorkgroups(1)
  stage.capped?.filled(w)
  if (stage.capped?.owes(w)) stage.capped.encode(pass, t, w)
}

/** The capped sum of set `w` made alone, its cube at rest: the cap moved since — the setting, the light's colour, a first mirror. Whether it was:
 *  not where nothing is owed, nor where the captured cube holds the other set's. */
export function followCapped(
  stage: FilterStage,
  encoder: GPUCommandEncoder,
  t: SkyLightTargets,
  w: 0 | 1,
) {
  const { capped } = stage
  if (!capped?.owes(w) || !capped.holds(w)) return false
  stage.steps.begin(encoder)
  capped.encode(stage.steps.pass(HARMONICS_PASS), t, w)
  stage.steps.end()
  return true
}

/** The harmonics set `w` from filtered cube `w`. */
export const harmonics = (stage: FilterStage, t: SkyLightTargets, w: 0 | 1) =>
  sumHarmonics(
    stage,
    t,
    irradianceMip(t.width),
    stage.pipelines.irradiance.get(),
    t.groups.irradiance[w],
    w,
  )

/** The harmonics set `w` from the captured cube's mips, which are made (`mipChain`). */
const capturedHarmonics = (stage: FilterStage, t: SkyLightTargets, w: 0 | 1) =>
  sumHarmonics(
    stage,
    t,
    capturedIrradianceMip(t.mips),
    stage.pipelines.capturedIrradiance.get(),
    t.groups.capturedIrradiance[w],
    w,
  )

/** The mips of the captured cube, the harmonics set `w` summed from them and the filtered cube
 *  `w`: the end of a specified cubemap's capture and of a captured scene's. */
export function finishCapture(
  stage: FilterStage,
  encoder: GPUCommandEncoder,
  t: SkyLightTargets,
  w: 0 | 1,
) {
  stage.steps.begin(encoder)
  mipChain(stage, t)
  capturedHarmonics(stage, t, w)
  filter(stage, t, w, 0, t.mips - 1, 0, CUBE_FACES)
  stage.steps.end()
}
