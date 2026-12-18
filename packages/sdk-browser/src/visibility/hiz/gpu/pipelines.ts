import { HIZ_IMAGE_LEVEL0, HIZ_WITH_TRACE, HIZ_SHADER, hizBuildShader } from './shader.ts'
import { HIZ_PRIMED_BINDING, HIZ_PRIMED_BYTES, HIZ_PRIMED_SHADER } from './primedWgsl.ts'
import { hizBindEntries } from './bindEntries.ts'
import { buildComputeStage, preparedComputeStage } from '../../../gpu/core/computeStages.ts'
import { computeUniformEntry } from '../../../gpu/core/computeBindings.ts'
import { validated } from '../../../gpu/core/errorScope.ts'
import { shaderFailed } from '../../../gpu/core/shaderModule.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { HIZ_SLOT_WORDS } from './uniforms.ts'
import { hasWideAtomics } from '../../../gpu/core/wideAtomics.ts'
import { hizWorkEntries, hizWorkSource, hizWorkSourceEntries } from './workDepthSource.ts'
import { HIZ_SCENE_DEPTH_SOURCE, hizSceneDepthEntries } from './sceneDepthSource.ts'

/** The culling layer's build and the full build with the trace layers: the one kernel of the
 *  module of `code` compiled twice, the second specialized by `HIZ_WITH_TRACE`, on the groups
 *  `layouts`; none where the module does not compile. */
async function buildHizKernels(
  device: GPUDevice,
  layouts: readonly GPUBindGroupLayout[],
  code: string,
) {
  const module = device.createShaderModule({ code })
  if (await shaderFailed(module)) return undefined
  const stage = (constants?: Record<string, number>) =>
    buildComputeStage(device, layouts, module, 'buildHiz', constants)
  const [buildPipeline, fullPipeline] = await Promise.all([stage(), stage({ [HIZ_WITH_TRACE]: 1 })])
  return { buildPipeline, fullPipeline }
}

/**
 * The Hi-Z kernels — the culling layer's build and the full build with the trace layers, one kernel specialized (`HIZ_WITH_TRACE`) —
 * compiled under one device validation scope, once a device: every pyramid of the device shares
 * them, so a pyramid made later compiles nothing.
 */
export const createHizPipelines = oncePerDevice((device) =>
  validated(device, async () => {
    const layout = device.createBindGroupLayout({
      entries: hizBindEntries(HIZ_SLOT_WORDS * 4),
    })
    const kernels = await buildHizKernels(device, [layout], HIZ_SHADER)
    return kernels && { layout, ...kernels }
  }),
)

/**
 * The build of the primed pyramid (`hizShader`, primed): the culling layer's kernel with the push
 * of its level 0, on a layout of its own — the build's three bindings and the push's uniform —,
 * asked off the thread once a device, by the image that builds one (`hizPrime`). The images that
 * never prime compile nothing.
 */
export const hizPrimedPipeline = oncePerDevice((device) => {
  const layout = device.createBindGroupLayout({
    entries: [
      ...hizBindEntries(HIZ_SLOT_WORDS * 4),
      computeUniformEntry(HIZ_PRIMED_BINDING, { minBindingSize: HIZ_PRIMED_BYTES }),
    ],
  })
  const stage = preparedComputeStage(
    device,
    device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    device.createShaderModule({ code: HIZ_PRIMED_SHADER }),
    'buildHiz',
    undefined,
    'Trillion3D Hi-Z primed build',
  )
  return { layout, stage }
})

/**
 * The image's own build, over the visibility buffer (`workDepthSource.ts`): the culling layer's
 * kernel and the full one with the trace layers, on a layout of two groups — the pyramid's and the
 * buffer's —, compiled once a device with the device's own source (the 64-bit word or not). The
 * pyramid's other builds (the primed one, the one after the transparents' front pass) read level 0
 * and keep the kernels above.
 */
export const createHizWorkPipelines = oncePerDevice((device) =>
  validated(device, async () => {
    const wide = hasWideAtomics(device)
    const layout = device.createBindGroupLayout({ entries: hizWorkEntries(HIZ_SLOT_WORDS * 4) })
    const sourceLayout = device.createBindGroupLayout({ entries: hizWorkSourceEntries(wide) })
    const kernels = await buildHizKernels(
      device,
      [layout, sourceLayout],
      hizBuildShader(HIZ_IMAGE_LEVEL0, hizWorkSource(wide)),
    )
    return kernels && { layout, sourceLayout, ...kernels }
  }),
)

/** The label of the build over the scene's depth. */
const SCENE_DEPTH_BUILD = 'Trillion3D Hi-Z scene depth build'

/**
 * The build again over the scene's depth (`sceneDepthSource.ts`): the culling layer's kernel and
 * the full one with the trace layers, on a layout of two groups — the pyramid's with level 0
 * written, as the image's own build binds it (`hizWorkEntries`), and the depth's —, prepared off
 * the frame once a device, at the first ask of a raster that draws into the depth after the
 * image's build (`askHizSceneDepthBuild`): a session that draws none compiles none of it.
 */
export const hizSceneDepthPipelines = oncePerDevice((device) => {
  const layout = device.createBindGroupLayout({
    label: SCENE_DEPTH_BUILD,
    entries: hizWorkEntries(HIZ_SLOT_WORDS * 4),
  })
  const sourceLayout = device.createBindGroupLayout({
    label: SCENE_DEPTH_BUILD,
    entries: hizSceneDepthEntries(),
  })
  const pipeline = device.createPipelineLayout({ bindGroupLayouts: [layout, sourceLayout] })
  const module = device.createShaderModule({
    label: SCENE_DEPTH_BUILD,
    code: hizBuildShader(HIZ_IMAGE_LEVEL0, HIZ_SCENE_DEPTH_SOURCE),
  })
  const stage = (constants?: Record<string, number>) =>
    preparedComputeStage(device, pipeline, module, 'buildHiz', constants, SCENE_DEPTH_BUILD)
  return { layout, sourceLayout, build: stage(), full: stage({ [HIZ_WITH_TRACE]: 1 }) }
})

/** Asks the build over the scene's depth of `device` (`hizSceneDepthPipelines`), compiled off the
 *  thread, the frames held on it. */
export function askHizSceneDepthBuild(device: GPUDevice) {
  const { build, full } = hizSceneDepthPipelines(device)
  build.ask()
  full.ask()
}
