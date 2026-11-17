import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { pagedShadowBufferGroup } from '../../../lighting/shadows/pagedShadow/passKit.ts'
import {
  pagedShadowBindGroupEntries,
  pagedShadowFrameSetHeld,
  pagedShadowPerFrameSet,
  type PagedShadowResources,
} from '../../../lighting/shadows/pagedShadow/resources.ts'
import { createTessellationGroups, type TessInput } from '../groups.ts'
import {
  DISPATCH_RESUME,
  DISPATCH_SEED,
  DISPATCH_SPLIT,
  DISPATCH_WINDOWS,
  MAX_SPLIT_LEVELS,
  dispatchOffset,
} from '../../../visibility/tessellation/contract.ts'
import {
  TESS_CHAIN_SHADOW,
  TESS_CHAIN_SHADOW_POST,
  type TessellationSettings,
} from '../../../visibility/tessellation/uniform.ts'
import { readTessellationSetting } from '../../../../../sdk-core/src/contracts/tessellationOptions.ts'
import type { ShadowValues } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import {
  shadowLodScale,
  PAGED_SHADOW_RENDER_TESSELLATE_DIRECTIONAL,
  PAGED_SHADOW_RENDER_TESSELLATE_LOCAL,
  pagedShadowRenderContext,
  type PagedShadowRenderContext,
} from '../../shadows/pagedShadow/engine.ts'
import { tessellationWanted } from '../../../visibility/tessellation/wanted.ts'
import type { Tessellation } from '../tessellation.ts'
import { createShadowPrograms, type ShadowPrograms } from './shadowPrograms.ts'
import { PAGED_SHADOW_TESS_PROJECTION_SPECS } from './shadowKernelsWgsl.ts'
import {
  DICE_LAYERS,
  PAGED_SHADOW_TESS_DICE_POOL_BINDING,
  PAGED_SHADOW_TESS_DICE_SPECS,
} from './shadowDiceWgsl.ts'
import { PAGED_SHADOW_WINDOW_BIAS_BINDING, PAGED_SHADOW_WINDOW_SPECS } from './shadowWindowWgsl.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

/**
 * THE SHADOW MAPS' TESSELLATION OF A FRAME (`PagedShadowMapTessellation`), as the view passes of the
 * raster (`../../shadows/pagedShadow/render/renderEncode.ts`) drive it: a displaced surface's records are cut into patches, which
 * are diced and rastered in software, in place of its triangles. It exists while the image tessellates
 * (`tessellationWanted`), a kind of light asks it (`tessellationShadowsDirectional`,
 * `tessellationShadowsLocal`) and every pipeline is compiled; otherwise the surface casts as the flat
 * triangles it is made of, the first frames on included.
 * - `kinds`: the kinds of light whose maps take it (`PAGED_SHADOW_RENDER_TESSELLATE_*`);
 * - `bias`, once a frame's view passes begin: the buffer the windows' draw bias is read from, the classic atlas's or zeros;
 * - `sight`, once a frame that keeps the previous frame's pyramid begins its view passes: the chains test the patches against it;
 * - `begin`, before a view pass's compute pass, or before the post pass of a view pass the pyramid is built over (`post`):
 *   the chain's state cleared — the main pass's, which holds the patches its occlusion test hid, kept through the post pass —;
 * - `compute`, in the pass, once its records are binned: the seeding, the six levels of splitting, the dicing's
 *   arguments and the fill of the windows the seeding opened, over the pass's lists, under the occlusion group `occlusion` (the previous
 *   frame's pyramid for the main pass, this frame's for the post pass, which first takes up the patches the main pass hid);
 * - `dice`, in a compute pass after the pass's raster, `pageCompute` the shadow page group's compute twin: the patches the
 *   chain listed visible, diced and rastered into the pool, a dispatch for the dynamic layer's and, where the maps keep a
 *   static layer, one for the static layer's.
 */
export interface PagedShadowMapTessellation {
  readonly kinds: number
  sight(): void
  bias(buffer: GPUBuffer): void
  begin(encoder: GPUCommandEncoder, post: boolean): void
  compute(
    pass: GPUComputePassEncoder,
    post: boolean,
    lists: PassLists,
    offset: readonly number[],
    occlusion: GPUBindGroup,
  ): void
  dice(pass: GPUComputePassEncoder, post: boolean, pageCompute: GPUBindGroup): void
}

