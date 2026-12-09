/**
 * THE RASTER'S PIPES AND CONTEXT (`renderPass.ts`): its candidates, views, cull, bin and argument
 * kernels, its render pipeline on the shadow page group — described once a device and raster text —,
 * its dummy target, and the context of a set that holds them with its lists.
 */
import {
  NO_RASTERS,
  rastersOwner,
  type GraphRasters,
} from '../../../../materials/graph/graphRasters.ts'
import { shadowMasks } from '../../../../visibility/shader/maskSets.ts'
import { shadowWpo, voxelWpo } from '../../../../visibility/shader/wpoSets.ts'
import {
  preparedPipeline,
  type PreparedPipeline,
} from '../../../../lighting/deferred/fullscreen.ts'
import { preparedPipelines } from '../../../../gpu/core/preparedPipelines.ts'
import { oncePerDevice, oncePerDeviceKey } from '../../../../gpu/core/oncePerDevice.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { COMPUTE, computeBufferEntry } from '../../../../gpu/core/computeBindings.ts'
import {
  createWebgpuBindIdentity,
  heldGroup,
  type HeldGroup,
  type WebgpuBindIdentity,
} from '../../../../gpu/bind/bindIdentity.ts'
import type { UniformSlots } from '../../../../session/memory/pools.ts'
import {
  pagedShadowComputePipe,
  pagedShadowProgramPipe,
} from '../../../../lighting/shadows/pagedShadow/passKit.ts'
import { pagedShadowOcclusionEntries } from '../occlusion/occlusionPass.ts'
import {
  pagedShadowBindGroupLayoutEntries,
  pagedShadowFrameSetHeld,
  type PagedShadowPerFrameSet,
  type PagedShadowResources,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { pagedShadowRenderCullSpecs, pagedShadowRenderCullWgsl } from './renderCullWgsl.ts'
import { pagedShadowRenderBinSpecs, pagedShadowRenderBinWgsl } from './renderBinWgsl.ts'
import { PAGED_SHADOW_RENDER_VIEWS_SPECS, pagedShadowRenderViewsWgsl } from './renderViewsWgsl.ts'
import {
  PAGED_SHADOW_RENDER_CASTERS_DONE_ENTRY,
  PAGED_SHADOW_RENDER_CASTERS_ENTRY,
  PAGED_SHADOW_RENDER_CASTERS_POST_DONE_ENTRY,
  pagedShadowRenderCandidatesWgsl,
  pagedShadowRenderCastersDoneWgsl,
} from './renderCandidatesWgsl.ts'
import {
  pagedShadowRenderFragmentSpecs,
  PAGED_SHADOW_RENDER_RASTER_SHARED_SPECS,
  PAGED_SHADOW_RENDER_RASTER_VERTEX_SPECS,
  pagedShadowRenderRasterWgsl,
} from './renderRasterWgsl.ts'
import {
  PAGED_SHADOW_RENDER_FAMILY,
  PAGED_SHADOW_RENDER_SOFTWARE_BIN,
  PAGED_SHADOW_RENDER_TARGET_FORMAT,
  type PagedShadowListName,
  renderTarget,
  pagedShadowRenderParamSlots,
  pagedShadowRenderTierCorners,
  pagedShadowRenderTierFamily,
  pagedShadowSoftwareMerged,
  pagedShadowSoftwareOverdraw,
  pagedShadowViewsLaid,
} from '../../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'
import { PAGED_SHADOW_RENDER_ARGS_WGSL, pagedShadowCullMarks } from './renderParamsWgsl.ts'
import {
  pagedShadowCandidatesEntries,
  pagedShadowCastersDoneEntries,
  pagedShadowCandidatesWorldEntries,
  pagedShadowRenderParamsEntry,
} from './renderParams.ts'
import { pagedShadowRenderVoxelWgsl } from './renderVoxelWgsl.ts'
import {
  PAGED_SHADOW_RENDER_SOFTWARE_ENTRY,
  PAGED_SHADOW_RENDER_SOFTWARE_STATIC_ENTRY,
  pagedShadowRenderSoftwareWgsl,
  pagedShadowSoftwareSpecs,
} from './renderSoftwareWgsl.ts'
import { shadowPageComputeEntries } from '../../../../lighting/shadows/casters/pageGroup.ts'
import { hasSubgroups } from '../../../../gpu/core/subgroups.ts'
import type { AtlasRaster } from '../../classic/atlas/atlasRaster.ts'
import { ATLAS_RASTER_BINDING } from '../../classic/atlas/atlasTileWgsl.ts'
import type { RasterTables, RenderListGroups, PagedShadowRasterWork } from './renderEncode.ts'
import type { PagedShadowRenderStats } from './renderPass.ts'
import { RENDER_LABEL } from '../../../../diagnostic/time/stage/passLabels.ts'

/** The tiers, lowest first, each one's raster pipeline: those before the software bin. */
export const TIERS = Array.from({ length: PAGED_SHADOW_RENDER_SOFTWARE_BIN }, (_, t) => t)

const storage = (binding: number) => computeBufferEntry(binding, 'storage', COMPUTE)
const read = (binding: number) => computeBufferEntry(binding, 'read-only-storage', COMPUTE)

/** The cull's four kernels of `layout` (`pagedShadowComputePipe`): with no test, the occlusion's first, second
 *  and post culls, which mark the pages they emit drawn where the device allows it (`pagedShadowCullMarks`). `throttled`, the family that also counts the clusters it draws in each map for the
 *  compute throttle (`../throttle.ts`), made when a throttled frame asks it: the bindings are the same,
 *  so the groups of one family bind to the other's pipes. */
export function pagedShadowRenderCullPipes(
  device: GPUDevice,
  layout: PagedShadowLayout,
  throttled = false,
) {
  const marks = pagedShadowCullMarks(device)
  const code = pagedShadowRenderCullWgsl(layout, throttled, marks),
    suffix = throttled ? 'Throttled' : ''
  const groups = [
    pagedShadowBindGroupLayoutEntries(pagedShadowRenderCullSpecs(marks), COMPUTE),
    [pagedShadowRenderParamsEntry(0), read(1), read(2), storage(3), storage(4)],
  ]
  // The cull with no test reaches the occlusion's group through the cull of a view, as the two
  // others do: it binds the blank one (`noOcclusionGroup`).
  const pipe = (name: string, entryPoint: string) =>
    pagedShadowComputePipe(device, `${RENDER_LABEL}.${name}${suffix}`, code, entryPoint, [
      ...groups,
      pagedShadowOcclusionEntries(),
    ])
  return {
    cull: pipe('cull', 'pagedShadowRenderCull'),
    cullFirst: pipe('cullFirst', 'pagedShadowRenderCullFirst'),
    cullSecond: pipe('cullSecond', 'pagedShadowRenderCullSecond'),
    cullPost: pipe('cullPost', 'pagedShadowRenderCullPost'),
  }
}
export type PagedShadowRenderCullPipes = ReturnType<typeof pagedShadowRenderCullPipes>

/** The raster's compute pipes of `layout` (`pagedShadowComputePipe`): its candidates and their closing
 *  kernel, the views, the cull, the bin and the argument kernels; their groups' layouts. Pipes are
 *  made once a device and source, read where they are bound. */
export function pagedShadowRenderComputePipes(device: GPUDevice, layout: PagedShadowLayout) {
  const P = pagedShadowRenderParamsEntry
  const pipe = (
    name: string,
    code: string,
    entryPoint: string,
    groups: GPUBindGroupLayoutEntry[][],
  ) => pagedShadowComputePipe(device, `${RENDER_LABEL}.${name}`, code, entryPoint, groups)
  const castersCode = pagedShadowRenderCandidatesWgsl()
  const castersGroups = [pagedShadowCandidatesEntries(), pagedShadowCandidatesWorldEntries()]
  const doneCode = pagedShadowRenderCastersDoneWgsl()
  const doneGroups = [pagedShadowCastersDoneEntries()]
  const argsGroups = [[P(0), storage(1), storage(2), storage(3)]]
  const binMarks = pagedShadowCullMarks(device)
  const binCode = pagedShadowRenderBinWgsl(layout, hasSubgroups(device), binMarks)
  const binGroups = [
    pagedShadowBindGroupLayoutEntries(pagedShadowRenderBinSpecs(binMarks), COMPUTE),
    [P(0), storage(1), read(2), storage(3)],
  ]
  return {
    candidates: pipe('candidates', castersCode, PAGED_SHADOW_RENDER_CASTERS_ENTRY, castersGroups),
    candidatesDone: pipe(
      'candidatesDone',
      doneCode,
      PAGED_SHADOW_RENDER_CASTERS_DONE_ENTRY,
      doneGroups,
    ),
    candidatesPostDone: pipe(
      'candidatesPostDone',
      doneCode,
      PAGED_SHADOW_RENDER_CASTERS_POST_DONE_ENTRY,
      doneGroups,
    ),
    views: pipe('views', pagedShadowRenderViewsWgsl(layout), 'pagedShadowRenderViews', [
      pagedShadowBindGroupLayoutEntries(PAGED_SHADOW_RENDER_VIEWS_SPECS, COMPUTE),
      [P(0), storage(1), storage(2), read(3)],
    ]),
    ...pagedShadowRenderCullPipes(device, layout),
    bin: pipe('bin', binCode, 'pagedShadowRenderBin', binGroups),
    layViews: pipe('layViews', binCode, 'pagedShadowRenderLayViews', binGroups),
    args: {
      cull: pipe('args', PAGED_SHADOW_RENDER_ARGS_WGSL, 'pagedShadowRenderArgsCull', argsGroups),
      bin: pipe('args', PAGED_SHADOW_RENDER_ARGS_WGSL, 'pagedShadowRenderArgsBin', argsGroups),
      second: pipe(
        'args',
        PAGED_SHADOW_RENDER_ARGS_WGSL,
        'pagedShadowRenderArgsSecond',
        argsGroups,
      ),
    },
  }
}
type PagedShadowRenderKernels = ReturnType<typeof pagedShadowRenderComputePipes>

/** The candidates' pipe of a session that draws copies of models' instances (`copies`,
 *  `pagedShadowRenderCandidatesWgsl`): asked of a device by the first frame that binds copies' records alone,
 *  its group 1 the same as the plain one's. */
export const pagedShadowRenderCandidatesCopiesPipe = oncePerDevice((device: GPUDevice) =>
  pagedShadowComputePipe(
    device,
    `${RENDER_LABEL}.candidatesCopies`,
    pagedShadowRenderCandidatesWgsl(true),
    PAGED_SHADOW_RENDER_CASTERS_ENTRY,
    [pagedShadowCandidatesEntries(true), pagedShadowCandidatesWorldEntries()],
  ),
)

/** What a raster pipeline is made for: the raster's text of a layout and, asked the first time a
 *  table holds a voxel row, its voxel rows' text (`renderVoxelWgsl.ts`), on the shadow page group. */
interface RasterSource {
  /** The pool's layout: the fragment binds the overdraw slice where it has one. */
  poolLayout: PagedShadowLayout
  code: string
  voxelCode: () => string
  pageLayout: GPUBindGroupLayout
}

/** The stages of caster tier `t`'s raster over the module `stages` (`pagedShadowRenderVs` at the
 *  tier's corners, `pagedShadowRenderFs`), `cullMode` culled: each vertex emits its triangle
 *  light-facing counter-clockwise (`pagedShadowRenderSwapped`), a two-sided row's tier culls none.
 *  The pool's raster and the classic atlas's draw by them. */
export const rasterTierStages = (
  t: number,
  stages: GPUShaderModule,
  cullMode: GPUCullMode,
): Pick<GPURenderPipelineDescriptor, 'vertex' | 'fragment' | 'primitive'> => ({
  vertex: {
    module: stages,
    entryPoint: 'pagedShadowRenderVs',
    constants: { PAGED_SHADOW_RENDER_CORNERS: pagedShadowRenderTierCorners(t) },
  },
  fragment: { module: stages, entryPoint: 'pagedShadowRenderFs', targets: [] },
  primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode },
})

