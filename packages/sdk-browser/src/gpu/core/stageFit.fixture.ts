import { stageStorageGranted } from './stageStorage.ts'

/** The kinds a stage counts against its device, by the limit each is held to and WebGPU's guarantee of it where a device lists
 *  none: sampled textures, samplers, storage textures, uniform buffers (storage buffers are the stage's own grant,
 *  `stageStorageGranted`). */
const KINDS = [
  ['sampled textures', 'maxSampledTexturesPerShaderStage', 16],
  ['samplers', 'maxSamplersPerShaderStage', 16],
  ['storage textures', 'maxStorageTexturesPerShaderStage', 4],
  ['uniform buffers', 'maxUniformBuffersPerShaderStage', 12],
  ['storage buffers', '', 8],
] as const
type Kind = (typeof KINDS)[number][0]

/** The kind an entry takes of its stage. */
function kindOf(entry: GPUBindGroupLayoutEntry): Kind | undefined {
  if (entry.texture) return 'sampled textures'
  if (entry.sampler) return 'samplers'
  if (entry.storageTexture) return 'storage textures'
  if (!entry.buffer) return undefined
  return (entry.buffer.type ?? 'uniform') === 'uniform' ? 'uniform buffers' : 'storage buffers'
}

const STAGES = [
  ['vertex', 1],
  ['fragment', 2],
] as const

/**
 * What a render pipeline over the groups `groups` (each group's layout entries, in order) binds past what `device` grants a stage, one
 * line a stage and kind ("29 sampled textures in the fragment stage of 26"); none where it fits. The units' counter of the layouts the
 * engine makes (`waterFit.test.ts`: every water pipeline on every rung of the grant ladder), the storage buffers held to the engine's own
 * grant of each stage (`stageStorageGranted`).
 */
export function stagePastLimits(
  device: Pick<GPUDevice, 'limits'>,
  groups: readonly (readonly GPUBindGroupLayoutEntry[])[],
) {
  const past: string[] = []
  for (const [stage, bit] of STAGES) {
    const counts = new Map<Kind, number>()
    for (const entries of groups)
      for (const entry of entries) {
        const kind = (entry.visibility & bit) !== 0 ? kindOf(entry) : undefined
        if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1)
      }
    for (const [kind, limit, guaranteed] of KINDS) {
      const count = counts.get(kind) ?? 0,
        granted = limit
          ? ((device.limits as unknown as Record<string, number> | undefined)?.[limit] ??
            guaranteed)
          : stageStorageGranted(device, stage)
      if (count > granted) past.push(`${count} ${kind} in the ${stage} stage of ${granted}`)
    }
  }
  return past
}