/** What a view pass's records are read from: its parameters' window, its counters and its records
 *  sorted by tier. */
type PassLists = {
  params: GPUBufferBinding
  counts: GPUBuffer
  sorted: GPUBuffer
}

/** The groups over a tessellation's buffers, made again with its instance. */
const groupsOf = new WeakMap<object, ReturnType<typeof createTessellationGroups>>()
/** The frame's geometry the groups read, rewritten in place. */
const geometry = frameRecord({} as TessInput)

/** The geometry and atlas the image's raster reads (`visibilityRasterStages`), its clusters the
 *  casters', or none while one is missing. */
function frameGeometry(rt: WebgpuPagesRuntime) {
  const { vis, gpu } = rt
  const { concatPos, concatUv, concatNrm, textures, mapsSampler } = vis
  // The decoded clusters of the casters the raster draws (`../../../lighting/shadows/casters/casterFeed.ts`).
  const pageTable = rt.lights.casters?.pages
  const material = vis.materialTable.view
  if (
    !gpu.device ||
    !material ||
    !gpu.cache ||
    !concatPos ||
    !concatUv ||
    !concatNrm ||
    !pageTable ||
    !textures ||
    !mapsSampler
  )
    return undefined
  geometry.indices = gpu.cache.buffer
  geometry.positions = concatPos
  geometry.pages = pageTable
  geometry.uvs = concatUv
  geometry.normals = concatNrm
  geometry.textures = textures
  geometry.sampler = mapsSampler
  geometry.material = material
  geometry.frame = vis.graphFrame.bufferOn(gpu.device)
  return geometry
}

/** The kinds of light whose maps take displaced surfaces tessellated, by the two settings. */
function kindsOf(rt: WebgpuPagesRuntime) {
  return (
    (readTessellationSetting(rt, 'tessellationShadowsDirectional')
      ? PAGED_SHADOW_RENDER_TESSELLATE_DIRECTIONAL
      : 0) |
    (readTessellationSetting(rt, 'tessellationShadowsLocal')
      ? PAGED_SHADOW_RENDER_TESSELLATE_LOCAL
      : 0)
  )
}

/** The group over the pass's lists, made again when one of the three buffers moved. */
function listsGroups(device: GPUDevice, programs: ShadowPrograms) {
  const held: { params?: GPUBuffer; counts?: GPUBuffer; sorted?: GPUBuffer; group?: GPUBindGroup } =
    {}
  return ({ params, counts, sorted }: PassLists) => {
    if (
      !held.group ||
      held.params !== params.buffer ||
      held.counts !== counts ||
      held.sorted !== sorted
    ) {
      Object.assign(held, { params: params.buffer, counts, sorted })
      held.group = pagedShadowBufferGroup(device, programs.layouts.lists, [params, counts, sorted])
    }
    return held.group
  }
}

/** The group over a buffer the windows' draw bias is read from, made once for each buffer. */
function biasGroupsOf(device: GPUDevice, programs: ShadowPrograms) {
  const held = new WeakMap<GPUBuffer, GPUBindGroup>()
  return (buffer: GPUBuffer) => {
    let group = held.get(buffer)
    if (!group)
      held.set(
        buffer,
        (group = device.createBindGroup({
          layout: programs.layouts.bias,
          entries: [{ binding: PAGED_SHADOW_WINDOW_BIAS_BINDING, resource: { buffer } }],
        })),
      )
    return group
  }
}

/** The groups over the frame set the chain binds: the maps' projections and uniforms (the seeding, the resume
 *  and the splitting), the projections, page table and uniforms (the fill of the windows) and, for each layer
 *  of the pool, its slice and the uniforms (the dicing). Made for each of the two sets that take turns, again only when one moved
 *  (`pagedShadowPerFrameSet`). */