/** `make`'s pipeline, made — and its module with it — only when first prepared, asked or got: a
 *  scene that never holds a voxel row compiles none of its tiers. */
export function madeLater(
  make: () => PreparedPipeline<GPURenderPipeline>,
): PreparedPipeline<GPURenderPipeline> {
  let made: PreparedPipeline<GPURenderPipeline> | undefined
  const of = () => (made ??= make())
  const later: PreparedPipeline<GPURenderPipeline> = {
    prepare: () => of().prepare(),
    ask() {
      of().ask()
      return later
    },
    start() {
      of().start()
      return later
    },
    get ready() {
      return made?.ready ?? false
    },
    get pending() {
      return made?.pending ?? false
    },
    get refused() {
      return made?.refused ?? false
    },
    get unavailable() {
      return made?.unavailable ?? false
    },
    get ended() {
      return made?.ended ?? false
    },
    get: () => of().get(),
  }
  return later
}

/** The raster's render pipelines of `code`, one a tier (its corners an override): the one-sided
 *  rows' tiers cull the back faces, the two-sided rows' cull none, the voxel tiers', of
 *  `voxelCode`, made later (`madeLater`), cull the back faces. And their group 1's layout
 *  (`pagedShadowRasterPipe`). */
function makeRaster(
  device: GPUDevice,
  { poolLayout, code, voxelCode, pageLayout }: RasterSource,
): PagedShadowRenderContext['raster'] {
  const layout1 = device.createBindGroupLayout({
    label: `${RENDER_LABEL}.raster1`,
    entries: [
      computeBufferEntry(0, 'read-only-storage', GPUShaderStage.VERTEX),
      ...pagedShadowBindGroupLayoutEntries(
        PAGED_SHADOW_RENDER_RASTER_VERTEX_SPECS,
        GPUShaderStage.VERTEX,
      ),
      ...pagedShadowBindGroupLayoutEntries(
        pagedShadowRenderFragmentSpecs(poolLayout),
        GPUShaderStage.FRAGMENT,
      ),
      ...pagedShadowBindGroupLayoutEntries(
        PAGED_SHADOW_RENDER_RASTER_SHARED_SPECS,
        GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
      ),
      // The depth bias of the map's casters: the classic atlas buffer, else zeros (`PagedShadowRenderContext.noBias`).
      computeBufferEntry(ATLAS_RASTER_BINDING, 'read-only-storage', GPUShaderStage.VERTEX),
    ],
  })
  const module = device.createShaderModule({ label: `${RENDER_LABEL}.raster`, code })
  let voxelModule: GPUShaderModule | undefined
  const voxelStages = () =>
    (voxelModule ??= device.createShaderModule({
      label: `${RENDER_LABEL}.rasterVoxel`,
      code: voxelCode(),
    }))
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [pageLayout, layout1] })
  const tier = (t: number, stages: GPUShaderModule, cullMode: GPUCullMode) =>
    preparedPipeline(device, {
      label: `${RENDER_LABEL}.raster${t}`,
      layout: pipelineLayout,
      ...rasterTierStages(t, stages, cullMode),
      depthStencil: {
        format: PAGED_SHADOW_RENDER_TARGET_FORMAT,
        depthWriteEnabled: false,
        depthCompare: 'always',
      },
    })
  const tiers = TIERS.map((t) => {
    switch (pagedShadowRenderTierFamily(t)) {
      case PAGED_SHADOW_RENDER_FAMILY.oneSided:
        return tier(t, module, 'back')
      case PAGED_SHADOW_RENDER_FAMILY.twoSided:
        return tier(t, module, 'none')
      default:
        return madeLater(() => tier(t, voxelStages(), 'back'))
    }
  })
  return { layout1, tiers }
}

