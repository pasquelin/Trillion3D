import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { PI } from '../../../../../math/src/wgsl/constants.ts'
import {
  computeBufferEntry,
  computeSamplerEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../gpu/core/computeBindings.ts'
import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'
import type { askedPipelines } from '../../../lighting/deferred/askedPipelines.ts'
import { writeBlock } from './captureInputs.ts'
import { wholeCube } from './cubeViews.ts'
import { SKY_CUBE_WGSL, SKY_SAMPLING_WGSL } from './cubeWgsl.ts'
import { HARMONICS_GROUP, capturedSum, packHarmonics } from './irradianceWgsl.ts'
import {
  HARMONICS_SET_BYTES,
  HARMONICS_SET_VECTORS,
  IRRADIANCE_VECTORS,
  capturedIrradianceMip,
} from './layout.ts'
import type { SkyLightTargets } from './targets.ts'

/**
 * THE SKY LIGHT'S DIFFUSE LIGHT AS THE VIEW PROBES MEET IT: the sum of the captured cube (`capturedIrradianceMain`), each texel held as a probe
 * holds a ray (`spCompositeRay`): its strongest channel, in the light the programs read, is at most `viewProbeMaxRayIntensity`. A sun in the
 * sky's picture weighs then as little as it does in the probes' light, and the one over the other says how much of the sky they met.
 * Read by a planar reflection alone (`modules/planarReflections/environmentWgsl.ts`): nothing is compiled, made nor summed while the scene has
 * no mirror. The vectors lie past the light's own in its set (`IRRADIANCE_VECTORS`), in room the set held for its alignment.
 */

/** @internal The program's entry and its text, which its test runs. */
export const CAPPED_IRRADIANCE_ENTRY = 'cappedIrradianceMain'
/** @internal */
export const CAPPED_IRRADIANCE_CODE = wgslProgram(
  `/** \`cap\`: the light's colour over the intensity a ray is held to. */
struct CappedBlock{cap:vec3f,mip:u32,}
@group(0) @binding(0) var<uniform> block:CappedBlock;
@group(0) @binding(1) var source:texture_cube<f32>;
@group(0) @binding(2) var cubeSampler:sampler;
@group(0) @binding(3) var<storage,read_write> irradiance:array<vec4f,${HARMONICS_SET_VECTORS}>;
fn heldAsRay(radiance:vec3f)->vec3f{
 let seen=radiance*block.cap;
 return radiance/max(1.0,max(seen.x,max(seen.y,seen.z)));
}
${HARMONICS_GROUP}${packHarmonics(IRRADIANCE_VECTORS)}${capturedSum(CAPPED_IRRADIANCE_ENTRY, (radiance) => `heldAsRay(${radiance})`)}`,
  [PI, SKY_CUBE_WGSL, SKY_SAMPLING_WGSL],
)

const cappedIrradianceLayout = (device: GPUDevice) =>
  device.createBindGroupLayout({
    entries: [
      computeUniformEntry(0, { minBindingSize: 16 }),
      computeTextureEntry(1, 'float', 'cube'),
      computeSamplerEntry(2, 'filtering'),
      computeBufferEntry(3, 'storage', GPUShaderStage.COMPUTE),
    ],
  })

/** The capped sum's layout and its stage, compiled by `compute`. */
export function cappedIrradianceStage(
  device: GPUDevice,
  compute: ReturnType<typeof askedPipelines>['compute'],
) {
  const layout = cappedIrradianceLayout(device)
  const label = 'Trillion3D sky light capped harmonics'
  const module = device.createShaderModule({ label, code: CAPPED_IRRADIANCE_CODE })
  return { layout, stage: compute(module, layout, CAPPED_IRRADIANCE_ENTRY, label) }
}

/** The light's colour over the intensity a probe's ray is held to, a channel each. */
export type SkyRayCap = readonly [number, number, number]

/** The capped sum's program and layout, made at the first sum asked. */
export interface CappedProgram {
  readonly layout: () => GPUBindGroupLayout
  readonly pipeline: () => GPUComputePipeline | undefined
}

/** What the capped sum binds: its block and a group a set, made at the first sum and again for other targets. */
function cappedBindings(device: GPUDevice, program: CappedProgram) {
  let block: GPUBuffer | undefined
  let bound: { for: SkyLightTargets; groups: GPUBindGroup[] } | undefined
  /** The groups over `t`, and the block they read. */
  const over = (t: SkyLightTargets) => {
    const buffer = (block ??= uniformBuffer(device, 'Trillion3D sky light capped block', 16))
    if (bound?.for === t) return { block: buffer, groups: bound.groups }
    const source = wholeCube(t.captured)
    const groups = [0, 1].map((w) =>
      device.createBindGroup({
        layout: program.layout(),
        entries: [
          { binding: 0, resource: { buffer } },
          { binding: 1, resource: source },
          { binding: 2, resource: postSamplers(device).clamped },
          {
            binding: 3,
            resource: {
              buffer: t.harmonics,
              offset: w * HARMONICS_SET_BYTES,
              size: HARMONICS_SET_BYTES,
            },
          },
        ],
      }),
    )
    bound = { for: t, groups }
    return { block: buffer, groups }
  }
  return {
    over,
    dispose() {
      block?.destroy()
      block = bound = undefined
    },
  }
}

/** What sums the capped light of a capture's cubes: the cap followed (`follow`), the cube the captured one was last made for (`filled`), whether
 *  a set waits for a sum under the cap of now (`owes`), and the sum (`encode`). */
export function createCappedIrradiance(device: GPUDevice, program: CappedProgram) {
  const words = new Uint32Array(4)
  const floats = new Float32Array(words.buffer)
  /** The cap of now, an object of its own at each change; none, no mirror reads the sum. */
  let cap: SkyRayCap | undefined
  /** The cap each set was last summed under. */
  const summed: [SkyRayCap | undefined, SkyRayCap | undefined] = [undefined, undefined]
  let whole: 0 | 1 | undefined
  const bound = cappedBindings(device, program)
  return {
    follow(next: SkyRayCap | undefined) {
      if (!next) cap = undefined
      else if (!cap || next.some((channel, at) => channel !== cap![at]))
        cap = [next[0], next[1], next[2]]
    },
    /** The captured cube now holds what set `w` was summed from: the set's capped light is to sum again. */
    filled(w: 0 | 1) {
      whole = w
      summed[w] = undefined
    },
    /** Whether set `w` waits for its sum under the cap of now, its program landed. */
    owes: (w: 0 | 1) => !!cap && summed[w] !== cap && !!program.pipeline(),
    /** Whether the captured cube is the one set `w` is summed from. */
    holds: (w: 0 | 1) => whole === w,
    encode(pass: GPUComputePassEncoder, t: SkyLightTargets, w: 0 | 1) {
      floats.set(cap!)
      words[3] = capturedIrradianceMip(t.mips)
      const { block, groups } = bound.over(t)
      writeBlock(device, block, 0, words)
      pass.setPipeline(program.pipeline()!)
      pass.setBindGroup(0, groups[w]!)
      pass.dispatchWorkgroups(1)
      summed[w] = cap
    },
    dispose: bound.dispose,
  }
}
export type CappedIrradiance = ReturnType<typeof createCappedIrradiance>