function frameGroups(device: GPUDevice, programs: ShadowPrograms) {
  const { layouts } = programs
  const group = (layout: GPUBindGroupLayout, entries: GPUBindGroupEntry[]) =>
    device.createBindGroup({ layout, entries })
  const held = pagedShadowFrameSetHeld<{
    projections: GPUBindGroup
    windows: GPUBindGroup
    pools: GPUBindGroup[]
  }>()
  const make = (res: PagedShadowResources) => ({
    projections: group(
      layouts.projections,
      pagedShadowBindGroupEntries(res, PAGED_SHADOW_TESS_PROJECTION_SPECS),
    ),
    windows: group(layouts.windows, pagedShadowBindGroupEntries(res, PAGED_SHADOW_WINDOW_SPECS)),
    // The static layer's slice is bound where the maps keep their pages from frame to frame.
    pools: DICE_LAYERS.slice(0, res.layout.cacheEnabled ? DICE_LAYERS.length : 1).map((_, layer) =>
      group(layouts.pool, [
        {
          binding: PAGED_SHADOW_TESS_DICE_POOL_BINDING,
          resource: { buffer: res.pagePool[layer]! },
        },
        ...pagedShadowBindGroupEntries(res, PAGED_SHADOW_TESS_DICE_SPECS.slice(1)),
      ]),
    ),
  })
  return (res: PagedShadowResources) =>
    pagedShadowPerFrameSet(held, res, make, undefined, res.pagePool)
}

/** What a frame sets of the chain: the instance whose buffers it runs in, the groups over them, the
 *  geometry and the groups over the frame set (`frameGroups`), and the kinds of light that take it. */
type ChainFrame = {
  shadow: Tessellation['shadow']
  groups: ReturnType<typeof createTessellationGroups>
  input: TessInput
  frame: ReturnType<ReturnType<typeof frameGroups>>
  kinds: number
  /** The bind group over the buffer the windows' draw bias is read from (`bias`). */
  bias?: GPUBindGroup
}

/** What the record of a chain whose instance was given back holds (`forget`): nothing it names,
 *  no kind of light. */
const FORGOTTEN = {
  shadow: undefined,
  groups: undefined,
  input: undefined,
  frame: undefined,
  kinds: 0,
  bias: undefined,
} satisfies Record<keyof ChainFrame, unknown>

/** The chain a pass runs in: the main pass's, or the post pass's. */
const chainOf = (post: boolean) => (post ? TESS_CHAIN_SHADOW_POST : TESS_CHAIN_SHADOW)

/** The seeding over the pass's records, in the post pass the resume of the patches the main pass hid, the six levels of splitting, the
 *  dicing's arguments and the fill of the windows, in `pass`, over the pass's lists group `lists` at the parameters' `offset`, under the
 *  occlusion group `occlusion`. */
function encodeChain(
  pass: GPUComputePassEncoder,
  programs: ShadowPrograms,
  { shadow, groups, input, frame }: ChainFrame,
  bias: GPUBindGroup,
  post: boolean,
  lists: GPUBindGroup,
  offset: readonly number[],
  occlusion: GPUBindGroup,
) {
  const { dispatch } = shadow.resources
  const chain = chainOf(post)
  const { seedArgs, seed, plan, split, shadowArgs, windowFill, resume } = programs.pipelines
  const planned = groups.of('plan', chain, input)
  const splitGroup = groups.of('shadowSplit', chain, input)
  // The lists, the maps' projections and the occlusion are the same for every kernel of the chain: set once, only group 0 changes.
  pass.setBindGroup(1, lists, offset)
  pass.setBindGroup(2, frame.projections)
  pass.setBindGroup(3, occlusion)
  pass.setPipeline(seedArgs)
  pass.setBindGroup(0, planned)
  pass.dispatchWorkgroups(1)
  pass.setPipeline(seed)
  pass.setBindGroup(0, splitGroup)
  pass.dispatchWorkgroupsIndirect(dispatch, dispatchOffset(chain, DISPATCH_SEED))
  if (post) {
    pass.setPipeline(resume)
    pass.setBindGroup(0, splitGroup)
    pass.dispatchWorkgroupsIndirect(dispatch, dispatchOffset(chain, DISPATCH_RESUME))
  }
  for (let level = 0; level < MAX_SPLIT_LEVELS; level++) {
    launchPlan(pass, plan, planned)
    pass.setPipeline(split)
    pass.setBindGroup(0, splitGroup)
    pass.dispatchWorkgroupsIndirect(dispatch, dispatchOffset(chain, DISPATCH_SPLIT))
  }
  launchPlan(pass, shadowArgs, planned)
  pass.setPipeline(windowFill)
  pass.setBindGroup(0, groups.of('shadowWindow', chain, input))
  pass.setBindGroup(1, frame.windows)
  pass.setBindGroup(2, bias)
  pass.dispatchWorkgroupsIndirect(dispatch, dispatchOffset(chain, DISPATCH_WINDOWS))
}

