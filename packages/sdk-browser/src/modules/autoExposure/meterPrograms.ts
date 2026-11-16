import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { preparedComputeStage } from '../../gpu/core/computeStages.ts'
import {
  computeBufferEntry,
  computeSamplerEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import { compiledOrSwapped, type LandingGate } from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { filterPrograms, type FilterPairs } from '../../post/filters/filterPrograms.ts'
import { BASIC_SETUP_WGSL } from './basicWgsl.ts'
import { ADAPT_WGSL, MEASURE_WGSL } from './meterWgsl.ts'

/** The layouts of the meter's groups: the measure's — the image (the grid's last level for the
 *  basic one), the uniform, the measure's buffer, the metering mask and the sampler it is read
 *  through —, the basic method's setup and the update's. */
function meterLayouts(device: GPUDevice) {
  return {
    measureLayout: device.createBindGroupLayout({
      label: 'Trillion3D exposure measure',
      entries: [
        computeTextureEntry(0, 'unfilterable-float'),
        computeUniformEntry(1),
        computeBufferEntry(2, 'storage'),
        computeTextureEntry(3, 'float'),
        computeSamplerEntry(4, 'filtering'),
      ],
    }),
    setupLayout: device.createBindGroupLayout({
      label: 'Trillion3D exposure basic setup',
      entries: [
        computeTextureEntry(0, 'unfilterable-float'),
        computeStorageTextureEntry(1, HDR_FORMAT),
        computeUniformEntry(2),
      ],
    }),
    adaptLayout: device.createBindGroupLayout({
      label: 'Trillion3D exposure adapt',
      entries: [
        computeUniformEntry(0),
        computeBufferEntry(1, 'read-only-storage'),
        computeBufferEntry(2, 'storage'),
        computeUniformEntry(3),
      ],
    }),
  }
}

/**
 * The meter's programs once a device, compiled off the thread: the histogram of the image or the
 * basic method's setup and measure — the measure two entries of one module with the histogram's,
 * over one layout —, then the exposure they ask (`meterWgsl.ts`, `basicWgsl.ts`). They are asked
 * at each frame's entry of a view whose exposure is measured (`askExposurePrograms`, the code's
 * `ask`), those of its method alone: before the session's first image the frames are held on them,
 * after it they are swapped in, the image shown at the exposure the CPU knows until they landed; a
 * compile the device refuses leaves the image at the exposure it had.
 */
export const meterPrograms = oncePerDevice((device: GPUDevice) => {
  const layouts = meterLayouts(device)
  const stage = (
    label: string,
    module: GPUShaderModule,
    layout: GPUBindGroupLayout,
    entryPoint: string,
  ) =>
    preparedComputeStage(
      device,
      device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      module,
      entryPoint,
      undefined,
      label,
    )
  const measureLabel = 'Trillion3D exposure measure'
  const setupLabel = 'Trillion3D exposure basic setup'
  const adaptLabel = 'Trillion3D exposure adapt'
  const measureModule = device.createShaderModule({ label: measureLabel, code: MEASURE_WGSL })
  const setupModule = device.createShaderModule({ label: setupLabel, code: BASIC_SETUP_WGSL })
  const adaptModule = device.createShaderModule({ label: adaptLabel, code: ADAPT_WGSL })
  return {
    ...layouts,
    measure: stage(measureLabel, measureModule, layouts.measureLayout, 'measure'),
    basic: stage(
      'Trillion3D exposure basic measure',
      measureModule,
      layouts.measureLayout,
      'measureBasic',
    ),
    setup: stage(setupLabel, setupModule, layouts.setupLayout, 'basicSetup'),
    adapt: stage(adaptLabel, adaptModule, layouts.adaptLayout, 'adapt'),
  }
})

/** The meter's programs (`meterPrograms`). */
export type MeterPrograms = ReturnType<typeof meterPrograms>

/** The programs the meter runs for each method, two lists made once a device: the basic method's
 *  setup, measure and update; the histogram's measure and update. */
const methodPrograms = oncePerDevice((device: GPUDevice) => {
  const programs = meterPrograms(device)
  return {
    basic: Object.freeze([programs.setup, programs.basic, programs.adapt]),
    histogram: Object.freeze([programs.measure, programs.adapt]),
  }
})

/** The programs the meter runs on `device` for the method `basic` or not (`methodPrograms`): an
 *  image's entry reads one of the two lists, making none. */
const programsOf = (device: GPUDevice, basic: boolean) => {
  const lists = methodPrograms(device)
  return basic ? lists.basic : lists.histogram
}

/** The filters the scene's chain is drawn with, which either method reads: the half-size image the
 *  histogram reads and the levels under it the basic method's grid is drawn from
 *  (`../../post/filters/sceneChain.ts`, `../../post/filters/downsampleChain.ts`). */
const SCENE_FILTERS: FilterPairs = [
  ['halve', HDR_FORMAT],
  ['halveWide', HDR_FORMAT],
]

/** Asks the meter's programs of `device` for the method `basic` or not off the frame, and the
 *  filters the scene's chain is drawn with, each swapped in (`compiledOrSwapped`): asked before the
 *  session's first image, which waits for them, started after it with no frame held — the image
 *  shown at the exposure the CPU knows until they landed (`encodeExposure`) —, a landing telling
 *  `gate`, so a view at rest is drawn again with the measure. */
export function askExposurePrograms(device: GPUDevice, basic: boolean, gate: LandingGate) {
  const programs = programsOf(device, basic)
  for (let at = 0; at < programs.length; at++)
    compiledOrSwapped(device, programs[at], gate, CAUSE.programLanded)
  const filters = filterPrograms(device)
  for (let at = 0; at < SCENE_FILTERS.length; at++) {
    const [entry, format] = SCENE_FILTERS[at]
    compiledOrSwapped(device, filters.pipeline(entry, format), gate, CAUSE.programLanded)
  }
}

/** Whether the programs the meter runs for the method `basic` or not are compiled: a plain walk,
 *  read at every image that measures. */
export function exposureProgramsReady(device: GPUDevice, basic: boolean) {
  const programs = programsOf(device, basic)
  for (let at = 0; at < programs.length; at++) if (!programs[at].ready) return false
  return filterPrograms(device).ready(SCENE_FILTERS)
}
