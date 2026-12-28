// The device side of the scene trace's WGSL proof (`scene-trace-wgsl.gpu.ts`): each text compiled on the machine's device, then its
// compute pipeline built over the layout the scene trace proof binds (`sceneTraceHeld.ts`): the cut's tables in group 0, the trace's
// library, the rays and the answers in group 1.
import { dagReadLayoutEntries } from '../../../packages/sdk-browser/src/geometry/dag/shader/bindings.ts'
import { computeBufferEntry } from '../../../packages/sdk-browser/src/gpu/core/computeBindings.ts'
import { sceneTraceLayoutEntries } from '../../../packages/sdk-browser/src/lighting/rays/sceneTrace/sceneTraceWgsl.ts'
import { compiledTexts, refusal, type NamedText } from '../../kit/device/webgpuDevice.ts'
import { RAYS_BINDING } from './sceneTraceRays.ts'

/** Each text compiled, then its pipeline built: what the device refused of each. */
export const compileTraces = (texts: NamedText[]) =>
  compiledTexts(texts, (device) => {
    const tables = device.createBindGroupLayout({ entries: dagReadLayoutEntries() })
    const own = device.createBindGroupLayout({
      entries: [
        ...sceneTraceLayoutEntries(0),
        computeBufferEntry(RAYS_BINDING, 'read-only-storage'),
        computeBufferEntry(RAYS_BINDING + 1, 'storage'),
      ],
    })
    const layout = device.createPipelineLayout({ bindGroupLayouts: [tables, own] })
    return {
      check: async (module) => [
        await refusal(device, 'pipeline', () =>
          device.createComputePipelineAsync({
            layout,
            compute: { module, entryPoint: 'traceRays' },
          }),
        ),
      ],
    }
  })