/** A one-thread kernel over the chain's state alone, over the group `planned`. */
function launchPlan(
  pass: GPUComputePassEncoder,
  pipeline: GPUComputePipeline,
  planned: GPUBindGroup,
) {
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, planned)
  pass.dispatchWorkgroups(1)
}

/** The groups over the buffers of the instance whose shadow side is `shadow`, made once for each
 *  (`groupsOf`). */
function shadowGroups(device: GPUDevice, programs: ShadowPrograms, shadow: Tessellation['shadow']) {
  let groups = groupsOf.get(shadow.resources)
  if (!groups)
    groupsOf.set(
      shadow.resources,
      (groups = createTessellationGroups(device, programs.layouts, {
        resources: shadow.resources,
      })),
    )
  return groups
}

/** The chain of a raster context: its pipelines, made the first time a frame asks, the groups it
 *  binds, kept while what they name stands, and what the frame set (`bind`) — one record rewritten
 *  in place, which `forget` empties. */
function createShadowChain(ctx: PagedShadowRenderContext) {
  const programs = createShadowPrograms(ctx.device, ctx.layout, ctx.held)
  const listsGroup = listsGroups(ctx.device, programs),
    frameOf = frameGroups(ctx.device, programs)
  const biasGroups = biasGroupsOf(ctx.device, programs)
  /** What the last frame bound: its fields read only between a `bind` and the next `forget`, none
   *  before the first `bind` — no kind of light. */
  const current: ChainFrame = Object.assign({} as ChainFrame, FORGOTTEN)
  const chain: PagedShadowMapTessellation & {
    programs: ShadowPrograms
    bind(
      shadow: Tessellation['shadow'],
      input: TessInput,
      res: PagedShadowResources,
      kinds: number,
    ): void
    forget(): void
  } = {
    get kinds() {
      return current.kinds
    },
    programs,
    bind(shadow, input, res, kinds) {
      current.shadow = shadow
      current.groups = shadowGroups(ctx.device, programs, shadow)
      current.input = input
      current.frame = frameOf(res)
      current.kinds = kinds
      current.bias = undefined
    },
    // The instance it was bound to given back: its programs stay, bound again by the next image
    // that tessellates; the record names nothing of the instance nor of the frame meanwhile.
    forget: () => void Object.assign(current, FORGOTTEN),
    bias(buffer) {
      current.bias = biasGroups(buffer)
    },
    sight: () => current.shadow.sight(),
    begin: (encoder, post) => current.shadow.clear(encoder, post),
    compute: (pass, post, lists, offset, occlusion) =>
      encodeChain(
        pass,
        programs,
        current,
        current.bias!,
        post,
        listsGroup(lists),
        offset,
        occlusion,
      ),
    dice(pass, post, pageCompute) {
      const { shadow, groups, input, frame } = current
      const which = chainOf(post)
      pass.setBindGroup(0, pageCompute)
      pass.setBindGroup(1, groups.of('shadowDice', which, input))
      // Each layer's patches lie in a list of their own, the arguments of its dispatch the chain's.
      for (let layer = 0; layer < DICE_LAYERS.length; layer++) {
        const pool = frame.pools[layer]
        if (!pool) continue
        pass.setPipeline(programs.pipelines.dice[layer]!)
        pass.setBindGroup(2, pool)
        pass.dispatchWorkgroupsIndirect(
          shadow.resources.dispatch,
          dispatchOffset(which, DICE_LAYERS[layer]!.dispatchWord),
        )
      }
    },
  }
  return chain
}

/** The chain of each raster context. */
const chains = new WeakMap<PagedShadowRenderContext, ReturnType<typeof createShadowChain>>()

/** The chain of the raster context `ctx`, made the first time it is asked. */
function chainFor(ctx: PagedShadowRenderContext) {
  let chain = chains.get(ctx)
  if (!chain) chains.set(ctx, (chain = createShadowChain(ctx)))
  return chain
}

