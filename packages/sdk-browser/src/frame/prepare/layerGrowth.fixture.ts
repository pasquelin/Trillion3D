// A session whose device answers, as a test asks, the compiles of the raster bins and the
// visibility uniforms the coplanar layers' grant asks (`layerGrowth.ts`): shared by the tests of the
// grant (`layerGrowth.test.ts`) and of the requests that join, overtake or retry it
// (`layerGrowthRequests.test.ts`).
import { session } from '../../placement/append/appendSession.fixture.ts'
import { visUniformLayout } from '../../gpu/bind/bindLayout.ts'
import { visUniformSlots } from '../../visibility/passes/uniforms.ts'

/** A session whose device answers the compiles of the bins' stages asked from now on as `answer`
 *  says: `held`, each one waiting for `release`; `refused`, rejected. It refuses, out of memory, the
 *  visibility uniforms of more slots than `uniformSlots`, counting those asked and refused;
 *  `modules` counts the bins' modules made, `said` the engine's diagnostics by phase. */
export async function binsAnswered() {
  const bins = {
    answer: 'given' as 'given' | 'held' | 'refused',
    waiting: [] as (() => void)[],
    uniformSlots: Infinity,
    uniformsAsked: 0,
    uniformsRefused: 0,
    modules: 0,
    said: [] as string[],
  }
  const world = await session(1_000, (device) => {
    const make = device.createShaderModule.bind(device),
      buffer = device.createBuffer.bind(device),
      pop = device.popErrorScope.bind(device)
    let refuse = false
    device.createShaderModule = (descriptor) => {
      if (descriptor.label === 'Trillion3D raster bins') bins.modules++
      return make(descriptor)
    }
    const most = (slots: number) =>
      visUniformLayout(device.limits, visUniformSlots({ drawLayerSlots: slots })).bytes
    device.createBuffer = (descriptor) => {
      const { uniformSlots } = bins,
        uniform = descriptor.label === 'Trillion3D visibility uniforms'
      if (uniform) bins.uniformsAsked++
      if (uniform && Number.isFinite(uniformSlots) && descriptor.size > most(uniformSlots)) {
        refuse = true
        bins.uniformsRefused++
      }
      return buffer(descriptor)
    }
    // The scope that made a refused uniform answers out of memory.
    device.popErrorScope = async () => {
      const error = await pop()
      if (!refuse || error) return error
      refuse = false
      return new GPUOutOfMemoryError('refused')
    }
    // Every compute pipeline compiled off the thread, as a browser compiles them.
    const later = async (descriptor: GPUComputePipelineDescriptor) =>
      device.createComputePipeline(descriptor)
    device.createComputePipelineAsync = ((descriptor: GPUComputePipelineDescriptor) => {
      if (descriptor.compute.module.label !== 'Trillion3D raster bins' || bins.answer === 'given')
        return later(descriptor)
      if (bins.answer === 'refused') return Promise.reject(new Error('refused'))
      return new Promise((resolve) => bins.waiting.push(() => resolve(later(descriptor))))
    }) as GPUDevice['createComputePipelineAsync']
  })
  const release = () => {
    bins.answer = 'given'
    for (const go of bins.waiting.splice(0)) go()
  }
  const told = world.rt.diag.engineDiagnostic.bind(world.rt.diag)
  world.rt.diag.engineDiagnostic = (phase, ...rest) => (bins.said.push(phase), told(phase, ...rest))
  return { world, bins, release }
}