/** Each device's raster pipelines by what holds them (`rastersOwner`: a session's graph outputs,
 *  held weakly, or the device's for none), by the raster's text, which their programs are written
 *  into: gone with the outputs once an edit gives the session others. */
const rasters = oncePerDeviceKey((device: GPUDevice, _owner: ReturnType<typeof rastersOwner>) =>
  preparedPipelines(
    (source: RasterSource) => makeRaster(device, source),
    ({ code }) => code,
  ),
)

/**
 * The raster's render pipeline for `layout` on the shadow page group `pageLayout` — the device's
 * one (`shadowPageLayout`, `lighting/shadows/casters/pageGroup.ts`, made once a device) — and its group 1's
 * layout: described once a device and raster text, compiled the engine's one way
 * (`preparedPipeline`) — by the prepare step for the set the casting lights are first granted
 * (`preparePagedShadowPipelines`), at once by a frame that binds it unprepared. `pipeline` is read where
 * it is bound.
 */
export const pagedShadowRasterPipe = (
  device: GPUDevice,
  layout: PagedShadowLayout,
  pageLayout: GPUBindGroupLayout,
  held: GraphRasters = NO_RASTERS,
): PagedShadowRenderContext['raster'] =>
  rasters(device, rastersOwner(held)).of({
    poolLayout: layout,
    code: pagedShadowRenderRasterWgsl(layout, shadowMasks(held), shadowWpo(held)),
    voxelCode: () => pagedShadowRenderVoxelWgsl(layout, voxelWpo(held)),
    pageLayout,
  })

