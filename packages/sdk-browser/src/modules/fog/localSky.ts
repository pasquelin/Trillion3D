import type { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import type { SkyLightReadSet } from '../sky/read/engine.ts'
import { heldGroup } from '../../gpu/bind/bindIdentity.ts'
import { computeBufferEntry, computeUniformEntry } from '../../gpu/core/computeBindings.ts'
import { dispatchOn, startedComputeStage } from '../../gpu/core/computeStages.ts'
import { programSwapped, type LandingGate } from '../../lighting/deferred/compileLedger.ts'
import {
  LOCAL_SKY_BINDING as BINDING,
  LOCAL_SKY_PROGRAM,
  localPassOf,
  type FogSphereDiagnostics,
} from './localPrograms.ts'

const SKY_PASS: GPUComputePassDescriptor = { label: 'Trillion3D fog local volumes sky' }

/** The pass of one device: its layout and its pipeline, compiled off the frame from its making and swapped
 *  in by the images that run it (`encode`), and the bind group of the buffers it last ran over (made again
 *  only when one moved). A refusal to compile is said to the diagnostics last given (`localSkyOf`). */
function createLocalSky(device: GPUDevice) {
  const layout = device.createBindGroupLayout({
    entries: [
      computeBufferEntry(BINDING.air, 'storage'),
      computeUniformEntry(BINDING.harmonics),
      computeUniformEntry(BINDING.params),
    ],
  })
  const failed = (error: unknown): void =>
    sky.diag?.diagnosticFailure('fog-local-sky-failed', error)
  const stage = startedComputeStage(
    device,
    [layout],
    LOCAL_SKY_PROGRAM,
    'localSkyMain',
    'Trillion3D fog local volumes sky',
    failed,
  )
  const held = heldGroup()
  const sky = {
    /** Where a refusal to compile is said: the diagnostics of the runtime that last asked for the pass. */
    diag: undefined as FogSphereDiagnostics | undefined,
    /** Writes the sky light's term into `lights` in the run `steps`, from what `reads` reads it with: nothing
     *  while the pipeline is not compiled, swapped in meanwhile (`programSwapped`): asked for the session's
     *  first image, which waits for it, started after it, no frame held — the volumes lit without the sky's
     *  term until it lands —, a page's read waiting for it and its landing telling `gate`. */
    encode(steps: ComputeRun, gate: LandingGate, lights: GPUBuffer, reads: SkyLightReadSet) {
      if (!programSwapped(device, stage, gate)) return
      const { next } = held.identity
      next[0] = lights
      next[1] = reads.harmonics
      next[2] = reads.params
      if (held.identity.moved())
        held.group = device.createBindGroup({
          label: 'Trillion3D fog local volumes sky',
          layout,
          entries: [
            { binding: BINDING.air, resource: { buffer: lights } },
            { binding: BINDING.harmonics, resource: { buffer: reads.harmonics } },
            { binding: BINDING.params, resource: { buffer: reads.params } },
          ],
        })
      const pass = steps.pass(SKY_PASS)
      dispatchOn(pass, stage, held.group!, 1)
    },
  }
  return sky
}

/** The pass of `device`, made at the first image that has a fog sphere; `diag` hears a refusal to
 *  compile it. */
export const localSkyOf = localPassOf(createLocalSky)