/** The settings the chain's uniforms take, rewritten in place by each frame
 *  (`pagedShadowMapTessellation`). */
const settings = frameRecord<TessellationSettings>({
  tessellationDicingRate: 0,
  tessellationMaxPatchesPerGroup: 0,
})

/** The chain of the maps' raster context of `rt` on `device` made and asked ahead at a frame's
 *  entry where the image may cast tessellated shadows — a kind of light asks them (`kindsOf`) —, by
 *  its own set (`ShadowPrograms.ready`): before the session's first image that image waits for it,
 *  after it the set is swapped in, the casters drawn flat meanwhile (`pagedShadowMapTessellation`), and
 *  the image's word on the tessellation (`../../../visibility/tessellation/ready.ts`) never waits
 *  for it, nor follows its pipelines. Nothing where the maps hold no raster context for the
 *  session's graph outputs yet: the frame that makes one asks its chain itself. */
export function askShadowChain(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const ctx = rt.lights.pagedShadow?.res.render
  if (!kindsOf(rt) || !ctx || ctx.device !== device || ctx.held !== rt.vis.rasters) return
  chainFor(ctx).programs.ready(rt.run.gate)
}

/** The chain over the maps `res` lets go of the instance it was last bound to — the displacement
 *  module's stop gave it back (`releaseDisplacement`), a frame tessellates no shadow
 *  (`pagedShadowMapTessellation`) —, its programs kept. Nothing where the maps have no raster context or
 *  it never tessellated. */
export function forgetShadowTessellation(res: PagedShadowResources | undefined) {
  const ctx = res?.render
  if (ctx) chains.get(ctx)?.forget()
}

/** What the tessellation reads of the maps: their resources, whether the frame is drawn as far as
 *  the cache is concerned, and the settings they are planned with (`planMapSettings`, the frame
 *  state's `maps`), whose bias the patches' level of detail reads (`shadowLodScale`). */
type TessellatedMaps = {
  readonly res: PagedShadowResources
  renderedStamp: number
  readonly state: {
    readonly maps: { readonly shadows: Pick<ShadowValues, 'shadowGeometryLodBias'> }
  }
}

/**
 * The shadow maps' tessellation of this frame over the maps of `pagedShadow` (see `PagedShadowMapTessellation`),
 * none where nothing asks it. While its pipelines compile the casters draw the flat triangles they
 * are made of, and the frame is not drawn as far as the cache is concerned (`pagedShadow.renderedStamp`
 * cleared): its pages are not kept as cached, the next image draws them again.
 */
export function pagedShadowMapTessellation(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  pagedShadow: TessellatedMaps,
  pageLayout: GPUBindGroupLayout,
): PagedShadowMapTessellation | undefined {
  const kinds = tessellationWanted(rt) ? kindsOf(rt) : 0
  const tessellation = rt.vis.gpuRaster?.tessellation
  const input = kinds && tessellation ? frameGeometry(rt) : undefined
  // A frame that tessellates no shadow — the tessellation stopped, its instance given back, no kind
  // of light asking it — lets the chain go of what the last one bound: the instance, its groups and
  // the frame's geometry, which it would keep reached.
  if (!kinds || !tessellation || !input) return void forgetShadowTessellation(pagedShadow.res)
  const chain = chainFor(
    pagedShadowRenderContext(pagedShadow.res, device, pageLayout, rt.vis.rasters),
  )
  if (!chain.programs.ready(rt.run.gate)) {
    pagedShadow.renderedStamp = 0
    chain.forget()
    return undefined
  }
  const { shadow } = tessellation
  settings.tessellationDicingRate = readTessellationSetting(rt, 'tessellationDicingRate')
  settings.tessellationMaxPatchesPerGroup = readTessellationSetting(
    rt,
    'tessellationMaxPatchesPerGroup',
  )
  shadow.prepare(
    rt.vis.materialTable.displaced,
    settings,
    rt.run.selectionUniforms.pixelError,
    shadowLodScale(rt, pagedShadow.state.maps.shadows),
  )
  chain.bind(shadow, input, pagedShadow.res, kinds)
  return chain
}