/** The software half's pipes (`renderSoftwareWgsl.ts`) for `layout` and the session's graphs
 *  (`held`): `all`, the dynamic layer's records into slice 0 and, where the device grants nine storage
 *  buffers a stage (`pagedShadowSoftwareMerged`), the static layer's into the static slice too; else `static`,
 *  the static layer's records into the static slice; group 0 the page rows' compute twin
 *  (`shadowPageComputeLayout`), group 1 the sorted records, the paged shadow map resources of `pagedShadowSoftwareSpecs` —
 *  the projection data among them on a device with the buffer past those (`pagedShadowViewsLaid`) — and the
 *  parameters. */
export function pagedShadowSoftwarePipes(
  device: GPUDevice,
  layout: PagedShadowLayout,
  held: GraphRasters = NO_RASTERS,
) {
  const native = !pagedShadowViewsLaid(device),
    merged = pagedShadowSoftwareMerged(device),
    overdraw = pagedShadowSoftwareOverdraw(device, layout.overdraw)
  const code = pagedShadowRenderSoftwareWgsl(
    layout,
    shadowMasks(held),
    shadowWpo(held),
    hasSubgroups(device),
    native,
    merged,
    overdraw,
  )
  const groups = [
    shadowPageComputeEntries(device),
    [
      computeBufferEntry(0, 'read-only-storage', COMPUTE),
      ...pagedShadowBindGroupLayoutEntries(
        pagedShadowSoftwareSpecs(native, merged, overdraw),
        COMPUTE,
      ),
      pagedShadowRenderParamsEntry(4),
    ],
  ]
  const pipe = (entry: string) =>
    pagedShadowProgramPipe(device, held, `${RENDER_LABEL}.${entry}`, code, entry, groups)
  return {
    all: pipe(PAGED_SHADOW_RENDER_SOFTWARE_ENTRY),
    ...(merged ? {} : { static: pipe(PAGED_SHADOW_RENDER_SOFTWARE_STATIC_ENTRY) }),
  }
}

