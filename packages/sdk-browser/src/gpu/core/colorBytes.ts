import { alignUp } from '../../../../math/src/scalar/integers.ts'

/**
 * The colour bytes per sample the attachments `formats` take, as WebGPU checks them against
 * `maxColorAttachmentBytesPerSample`: each cost aligned to its own alignment, summed in order.
 * A format missing from the table throws, so a new target cannot be counted as free.
 */
export function colorBytesPerSample(formats: readonly (GPUTextureFormat | undefined)[]) {
  let total = 0
  for (const format of formats) {
    if (!format) continue
    const entry = COLOR_TARGET_COST[format]
    if (!entry) throw new Error(`no colour byte cost for ${format}`)
    const [cost, alignment] = entry
    total = alignUp(total, alignment) + cost
  }
  return total
}

/** Whether a device of `limits` holds the colour targets `formats` in one pass: their bytes a sample
 *  (`colorBytesPerSample`) within its `maxColorAttachmentBytesPerSample`. A stage whose targets it does
 *  not hold draws them in passes that each fit (`../../blend/frontStage.ts`). */
export const holdsColorTargets = (
  limits: Pick<GPUSupportedLimits, 'maxColorAttachmentBytesPerSample'>,
  formats: readonly (GPUTextureFormat | undefined)[],
) => colorBytesPerSample(formats) <= limits.maxColorAttachmentBytesPerSample

/**
 * WebGPU's render target pixel byte cost and alignment of every colour format a device renders to
 * without a feature, and of the 11-11-10 float its feature makes renderable (the spec's texture format
 * capabilities table): the one table the engine decides a pass's split by (`holdsColorTargets`) and the
 * kit's device checks a pass against (`tests/kit/fakeDevice/pipelineRules.ts`). An 8-bit four-channel
 * normalized format costs 8, not 4; an integer one 4.
 */
const COLOR_TARGET_COST: Partial<Record<GPUTextureFormat, [cost: number, alignment: number]>> = {
  r8unorm: [1, 1],
  r8uint: [1, 1],
  r8sint: [1, 1],
  rg8unorm: [2, 1],
  rg8uint: [2, 1],
  rg8sint: [2, 1],
  rgba8unorm: [8, 1],
  'rgba8unorm-srgb': [8, 1],
  rgba8uint: [4, 1],
  rgba8sint: [4, 1],
  bgra8unorm: [8, 1],
  'bgra8unorm-srgb': [8, 1],
  r16uint: [2, 2],
  r16sint: [2, 2],
  r16float: [2, 2],
  rg16uint: [4, 2],
  rg16sint: [4, 2],
  rg16float: [4, 2],
  rgba16uint: [8, 2],
  rgba16sint: [8, 2],
  rgba16float: [8, 2],
  r32uint: [4, 4],
  r32sint: [4, 4],
  r32float: [4, 4],
  rg32uint: [8, 4],
  rg32sint: [8, 4],
  rg32float: [8, 4],
  rgba32uint: [16, 4],
  rgba32sint: [16, 4],
  rgba32float: [16, 4],
  rgb10a2uint: [4, 4],
  rgb10a2unorm: [8, 4],
  rg11b10ufloat: [8, 4],
}
