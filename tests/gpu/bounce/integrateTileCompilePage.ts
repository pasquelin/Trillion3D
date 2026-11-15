// The page of `integrate-tile-compile.gpu.ts`: each text of the screen probes' classified integration compiled on the machine's device and
// each of its entry points made a pipeline of, as the engine's texts are, never a hand copy.
import { shaderErrors } from '../../../packages/sdk-browser/src/gpu/core/shaderModule.ts'
import { validationScope } from '../../../packages/sdk-browser/src/gpu/core/errorScope.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'

/** One text to compile under its name, and the entry points to make pipelines of. */
export type ProgramText = { name: string; code: string; entries: readonly string[] }
/** What the device refused of one text: the compiler's errors, then each entry point's pipeline's. */
export type ProgramVerdict = { name: string; errors: string[] }

/** The pipeline of `entryPoint` of `module`, its layout the program's own: the error that refused it, none where it was made. */
async function pipelineError(device: GPUDevice, module: GPUShaderModule, entryPoint: string) {
  const { error } = await validationScope(device, () =>
    device.createComputePipelineAsync({
      label: entryPoint,
      layout: 'auto',
      compute: { module, entryPoint },
    }),
  ).catch((refused: Error) => ({ error: refused }))
  return error ? `${entryPoint}: ${error.message}` : undefined
}

export async function compilePrograms(texts: ProgramText[]) {
  const gpu = await openGpuDevice()
  if (!gpu) throw new Error('WebGPU must be available')
  const { device } = gpu
  const verdicts: ProgramVerdict[] = []
  for (const { name, code, entries } of texts) {
    // Under its own scope, so a refused text leaves nothing to the device's uncaptured errors.
    const { value: module } = await validationScope(device, () =>
      device.createShaderModule({ label: name, code }),
    )
    const errors = (await shaderErrors(module)).map((message) => `module: ${message.message}`)
    for (const entry of entries) {
      const error = await pipelineError(device, module, entry)
      if (error) errors.push(error)
    }
    verdicts.push({ name, errors })
  }
  const { complet: adapter } = await gpu.fermer()
  return { adapter, verdicts, uncaptured: gpu.errors }
}