/** The raster's context on a device: its kernels and pipelines, its lists and their groups. */
export interface PagedShadowRenderContext extends PagedShadowRenderKernels {
  device: GPUDevice
  layout: PagedShadowLayout
  pageLayout: GPUBindGroupLayout
  /** The throttled cull family, made the first frame that asks it (`renderCulls`). */
  throttledCulls?: PagedShadowRenderCullPipes
  /** The session's graph outputs the raster's module is made with (`PagedShadowRenderScene.rasters`). */
  held: GraphRasters
  /** The software half's pipes (`pagedShadowSoftwarePipes`). */
  software: ReturnType<typeof pagedShadowSoftwarePipes>
  raster: {
    layout1: GPUBindGroupLayout
    /** The raster pipeline of each tier, lowest first, the voxel tiers last — made the first time
     *  a table holds a voxel row —; read where it is bound. */
    tiers: PreparedPipeline<GPURenderPipeline>[]
  }
  target: GPUTextureView
  targetTexture: GPUTexture
  /** Zeros in the place of the atlas buffer where the pool raster draws a frame of paged shadow maps: no map has a depth bias there. */
  noBias: GPUBuffer
  /** The classic shadow maps' depth atlas, made the first frame that draws them (`atlasRasterOf`). */
  atlas?: AtlasRaster
  /** Its lists, by name (`pagedShadowEnsureLists`). */
  buffers: Partial<Record<PagedShadowListName, GPUBuffer>>
  /** The view passes' parameter slots (`pagedShadowRenderParamSlots`). */
  slots: UniformSlots
  /** Each view pass's labels — its compute, raster and software passes, and the occlusion's second ones — and
   *  parameter offset, made once a context. */
  passes: {
    pass: (p: number) => {
      cull: GPUComputePassDescriptor
      raster: string
      software: GPUComputePassDescriptor
      second: GPUComputePassDescriptor
      rasterSecond: string
      softwareSecond: GPUComputePassDescriptor
      offset: number[]
    }
  }
  /** The scene's rows and the lists the list groups bound when made. */
  bound: WebgpuBindIdentity
  /** The groups over the scene's rows and the lists, made again when one of them moved. */
  groups?: RenderListGroups
  /** The groups over the tables of a frame set (`res.current`, the two in turn). */
  tables: PagedShadowPerFrameSet<RasterTables>
  /** The candidates' group over the camera cut's world switch (`pagedShadowWorldGroup`). */
  world: HeldGroup
  /** What its raster works with at a frame (`pagedShadowRasterWork`) and what a frame's raster said
   *  (`encodePagedShadowRender`), made at its first frame and written again at each. */
  work?: PagedShadowRasterWork
  stats?: PagedShadowRenderStats
}

