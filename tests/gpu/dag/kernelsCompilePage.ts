// The engine's own build of the DAG selection stages (`createDagStages`, `stages.ts`) on the
// machine's device, for each text: the stages `kernels-compile.gpu.ts` validates are the ones the
// engine builds, never a hand copy.
import { createDagStages } from '../../../packages/sdk-browser/src/geometry/dag/stages.ts'
import { dagArmLayout } from '../../../packages/sdk-browser/src/geometry/dag/arm.ts'
import { dagBindEntries } from '../../../packages/sdk-browser/src/geometry/dag/shader/bindings.ts'
import { createCutOcclusion } from '../../../packages/sdk-browser/src/geometry/dag/occlusion.ts'
import { compiledTexts, refusal, type NamedText } from '../../kit/device/webgpuDevice.ts'

/** One text to compile, under its name. */
export type KernelText = NamedText

/** Each text compiled, then its stages built as the engine builds them: what the device refused of
 *  each, compiler errors then the stages'. */
export const compileKernels = (texts: KernelText[]) =>
  compiledTexts(texts, (device) => {
    const layout = device.createBindGroupLayout({ entries: dagBindEntries() })
    // The pyramid's group the stages that read it bind, as the engine makes it.
    const occlusion = createCutOcclusion(device)
    return {
      check: async (module) => [
        await refusal(device, 'stages', () =>
          createDagStages(device, layout, occlusion.layout, module, dagArmLayout(device)),
        ),
      ],
      dispose: () => occlusion.dispose(),
    }
  })
