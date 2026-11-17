import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { zeroImage } from '../../gpu/core/standIns.ts'
import { postSamplers } from '../../gpu/core/postSamplers.ts'
import { preparedPipelines } from '../../gpu/core/preparedPipelines.ts'
import {
  fullscreenDescriptor,
  preparedPipeline,
  type PreparedPipeline,
} from '../../lighting/deferred/fullscreen.ts'
import {
  askedWhileLoading,
  programsSwapped,
  type LandingGate,
} from '../../lighting/deferred/compileLedger.ts'
import {
  computeSamplerEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import { DOWNSAMPLE_WGSL } from './downsampleWgsl.ts'
import { GAUSSIAN_WGSL } from './gaussianWgsl.ts'
import { DOWNSAMPLE_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'

/** The shader entry of each filter. */
type Entry = 'halve' | 'halveWide' | 'blurTaps'

/** The pipelines a reader of the filters needs: each filter's entry and the format it writes. */
export type FilterPairs = readonly (readonly [Entry, GPUTextureFormat])[]

/** The pipeline a pair names among a device's tables (`filterPrograms`): what its swap asks of each pair (`programsSwapped`). */
const pairProgram = (
  tables: Record<Entry, { of(format: GPUTextureFormat): PreparedPipeline<GPURenderPipeline> }>,
  [entry, format]: FilterPairs[number],
) => tables[entry].of(format)

/** The layouts of the filters' groups: the downsample's — an image, its sampler, the uniform — and
 *  the blur's, which reads a second image besides. */
function filterLayouts(device: GPUDevice) {
  const fragment = GPUShaderStage.FRAGMENT
  const entries = [
    computeTextureEntry(0, 'float', '2d', fragment),
    computeSamplerEntry(1, 'filtering', fragment),
    computeUniformEntry(2, {}, fragment),
  ]
  const layoutOf = (label: string, more: GPUBindGroupLayoutEntry[]) =>
    device.createBindGroupLayout({
      label: `${DOWNSAMPLE_PASS} ${label}`,
      entries: [...entries, ...more],
    })
  return {
    down: layoutOf('down', []),
    blur: layoutOf('blur', [computeTextureEntry(3, 'float', '2d', fragment)]),
  }
}

/**
 * The filters of the post chain's programs once a device: the downsample (`halve`, `halveWide`)
 * and the Gaussian blur's pass (`blurTaps`), each a pipeline prepared off the thread
 * (`PreparedPipeline`) at the format it writes, the layouts of their groups, and the bilinear
 * sampler, clamping to the edge, and the engine's zero image they share (`zeroImage`) — the image
 * an unused slot reads.
 * Both the bloom (`../../modules/effects/webgpuBloom.ts`) and the local exposure (`../finish/local.ts`)
 * filter through them, asking, preparing and waiting for their pipelines by `FilterPairs`; the local
 * exposure and the particles' pictures swap theirs in (`ahead`, `swapped`).
 */
export const filterPrograms = oncePerDevice((device: GPUDevice) => {
  const layouts = filterLayouts(device)
  const downLabel = `${DOWNSAMPLE_PASS} down`,
    blurLabel = `${DOWNSAMPLE_PASS} blur`
  const modules = {
    down: device.createShaderModule({ label: downLabel, code: DOWNSAMPLE_WGSL }),
    blur: device.createShaderModule({ label: blurLabel, code: GAUSSIAN_WGSL }),
  }
  // Each pipeline made at the first ask, then found by its format within its entry's table.
  const tableOf = (entry: Entry) => {
    const kind = entry === 'blurTaps' ? 'blur' : 'down'
    const [module, layout] = [modules[kind], layouts[kind]]
    return preparedPipelines((format: GPUTextureFormat) => {
      const label = `${DOWNSAMPLE_PASS} ${entry} ${format}`
      const targets = [{ format }]
      return preparedPipeline(
        device,
        fullscreenDescriptor(device, module, layout, entry, targets, label),
      )
    })
  }
  const tables = {
    halve: tableOf('halve'),
    halveWide: tableOf('halveWide'),
    blurTaps: tableOf('blurTaps'),
  }
  const empty = zeroImage(device, HDR_FORMAT)
  return {
    layouts,
    /** The pipeline of `entry` writing `format`. */
    pipeline: (entry: Entry, format: GPUTextureFormat) => tables[entry].of(format),
    /** Asks the pipelines `pairs` name off the thread, the frames held until they landed. */
    ask(pairs: FilterPairs) {
      for (const [entry, format] of pairs) tables[entry].of(format).ask()
    },
    /** The pipelines `pairs` name, known ahead of the image that draws through them: each asked
     *  while `device`'s session has not shown its first image, which waits for it, started after
     *  it, no frame held (`askedWhileLoading`). */
    ahead(pairs: FilterPairs) {
      for (const [entry, format] of pairs) askedWhileLoading(device, tables[entry].of(format))
    },
    /** Whether the pipelines `pairs` name are compiled, each missing one swapped in
     *  (`programSwapped`): asked for the session's first image, which waits for it; started after
     *  it, no frame held — the image drawn without what reads it —, a page's read waiting for it and
     *  its landing telling `gate`, so a view at rest is drawn again with it. Every one followed,
     *  whatever the others answer; compiled ones are only read. */
    swapped: (pairs: FilterPairs, gate: LandingGate) =>
      programsSwapped(device, tables, pairs, pairProgram, gate),
    /** Whether the pipelines `pairs` name are compiled. */
    ready(pairs: FilterPairs) {
      for (const [entry, format] of pairs) if (!tables[entry].of(format).ready) return false
      return true
    },
    /** Resolves once the pipelines `pairs` name are compiled. */
    prepare: (pairs: FilterPairs) =>
      Promise.all(pairs.map(([entry, format]) => tables[entry].of(format).prepare())),
    /** Bilinear, clamping to the edge (`postSamplers`). */
    clamped: postSamplers(device).clamped,
    /** A 1 × 1 image of zeros: what an unused slot of a group is bound to. */
    empty: empty.createView(),
  }
})