/** The pass labels of the raster and view pass `p`'s parameter offset in `slots`: made once for
 *  every frame. */
function renderPasses(slots: UniformSlots): PagedShadowRenderContext['passes'] {
  const held: ReturnType<PagedShadowRenderContext['passes']['pass']>[] = []
  return {
    pass: (p) =>
      (held[p] ??= {
        cull: { label: `${RENDER_LABEL}.cull ${p}` },
        raster: `${RENDER_LABEL}.raster ${p}`,
        software: { label: `${RENDER_LABEL}.software ${p}` },
        second: { label: `${RENDER_LABEL}.cullSecond ${p}` },
        rasterSecond: `${RENDER_LABEL}.rasterSecond ${p}`,
        softwareSecond: { label: `${RENDER_LABEL}.softwareSecond ${p}` },
        offset: slots.offset(p),
      }),
  }
}

/** The cull family a frame runs: the throttled one where the compute throttle counts, else the
 *  plain one the context holds. */
export const renderCulls = (
  ctx: PagedShadowRenderContext,
  throttled: boolean,
): PagedShadowRenderCullPipes =>
  throttled
    ? (ctx.throttledCulls ??= pagedShadowRenderCullPipes(ctx.device, ctx.layout, true))
    : ctx

/** The raster's context of `res` on `device` over the shadow page group `pageLayout`: the one it
 *  holds, or made again — for another device, set layout or page group, or other graph outputs
 *  (`held`: the session's cutouts and offsets the raster is made with). */
export function pagedShadowRenderContext(
  res: PagedShadowResources,
  device: GPUDevice,
  pageLayout: GPUBindGroupLayout,
  held: GraphRasters = NO_RASTERS,
): PagedShadowRenderContext {
  const existing = res.render
  if (
    existing &&
    existing.device === device &&
    existing.layout === res.layout &&
    existing.pageLayout === pageLayout &&
    existing.held === held
  )
    return existing
  const layout = res.layout
  // A context made again for the same device keeps its lists; its old target, zero bias and atlas
  // are retired: made again during an image's encode, whose commands may already bind them, they
  // are destroyed after its submit, their bytes given back to the budget at once.
  if (existing?.device === device) {
    const { targetTexture, noBias, atlas } = existing
    retire(device, targetTexture)
    retire(device, noBias)
    atlas?.retire()
  }
  const targetTexture = device.createTexture(renderTarget())
  const slots = pagedShadowRenderParamSlots(device.limits)
  const ctx: PagedShadowRenderContext = {
    device,
    layout,
    pageLayout,
    ...pagedShadowRenderComputePipes(device, layout),
    held,
    raster: pagedShadowRasterPipe(device, layout, pageLayout, held),
    software: pagedShadowSoftwarePipes(device, layout, held),
    target: targetTexture.createView(),
    targetTexture,
    noBias: device.createBuffer({
      label: `${RENDER_LABEL}.noBias`,
      size: 16,
      usage: GPUBufferUsage.STORAGE,
    }),
    buffers: existing?.device === device ? existing.buffers : {},
    slots,
    passes: renderPasses(slots),
    bound: createWebgpuBindIdentity(),
    tables: pagedShadowFrameSetHeld<RasterTables>(),
    world: heldGroup(),
  }
  res.render = ctx
  return ctx
}
