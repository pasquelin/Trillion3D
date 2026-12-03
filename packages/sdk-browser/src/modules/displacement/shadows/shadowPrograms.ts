import { NO_RASTERS, type GraphRasters } from '../../../materials/graph/graphRasters.ts'
import { COMPUTE, computeBufferEntry } from '../../../gpu/core/computeBindings.ts'
import { preparedComputeStage } from '../../../gpu/core/computeStages.ts'
import { groupWidth, groupWidthConstants } from '../../../gpu/dispatch/grid.ts'
import { tessLayoutEntries, type TessProgram } from '../../../visibility/tessellation/bindings.ts'
import { planSource } from '../planWgsl.ts'
import { pagedShadowBindGroupLayoutEntries } from '../../../lighting/shadows/pagedShadow/resources.ts'
import {
  pagedShadowOcclusionEntries,
  pagedShadowRenderParamsEntry,
} from '../../shadows/pagedShadow/engine.ts'
import type { PagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'
import {
  PAGED_SHADOW_TESS_PROJECTION_SPECS,
  pagedShadowTessArgsSource,
  pagedShadowTessSource,
} from './shadowKernelsWgsl.ts'
import {
  DICE_LAYERS,
  PAGED_SHADOW_TESS_DICE_SPECS,
  pagedShadowTessDiceWgsl,
} from './shadowDiceWgsl.ts'
import {
  PAGED_SHADOW_WINDOW_BIAS_BINDING,
  PAGED_SHADOW_WINDOW_SPECS,
  pagedShadowWindowFillSource,
} from './shadowWindowWgsl.ts'
import { shadowPageComputeLayout } from '../../../lighting/shadows/casters/pageGroup.ts'
import { shadowMasks } from '../../../visibility/shader/maskSets.ts'
import { patchWpo, shadowSplitWpo } from '../../../visibility/shader/wpoSets.ts'
import { compiledOrSwapped, type LandingGate } from '../../../lighting/deferred/compileLedger.ts'
import { ProgramSet } from '../../../lighting/deferred/programSet.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'

/** The bind group layouts of the programs: the tessellation's group of each, by the name
 *  `TESS_PROGRAMS` gives it, the view pass's lists (parameters at a dynamic offset, counters and sorted records), the maps'
 *  projections, the occlusion's pyramid and kept tables (the cull's own group, `pagedShadowOcclusionEntries`), the maps'
 *  projections, page table and uniforms the windows are filled from, and the pool's slice and uniforms the dicing writes. */
function shadowLayouts(device: GPUDevice) {
  const group = (program: TessProgram) =>
    device.createBindGroupLayout({ entries: tessLayoutEntries(program) })
  const specs = (label: string, list: Parameters<typeof pagedShadowBindGroupLayoutEntries>[0]) =>
    device.createBindGroupLayout({
      label: `Trillion3D shadow tessellation ${label}`,
      entries: pagedShadowBindGroupLayoutEntries(list, COMPUTE),
    })
  return {
    shadowSplit: group('shadowSplit'),
    shadowDice: group('shadowDice'),
    shadowWindow: group('shadowWindow'),
    plan: group('plan'),
    lists: device.createBindGroupLayout({
      label: 'Trillion3D shadow tessellation lists',
      entries: [
        pagedShadowRenderParamsEntry(0),
        computeBufferEntry(1, 'read-only-storage', COMPUTE),
        computeBufferEntry(2, 'read-only-storage', COMPUTE),
      ],
    }),
    projections: specs('projections', PAGED_SHADOW_TESS_PROJECTION_SPECS),
    windows: specs('windows', PAGED_SHADOW_WINDOW_SPECS),
    // The atlas buffer the windows' draw bias is read from (a frame's own).
    bias: device.createBindGroupLayout({
      label: 'Trillion3D shadow tessellation bias',
      entries: [computeBufferEntry(PAGED_SHADOW_WINDOW_BIAS_BINDING, 'read-only-storage', COMPUTE)],
    }),
    pool: specs('pool', PAGED_SHADOW_TESS_DICE_SPECS),
    occlusion: device.createBindGroupLayout({
      label: 'Trillion3D shadow tessellation occlusion',
      entries: pagedShadowOcclusionEntries(),
    }),
  }
}

/** A compute stage of the shadow maps' tessellation over the bind groups `groups`, asked now, off the
 *  frame (`preparedComputeStage`). */
const shadowStage = (
  device: GPUDevice,
  groups: GPUBindGroupLayout[],
  source: GPUShaderModule,
  entryPoint: string,
  constants?: Record<string, number>,
) =>
  preparedComputeStage(
    device,
    device.createPipelineLayout({ bindGroupLayouts: groups }),
    source,
    entryPoint,
    constants,
    `shadow tessellation ${entryPoint}`,
  )

/** The compiled pipelines of the chain, by name; `dice` one for each of `DICE_LAYERS`. */
type ShadowPipelines = Record<
  'seedArgs' | 'seed' | 'resume' | 'plan' | 'split' | 'shadowArgs' | 'windowFill',
  GPUComputePipeline
> & { dice: GPUComputePipeline[] }

/**
 * THE SHADOW MAPS' TESSELLATION PIPELINES (`shadowKernelsWgsl.ts`, `shadowWindowWgsl.ts`, `shadowDiceWgsl.ts`), made once
 * a raster context — its device, its set's layout —: the seeding over a view pass's
 * records, the splitting, the post pass's resume of the patches the main pass hid (and its arguments), the arguments' kernels,
 * the levels' plan (the image's, in a module of its own here), the kernel that fills the windows the seeding opened and the
 * software raster that dices the visible patches into the pool, an entry point for each layer of the pool. Each compute program
 * binds the tessellation's own group 0 (`TESS_PROGRAMS`), the view pass's lists in group 1 — one layout for all: parameters at a dynamic
 * offset, counters and records — and, for the seeding, the resume and the splitting, the maps' projections in group 2 and the occlusion's
 * pyramid in group 3; the dicing binds the shadow page group's compute twin (`shadowPageComputeLayout`), the tessellation's group and
 * the pool's. Every pipeline is compiled off the frame, never holding one after the session's first image (`ready`): until all are ready the casters draw the flat triangles they are
 * made of and the pages so drawn are not kept as cached (`pagedShadowMapTessellation`).
 */
export function createShadowPrograms(
  device: GPUDevice,
  layout: PagedShadowLayout,
  held: GraphRasters = NO_RASTERS,
) {
  const { layouts, stages, dice } = shadowStages(device, layout, held)
  const set = new ProgramSet('Trillion3D shadow tessellation', [...Object.values(stages), ...dice])
  /** The pipelines, once all are compiled: the same objects for as long as the programs stand. */
  let pipelines: ShadowPipelines | undefined
  return {
    layouts,
    /** Whether the pipelines the frame needs are all compiled; those that are not are swapped in
     *  as one (`compiledOrSwapped`): asked while the session has shown no image, started after it,
     *  no frame held, their landing telling `gate` once, so a view at rest draws its maps again. */
    ready(gate: LandingGate) {
      if (!compiledOrSwapped(device, set, gate, CAUSE.programLanded)) return false
      pipelines ??= {
        ...(Object.fromEntries(
          Object.entries(stages).map(([name, stage]) => [name, stage.get()]),
        ) as Omit<ShadowPipelines, 'dice'>),
        dice: dice.map((stage) => stage.get()!),
      }
      return true
    },
    /** The compiled pipelines: the dicing's one for each of `DICE_LAYERS`. Read after `ready` answered true. */
    get pipelines() {
      return pipelines!
    },
  }
}
export type ShadowPrograms = ReturnType<typeof createShadowPrograms>

/** The chain's layouts and its stages, asked now, off the frame (`createShadowPrograms`): the
 *  arguments', seeding's, resume's, plan's, splitting's and windows' stages by name, and the
 *  dicing's, one for each of `DICE_LAYERS`, under `layout` and the session's graph outputs `held`. */
function shadowStages(device: GPUDevice, layout: PagedShadowLayout, held: GraphRasters) {
  // The session's graph masks cut the patches as they cut the casters; a patch's vertex being no
  // pixel, the cut there has no blue noise: it is plain.
  const masks = shadowMasks(held, false)
  const layouts = shadowLayouts(device)
  const rows = groupWidthConstants(groupWidth(device.limits))
  const module = (name: string, code: string) =>
    device.createShaderModule({ label: `Trillion3D shadow tessellation ${name}`, code })
  const stage = shadowStage.bind(null, device)
  const args = module('arguments', pagedShadowTessArgsSource())
  const { lists } = layouts
  const planModule = module('plan', planSource())
  const tessModule = module('patches', pagedShadowTessSource(layout, shadowSplitWpo(held)))
  const windowModule = module('windows', pagedShadowWindowFillSource(layout))
  const diceModule = module('dice', pagedShadowTessDiceWgsl(layout, masks, patchWpo(held)))
  const splitGroups = [layouts.shadowSplit, lists, layouts.projections, layouts.occlusion]
  const diceGroups = [shadowPageComputeLayout(device), layouts.shadowDice, layouts.pool]
  const stages = {
    seedArgs: stage([layouts.plan, lists], args, 'pagedShadowTessSeedArgs', rows),
    seed: stage(splitGroups, tessModule, 'pagedShadowTessSeed'),
    resume: stage(splitGroups, tessModule, 'pagedShadowTessResume'),
    plan: stage([layouts.plan], planModule, 'tessPlan', rows),
    split: stage(splitGroups, tessModule, 'pagedShadowTessSplit'),
    shadowArgs: stage([layouts.plan], args, 'pagedShadowTessShadowArgs', rows),
    windowFill: stage(
      [layouts.shadowWindow, layouts.windows, layouts.bias],
      windowModule,
      'pagedShadowTessWindowFill',
    ),
  }
  const dice = DICE_LAYERS.map(({ entry }) => stage(diceGroups, diceModule, entry))
  return { layouts, stages, dice }
}
