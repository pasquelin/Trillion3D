/**
 * The traced reflections' door to the renderer: what a frame reads of the trace while its code may be
 * absent — its row of the pass slots (`REFLECTIONS_SLOT`) and the code once its family arrived
 * (`reflectionsCode`), which the pre-light step, the transparents and the reflection view's staging
 * call where they called it before it moved, nothing while it is absent —
 * and the types of what the lighting holds for it: its kernels (`vis.reflectionPipelines`), the
 * inputs the trace binds and the groups its kernels are bound with, kept in the trace's state of a
 * view (`lighting/reflections/traceState.ts`). Their code — the trace's kernels, its encode and
 * groups, its stages, the traced translucency — is the `reflections` family's
 * (`./reflectionsCode.ts`), fetched by the first image of a session where the module runs. The read
 * side the lighting, the view probes, the forward programs and the debug views bind whatever the
 * trace does is no part of it (`lighting/reflections/`). The module's word on the world's images is
 * the world door's (`./world/engine.ts`). Tests read the rest through the kit (`./kit.fixture.ts`).
 */
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { families } from '../../session/host/families.ts'
import { drawnBlendItems } from '../../blend/drawnItems.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { compiledOrStarted } from '../../lighting/deferred/compileLedger.ts'
import type { FrontOutputs } from '../../lighting/reflections/frontLayer.ts'
import { tracesFrontLayer } from '../../lighting/reflections/settings.ts'
import { reflectionsRun } from './world/gate.ts'
import { reflectionsWanted } from './wanted.ts'

export type { ReflectionPipelines } from './reflectionStages.ts'
export type { SurfaceGroups, TraceInputs } from './trace/traceGroups.ts'
export type { HardwareGroups } from './trace/traceHardwareGroups.ts'

/** The traced reflections' code for the session of `rt`: the code once its family arrived, none
 *  before, nor while the module is off (`reflectionsRun`, the world's word read live) — its code
 *  stays loaded, and an image of the module off calls none of it. Read by what the family holds,
 *  never by an ask — a read starts no fetch. Allocation-free. */
export const reflectionsCode = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  reflectionsRun(rt.context) ? families.reflections.held() : undefined

/** What the readiness of a session's trace reads of it (`reflectionsTraceReady`). */
type TraceHolder = Pick<WebgpuPagesRuntime, 'context' | 'vis' | 'gpu' | 'blendState' | 'run'>

/** Whether the transparents' front stage the trace's front layer is drawn with (`frontPass.ts`:
 *  the reflecting surface, `FrontOutputs` 1 or more) is compiled where the session's settings trace
 *  that layer (`tracesFrontLayer`) and its view holds transparents: one still compiling is started
 *  and swapped in, no image waiting for it, the first one included (`compiledOrStarted`, #1677), its
 *  landing drawing the view again. True where the layer is none of the
 *  trace's: no transparent, no front layer wanted, the settings tracing none. */
function frontStageLanded(rt: TraceHolder) {
  const { gpu, blendState } = rt,
    pipelines = rt.vis.blendPipelines
  if (!gpu.device || !pipelines || !gpu.reflection?.front.wanted) return true
  if (!drawnBlendItems(blendState) || !tracesFrontLayer(rt)) return true
  const outputs = Math.max(blendState.frontOutputs, 1) as FrontOutputs
  return compiledOrStarted(gpu.device, pipelines.front(outputs), rt.run.gate, CAUSE.programLanded)
}

/** The front stage the trace's front layer is drawn with (`frontStageLanded`), started by each frame
 *  entry and by prepare once the programs the first image binds landed (`startProgramsAhead`): no
 *  image waits for it — the views' reflections read the trace ready only once it landed, the image
 *  drawn as with the module off meanwhile (#1677). Nothing asked where the trace draws no front
 *  layer. */
export const askTraceFrontStage = (rt: TraceHolder) => void frontStageLanded(rt)

/** Whether the session `rt` holds what its trace runs on: the transparents' front stage its front
 *  layer is drawn with (`frontStageLanded`, asked first, so it compiles beside the kernels), the
 *  traced reflections' code arrived and the session's kernels landed (`vis.reflectionPipelines`).
 *  Until all, its views' reflections' settings resolve as `reflectionQuality: 'off'`
 *  (`createReflectionSettingsReader`): the image of the module off, never a view lit from a
 *  reflection no ray traced, nor one whose front layer no pass drew. Allocation-free. */
export function reflectionsTraceReady(rt: TraceHolder) {
  const front = frontStageLanded(rt)
  return front && !!families.reflections.held() && !!rt.vis.reflectionPipelines
}

/** The traced reflections' code fetched as the preparation of the session `rt` starts, where the
 *  module runs, whatever the settings and the view say: it is on its way while the preparation makes
 *  what the first image binds, and its row asks the trace's kernels once those landed
 *  (`startSlotsAhead`). Nothing awaited: no image waits for the trace (#1677). */
export function reflectionsAhead(rt: Pick<WebgpuPagesRuntime, 'context'>) {
  if (reflectionsRun(rt.context)) families.reflections.get()
}

/** The traced reflections' row of the pass slots: at no point of the frame — its code is called by
 *  the pre-light step, the transparents and the view's staging where the renderer called it
 *  (`reflectionsCode`) —, wanted by an image that would trace (`reflectionsWanted`: the module runs,
 *  the view holds its reflection and is lit, the settings trace), a SUPERSET of what the code draws,
 *  never more. A session's preparation fetches the code on the module's word alone, whatever its
 *  settings and view say (`reflectionsAhead`); the trace's kernels are its code's ask
 *  (`PassSlotCode.ask`). No image waits for either, the first one included (`ahead`, #1677): until
 *  both landed the view is staged and traced by none, as with the module off. No lit resource,
 *  switch nor metric. */
export const REFLECTIONS_SLOT: PassSlot = {
  family: 'reflections',
  points: [],
  wanted: reflectionsWanted,
  ahead: true,
}
