// WHAT THE SUITE BUILDS AT WEBGPU'S DEFAULTS. Where `TRILLION3D_GPU_SITES` names a directory, the kit's
// device at the default per-stage limits notes the engine's source lines on the way to every pipeline layout
// and pipeline it is asked for, and the process writes them there as it exits, one file a process:
// `scripts/check/gpu-sites.ts` lists the engine's creation sites none of them names — the programs no test
// builds on such a device, which the GPU error guard (`gpuErrors.ts`) never sees.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { engineFrames } from '../../scripts/check/gpu-sites.ts'
import { WEBGPU_DEFAULT_LIMITS } from './fakeDevice/limitRules.ts'

const into = process.env.TRILLION3D_GPU_SITES
const noted = new Set<string>()

/** Whether `limits` grant nothing past WebGPU's defaults: no count above one, no alignment below one. */
const atDefaults = (limits: Record<string, number> | undefined) =>
  Object.entries(WEBGPU_DEFAULT_LIMITS).every(([name, value]) => {
    const held = limits?.[name] ?? value
    return name.startsWith('min') ? held >= value : held <= value
  })

/** Notes the engine's lines of the call under way, on a device of `limits` at the defaults. */
export function noteGpuSite(limits: Record<string, number> | undefined) {
  if (!into || !atDefaults(limits)) return
  const depth = Error.stackTraceLimit
  Error.stackTraceLimit = 64
  const stack = new Error().stack ?? ''
  Error.stackTraceLimit = depth
  for (const frame of engineFrames(stack)) noted.add(frame)
}

if (into)
  process.on('exit', () => writeFileSync(join(into, `${process.pid}.txt`), [...noted].join('\n')))
