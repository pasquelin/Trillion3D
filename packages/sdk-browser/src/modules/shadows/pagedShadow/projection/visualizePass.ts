/**
 * Host side of the paged shadow map views' projection (`visualizeWgsl.ts`): which view the diagnostic mode asks for (`pagedShadowVisualizeRequest`), the pipelines of the two kernels, and their
 * dispatch into the colour targets the screen pass (`../debug/visualizeView.ts`) draws. Run after the projection of the frame, over the same pixels, lights and tables, and only while a view
 * is on: the projection, its pipelines and its masks are the same with the view off.
 */
import type { DiagnosticMode } from '../../../../../../sdk-core/src/diagnostic/views.ts'
import { PAGED_SHADOW_MAP_VIEWS } from '../../../../../../sdk-core/src/diagnostic/views.ts'
import {
  COMPUTE,
  computeBufferEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
  namedEntries,
} from '../../../../gpu/core/computeBindings.ts'
import type { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import { hizDepthBindEntries } from '../../../../visibility/hiz/gpu/pyramidTexture.ts'
import { PAGED_SHADOW_PASS_PREFIX } from '../../../../diagnostic/time/stage/passLabels.ts'
import {
  preparedComputePipeline,
  type PreparedPipeline,
} from '../../../../lighting/deferred/fullscreen.ts'
import { programSwapped, type LandingGate } from '../../../../lighting/deferred/compileLedger.ts'
import {
  pagedShadowBindGroupLayoutEntries,
  pagedShadowSpecGroup,
  type PagedShadowResources,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { sharedEntries } from './projectionPipelines.ts'
import { PAGED_SHADOW_PROJECTION_BINDING, pagedShadowProjectionGroups } from './projectionWgsl.ts'
import {
  projectsLocals,
  type PagedShadowProjectionFrame,
  type PagedShadowProjectionSource,
  type PagedShadowProjectionTarget,
} from './projectionPass.ts'
import { pagedShadowProjectionReserve, type PagedShadowProjectionState } from './projectionStore.ts'
import {
  PAGED_SHADOW_VISUALIZE_PARAM_WORDS,
  pagedShadowVisualizeSpecs,
  pagedShadowVisualizeLocalsWgsl,
  pagedShadowVisualizePerLightWgsl,
  pagedShadowVisualizeSunsWgsl,
} from './visualizeWgsl.ts'

/** The pass of the views' kernels. */
const VISUALIZE_PASS = `${PAGED_SHADOW_PASS_PREFIX}visualize`
const VISUALIZE_STEP: GPUComputePassDescriptor = { label: VISUALIZE_PASS }
const VIEW_FORMAT: GPUTextureFormat = 'rgba16float'

/** What the diagnostic mode asks of the views: its mode id, the settings that shape it. */
export interface PagedShadowVisualizeRequest {
  /** The mode id (`PAGED_SHADOW_MAP_VIEWS`). */
  mode: number
  /** The record of the one light shown (`shadowVisualizeLightName`), −1 for every light. */
  light: number
  /** The kept pages only (`shadowVisualizeCachedPagesOnly`). */
  cachedOnly: boolean
  /** The overdraw view's scale, in percent (`shadowVisualizeOverdrawScale`). */
  overdrawScale: number
}

/** @internal The record, among the frame's `lights`, of the light the name `name` picks: the first whose name is exactly it, else the first whose name contains it; −1 (every light) for the empty name or a name no light bears. */
export function visualizedLight(lights: readonly { readonly id: string }[], name: string) {
  if (!name) return -1
  const exact = lights.findIndex((light) => light.id === name)
  return exact >= 0 ? exact : lights.findIndex((light) => light.id.includes(name))
}

/** The request of the diagnostic `diagnostic` under the shadow settings `settings`, the frame's `lights` named by id; none while another view or none is on. */
export function pagedShadowVisualizeRequest(
  diagnostic: DiagnosticMode | undefined,
  settings: {
    shadowVisualizeLightName: string
    shadowVisualizeCachedPagesOnly: boolean
    shadowVisualizeOverdrawScale: number
  },
  lights: readonly { readonly id: string }[],
): PagedShadowVisualizeRequest | undefined {
  const mode = diagnostic && (PAGED_SHADOW_MAP_VIEWS as Record<string, number>)[diagnostic]
  return mode
    ? {
        mode,
        light: visualizedLight(lights, settings.shadowVisualizeLightName),
        cachedOnly: settings.shadowVisualizeCachedPagesOnly,
        overdrawScale: settings.shadowVisualizeOverdrawScale,
      }
    : undefined
}

/** The two kernels of one pool layout, with the group layouts they are bound by. */
interface VisualizePipelines {
  pagedShadowLayout: GPUBindGroupLayout
  sunsLayout: GPUBindGroupLayout
  localsLayout: GPUBindGroupLayout
  perLightLayout: GPUBindGroupLayout
  suns: PreparedPipeline<GPUComputePipeline>
  locals?: PreparedPipeline<GPUComputePipeline>
  perLight?: PreparedPipeline<GPUComputePipeline>
}

/** How the frame's local lights are shown: from the one-pass projection's grid (`grid`), or one by one (`each`, the per-light path); none without a local light. */
type VisualizeLocals = 'grid' | 'each' | undefined

/** The bindings of the suns' kernel: the projection's shared ones, the view's words and its colour target. */
const sunsEntries = () => [
  ...sharedEntries(),
  computeUniformEntry(PAGED_SHADOW_PROJECTION_BINDING.visualize),
  computeStorageTextureEntry(PAGED_SHADOW_PROJECTION_BINDING.visualizeOut, VIEW_FORMAT, 'write-only'),
]

/** The bindings of the per-light kernel: the suns' and the suns' colour. */
const perLightEntries = () => [
  ...sunsEntries(),
  computeTextureEntry(PAGED_SHADOW_PROJECTION_BINDING.visualizeIn, 'unfilterable-float'),
]

/** The bindings of the local lights' kernel: the per-light kernel's, the engine's deferred view, the lights and the shadowed lights' grid. */
const localsEntries = () => [
  ...perLightEntries(),
  computeUniformEntry(PAGED_SHADOW_PROJECTION_BINDING.deferredView),
  computeBufferEntry(PAGED_SHADOW_PROJECTION_BINDING.directLights, 'read-only-storage'),
  computeBufferEntry(PAGED_SHADOW_PROJECTION_BINDING.lightGrid, 'read-only-storage'),
]

function pipelineOf(
  device: GPUDevice,
  pagedShadowLayout: GPUBindGroupLayout,
  groupLayout: GPUBindGroupLayout,
  module: GPUShaderModule,
  entryPoint: string,
) {
  return preparedComputePipeline(device, {
    label: VISUALIZE_PASS,
    layout: device.createPipelineLayout({ bindGroupLayouts: [pagedShadowLayout, groupLayout] }),
    compute: { module, entryPoint },
  })
}

/** The kernels of a device by what their programs read of a pool layout (`visualizeKey`), and each
 *  layout's found once: a set made again over a layout of the same programs — the set a move swaps
 *  in (`pagedShadowVisualizeCompiles`) — finds the kernels compiled for it, no text made at a frame. */
const pipelines = oncePerDevice(() => ({
  byKey: new Map<string, VisualizePipelines>(),
  byLayout: new WeakMap<PagedShadowLayout, VisualizePipelines>(),
}))

/** What the views' programs may read of `layout`: the pool's rows, the classic maps' trace and the
 *  overdraw's slice (`pagedShadowVisualizeSpecs`), the prefiltered distant shadow as the projection's own key
 *  names it (`projectionPipelines.ts`). */
const visualizeKey = ({ poolRowShift, prefilteredDistant, classic, overdraw }: PagedShadowLayout) =>
  `${poolRowShift}${prefilteredDistant ? ':prefiltered' : ''}${classic ? ':classic' : ''}` +
  `${overdraw ? ':overdraw' : ''}`

/** The kernels for the pool `layout` of `device`, the local lights' (`locals`) compiled at the first ask. */
function pipelinesFor(device: GPUDevice, layout: PagedShadowLayout, locals: VisualizeLocals) {
  const { byKey, byLayout } = pipelines(device)
  let made = byLayout.get(layout)
  if (!made) {
    made = byKey.get(visualizeKey(layout))
    if (made) byLayout.set(layout, made)
  }
  if (made && (!locals || (locals === 'grid' ? made.locals : made.perLight))) return made
  if (!made) {
    const pagedShadowLayout = device.createBindGroupLayout({
      label: 'pagedShadow.visualize.pagedShadow',
      entries: pagedShadowBindGroupLayoutEntries(pagedShadowVisualizeSpecs(layout), COMPUTE),
    })
    const sunsLayout = device.createBindGroupLayout({
      label: 'pagedShadow.visualize.suns',
      entries: sunsEntries(),
    })
    made = {
      pagedShadowLayout,
      sunsLayout,
      localsLayout: device.createBindGroupLayout({
        label: 'pagedShadow.visualize.locals',
        entries: localsEntries(),
      }),
      perLightLayout: device.createBindGroupLayout({
        label: 'pagedShadow.visualize.perLight',
        entries: perLightEntries(),
      }),
      suns: pipelineOf(
        device,
        pagedShadowLayout,
        sunsLayout,
        device.createShaderModule({
          label: `pagedShadow.visualize.suns`,
          code: pagedShadowVisualizeSunsWgsl(layout),
        }),
        'pagedShadowVisualizeSuns',
      ),
    }
    byKey.set(visualizeKey(layout), made)
    byLayout.set(layout, made)
  }
  if (locals === 'grid')
    made.locals = pipelineOf(
      device,
      made.pagedShadowLayout,
      made.localsLayout,
      device.createShaderModule({
        label: `pagedShadow.visualize.locals`,
        code: pagedShadowVisualizeLocalsWgsl(layout),
      }),
      'pagedShadowVisualizeLocals',
    )
  else if (locals === 'each')
    made.perLight = pipelineOf(
      device,
      made.pagedShadowLayout,
      made.perLightLayout,
      device.createShaderModule({
        label: `pagedShadow.visualize.perLight`,
        code: pagedShadowVisualizePerLightWgsl(layout),
      }),
      'pagedShadowVisualizeLocals',
    )
  return made
}

/** The compiles of the view's kernels over the pool `next` a set made again binds — those the view drew over `from` with, the suns'
 *  and the local lights' it ran —, each asked off the frame where it is not compiled: what a set move waits for while the diagnostic
 *  mode `diagnostic` shows a view, so the set swapped in shows it at once (`setMoveHeld`). None while no view is shown, or where each
 *  is compiled. */
export function pagedShadowVisualizeCompiles(
  device: GPUDevice,
  diagnostic: DiagnosticMode | undefined,
  from: PagedShadowLayout,
  next: PagedShadowLayout,
) {
  if (!diagnostic || !(PAGED_SHADOW_MAP_VIEWS as Record<string, number>)[diagnostic]) return
  const drawn = pipelines(device).byLayout.get(from)
  const locals: VisualizeLocals = drawn?.locals ? 'grid' : drawn?.perLight ? 'each' : undefined
  const p = pipelinesFor(device, next, locals)
  const stages = [p.suns]
  const localsPipeline = locals === 'grid' ? p.locals : locals && p.perLight
  if (localsPipeline) stages.push(localsPipeline)
  if (stages.every((stage) => stage.ready)) return
  return stages.map((stage) => stage.prepare())
}

/** The views' state of `res`, if the views ever ran for it. */
export const pagedShadowVisualizeStateOf = (res: PagedShadowResources): PagedShadowProjectionState['visualize'] =>
  res.projection?.visualize

/** The views' state of the projection state `held`, made at its first ask, its targets of `width` × `height`. */
function stateOf(device: GPUDevice, held: PagedShadowProjectionState, width: number, height: number) {
  const state = (held.visualize ??= {
    params: device.createBuffer({
      label: 'pagedShadow.visualize.params',
      size: 4 * PAGED_SHADOW_VISUALIZE_PARAM_WORDS,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
    width: 0,
    height: 0,
  })
  if (state.width !== width || state.height !== height) {
    for (const texture of [state.suns, state.locals]) if (texture) retire(device, texture)
    const make = (label: string) =>
      device.createTexture({
        label,
        size: [width, height],
        format: VIEW_FORMAT,
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
      })
    state.suns = make('pagedShadow.visualize.suns')
    state.locals = make('pagedShadow.visualize.locals')
    state.width = width
    state.height = height
  }
  return state
}

/**
 * Draws the view `request` of the frame's lights: the suns' kernel into a colour target of the size of the projection's targets, then, where the frame has local lights, the local lights' kernel on top of
 * it — from the one-pass projection's grid (`projectsLocals`), else light by light as the per-light path projects them; what the screen pass draws is left in `pagedShadowVisualizeStateOf(res).result`. Nothing is encoded while a pipeline compiles: the image
 * is drawn without the view, `gate` told once the kernels land.
 */
export function encodePagedShadowVisualize(
  steps: ComputeRun,
  res: PagedShadowResources,
  frame: PagedShadowProjectionFrame,
  source: PagedShadowProjectionSource,
  target: PagedShadowProjectionTarget,
  request: PagedShadowVisualizeRequest,
  gate: LandingGate,
) {
  const { device, width, height } = frame
  const projection = pagedShadowProjectionReserve(device, res)
  const locals: VisualizeLocals = projectsLocals(frame.lights, source, target)
    ? 'grid'
    : frame.lights.length > 0 && frame.lights[frame.lights.length - 1].type !== 'directional'
      ? 'each'
      : undefined
  const p = pipelinesFor(device, res.layout, locals)
  // What an earlier view drew is not this one's: nothing is shown until this frame's kernels ran.
  if (projection.visualize) projection.visualize.result = undefined
  // Swapped in, each asked (`programSwapped`): the image is drawn without the view while one
  // compiles, never held on it.
  const localsPipeline = locals === 'grid' ? p.locals : locals && p.perLight
  const sunsReady = programSwapped(device, p.suns, gate)
  if (localsPipeline && !programSwapped(device, localsPipeline, gate)) return
  if (!sunsReady) return
  const state = stateOf(device, projection, width, height)
  // The words of the views' uniform (`PAGED_SHADOW_VISUALIZE_PARAM_WORDS`): the last is the overdraw scale, a float.
  const words = new Uint32Array([request.mode, request.light, request.cachedOnly ? 1 : 0, 0])
  new Float32Array(words.buffer)[3] = request.overdrawScale
  device.queue.writeBuffer(state.params, 0, words)
  const pass = steps.pass(VISUALIZE_STEP)
  pass.setBindGroup(
    0,
    pagedShadowSpecGroup(device, p.pagedShadowLayout, res, pagedShadowVisualizeSpecs(res.layout), 'pagedShadow.visualize.pagedShadow'),
  )
  const shared = {
    view: { buffer: projection.uniform! },
    sceneDepth: source.depth,
    normalRough: source.normalRough,
    flags: source.flags,
    blueNoise: projection.blueNoiseView!,
    subsurface: source.subsurface,
    lobes: source.lobes,
    visualize: { buffer: state.params },
  }
  const hiz = hizDepthBindEntries(PAGED_SHADOW_PROJECTION_BINDING.hizDepth, frame.hizDepth)
  pass.setPipeline(p.suns.get()!)
  pass.setBindGroup(
    1,
    device.createBindGroup({
      label: 'pagedShadow.visualize.suns',
      layout: p.sunsLayout,
      entries: [
        ...namedEntries(PAGED_SHADOW_PROJECTION_BINDING, {
          ...shared,
          visualizeOut: state.suns!.createView(),
        }),
        ...hiz,
      ],
    }),
  )
  const groups = [pagedShadowProjectionGroups(width), pagedShadowProjectionGroups(height), 1] as const
  pass.dispatchWorkgroups(...groups)
  let shown = state.suns!
  if (locals) {
    const grid = locals === 'grid'
    pass.setPipeline((grid ? p.locals : p.perLight)!.get()!)
    pass.setBindGroup(
      1,
      device.createBindGroup({
        label: `pagedShadow.visualize.${grid ? 'locals' : 'perLight'}`,
        layout: grid ? p.localsLayout : p.perLightLayout,
        entries: [
          ...namedEntries(PAGED_SHADOW_PROJECTION_BINDING, {
            ...shared,
            visualizeIn: state.suns!.createView(),
            visualizeOut: state.locals!.createView(),
            ...(grid && {
              deferredView: { buffer: source.deferredView! },
              directLights: { buffer: source.directLights! },
              lightGrid: { buffer: target.lightGrid! },
            }),
          }),
          ...hiz,
        ],
      }),
    )
    pass.dispatchWorkgroups(...groups)
    shown = state.locals!
  }
  state.result = { view: shown.createView(), request }
}
