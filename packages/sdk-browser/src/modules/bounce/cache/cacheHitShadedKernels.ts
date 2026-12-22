import {
  heldMakerOf,
  oncePerDeviceOverPrograms,
  sceneMaskKey,
} from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { sceneMaskedLayoutEntries } from '../../../lighting/rays/sceneTrace/sceneMaskWgsl.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { oncePerDevice, oncePerDeviceKey } from '../../../gpu/core/oncePerDevice.ts'
import { groupWidth, groupWidthConstants } from '../../../gpu/dispatch/grid.ts'
import { allStarted, startedComputeStagesOver } from '../../../gpu/core/computeStages.ts'
import type { LandingGate } from '../../../lighting/deferred/compileLedger.ts'
import {
  litHostLayoutOf,
  litListKernels,
  litPipelinesOf,
} from '../../../lighting/reflections/hitShading/kernels.ts'
import { CACHE_TRACED_SCENE, cacheTracedLayouts } from './cacheBindings.ts'
import {
  cacheLitCompactEntries,
  cacheLitCompactProgram,
  cacheLitDirectEntries,
  cacheLitDirectProgram,
  cacheLitFinishEntries,
  cacheLitFinishProgram,
} from './cacheHitShadedWgsl.ts'
import { TRACE_ENTRY, startedTracedKernel } from './cacheKernels.ts'
import { cacheTracedProgramOf } from './cacheTraceWgsl.ts'

const layoutOf = (label: string, entries: () => GPUBindGroupLayoutEntry[]) =>
  litHostLayoutOf('probe cache', label, entries)
/** The layouts of the passes' group 0, once a device (the second pass's once a device and a format of the cache's light). */
export const cacheLitCompactLayout = layoutOf('compaction', cacheLitCompactEntries)
export const cacheLitDirectLayout = layoutOf('direct', cacheLitDirectEntries)
export const cacheLitFinishLayout = oncePerDeviceKey((device: GPUDevice, light: LightAtlasFormat) =>
  device.createBindGroupLayout({
    label: 'Trillion3D probe cache hit shading finish',
    entries: cacheLitFinishEntries(light),
  }),
)
/** The layout of the scene trace's group in the first pass. */
export const cacheLitSceneLayout = layoutOf('scene', () =>
  sceneMaskedLayoutEntries(CACHE_TRACED_SCENE.first),
)

/** The compaction's stages, compiled once a device: its text depends neither on the maps' light format nor on the graph masks. */
const compactStages = oncePerDevice((device: GPUDevice) =>
  startedComputeStagesOver(
    device,
    'Trillion3D probe cache hit shading compaction',
    [cacheLitCompactLayout(device)],
    cacheLitCompactProgram(),
    ['cacheLitCompact', 'cacheLitReset'],
    groupWidthConstants(groupWidth(device.limits)),
  ),
)

/** The first pass's stages, compiled once a device and a set of graph masks: its text does not depend on the maps' light format. */
const directStages = oncePerDeviceOverPrograms((device: GPUDevice, _: string, programs) =>
  startedComputeStagesOver(
    device,
    `Trillion3D probe cache hit shading direct ${sceneMaskKey(programs)}`,
    [cacheLitDirectLayout(device), cacheLitSceneLayout(device)],
    cacheLitDirectProgram(programs),
    ['cacheLitDirect'],
  ),
)

/**
 * THE KERNELS OF A PROBE HOST'S HIT SHADING as the list's passes read them (`LitListKernels`) — the probe cache's and the view
 * probes': the trace that marks the hits to light (`startedTracedKernel`) and the passes that light them (`litListKernels`),
 * ready, pending and started together (`started`, #1677); the passes' pipelines read as every host's are (`litPipelinesOf`).
 */
export function tracedLitKernels<C extends string, D extends string, F extends string>(
  traced: ReturnType<typeof startedTracedKernel>,
  passes: ReturnType<typeof litListKernels<C, D, F>>,
  entries: { readonly reset?: C; readonly compact: C; readonly direct: D; readonly finish: F },
) {
  const parts = [traced, passes]
  return litPipelinesOf(passes, entries, {
    traced,
    get ready() {
      return traced.ready && passes.ready
    },
    get pending() {
      return traced.pending || passes.pending
    },
    /** Whether the trace and the passes are compiled, each started while it is not, no image held (`allStarted`): what the
     *  bounce's holds ask (`isStarted`, #1677). */
    started: (gate: LandingGate) => allStarted(parts, gate),
  })
}

/**
 * THE KERNELS OF THE PROBE CACHE'S HIT SHADING for the maps' light format `light` over a set of graph masks, compiled together off the frame (`ready`): the trace through the triangles that marks the hits to light, the compaction of the marks (and the emptying of
 * the list before each slice), the list's passes shared with the reflections (the arguments, the unsorted hand-over, the sort by material), the first pass and the second. One consumer of the mask hold, so that the trace that marks and the passes that light always run on the
 * same set of programs.
 */
const kernelsOver = oncePerDeviceOverPrograms(
  (device: GPUDevice, light: LightAtlasFormat, programs) => {
    const label = `Trillion3D probe cache hit shading ${light}|${sceneMaskKey(programs)}`
    const traced = startedTracedKernel(
      device,
      `${label} trace`,
      cacheTracedLayouts(light, true).map((entries, at) =>
        device.createBindGroupLayout({ label: `${label} trace group ${at}`, entries }),
      ),
      cacheTracedProgramOf(light, programs, true),
      TRACE_ENTRY,
      true,
    )
    const passes = litListKernels(device, label, {
      compact: compactStages(device),
      direct: directStages(device, 'direct', programs),
      finish: {
        name: 'finish',
        layouts: [cacheLitFinishLayout(device, light)],
        module: device.createShaderModule({
          label: `${label} finish`,
          code: cacheLitFinishProgram(light),
        }),
        entries: ['cacheLitFinish'],
      },
    })
    return tracedLitKernels(traced, passes, {
      reset: 'cacheLitReset',
      compact: 'cacheLitCompact',
      direct: 'cacheLitDirect',
      finish: 'cacheLitFinish',
    })
  },
)

/** The maker of those kernels, as the mask hold takes it (`maskHold.use`). */
export const cacheLitMaker = heldMakerOf(kernelsOver)

/** The kernels, made. */
export type CacheLitKernels = ReturnType<typeof kernelsOver>
