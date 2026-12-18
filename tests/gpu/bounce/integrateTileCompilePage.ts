// The page of `integrate-tile-compile.gpu.ts`: each text of the view probes' classified integration compiled on the machine's device and
// each of its entry points made a pipeline of, as the engine's texts are, never a hand copy.
import { compiledTexts, refusal, type NamedText } from '../../kit/device/webgpuDevice.ts'

/** One text to compile under its name, and the entry points to make pipelines of. */
export type ProgramText = NamedText & { entries: readonly string[] }

/** Each text compiled, then a pipeline made of each of its entry points, its layout the program's
 *  own: what the device refused of each, the compiler's errors then each entry point's pipeline's. */
export const compilePrograms = (texts: ProgramText[]) =>
  compiledTexts(texts, (device) => ({
    async check(module, { entries }) {
      const errors: (string | undefined)[] = []
      for (const entryPoint of entries)
        errors.push(
          await refusal(device, entryPoint, () =>
            device.createComputePipelineAsync({
              label: entryPoint,
              layout: 'auto',
              compute: { module, entryPoint },
            }),
          ),
        )
      return errors
    },
  }))
