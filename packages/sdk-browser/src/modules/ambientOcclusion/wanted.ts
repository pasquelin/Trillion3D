// Whether an image would draw the ambient occlusion with its code, read while the code has not
// arrived (`AMBIENT_OCCLUSION_SLOT.wanted`, `./engine.ts`): from the settings and the frame's facts
// alone, every function the core's, so a frame that wants none fetches no byte of the occlusion.
import {
  AMBIENT_OCCLUSION_RULES,
  ambientOcclusionMode,
  resolveAmbientOcclusion,
  type AmbientOcclusionSettings,
  type IndirectLightState,
} from '../../../../sdk-core/src/contracts/ambientOcclusionOptions.ts'
import { settingsWatch } from '../../../../sdk-core/src/contracts/settingRules.ts'
import type { AmbientOcclusionMethod } from '../../../../sdk-core/src/contracts/ambientOcclusionHorizon.ts'
import type { AmbientOcclusionFrameMetrics } from '../../../../sdk-core/src/contracts/shadowMetrics.ts'
import { readShortRangeOcclusion } from '../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { litView } from '../../frame/prepare/lit.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { slotGateRuns } from '../../session/moduleGates.ts'

/** A runtime's reading of the occlusion's settings: resolved again only when one moved, so a frame
 *  that reads them allocates nothing. */
interface Reading {
  readonly watch: ReturnType<typeof settingsWatch<typeof AMBIENT_OCCLUSION_RULES>>
  settings: AmbientOcclusionSettings | undefined
}
const readings = new WeakMap<WebgpuPagesRuntime, Reading>()

/** What the mode is decided from (`ambientOcclusionMode`), refilled at each reading. */
const modeInput = { enabled: false, withScreenProbes: false, rayTraced: { wanted: false } }
/** The image's indirect light as the row reads it; the code reads it into its state's own. */
const rowIndirect: IndirectLightState = { bounce: false, shortRange: true }

/** The occlusion's settings as `rt` holds them now (`resolveAmbientOcclusion`). */
function settingsOf(rt: WebgpuPagesRuntime) {
  let reading = readings.get(rt)
  if (!reading) {
    reading = { watch: settingsWatch(AMBIENT_OCCLUSION_RULES), settings: undefined }
    readings.set(rt, reading)
  }
  const values = reading.watch.read(rt.context)
  if (reading.watch.moved || !reading.settings) reading.settings = resolveAmbientOcclusion(values)
  return reading.settings
}

/**
 * Whether the session's views may draw the occlusion as far as the module's word goes: the one
 * reading of the ambient occlusion module's word (`EngineContext.ambientOcclusionGate`, read live),
 * which the row (`occlusionWanted`), the code (`./frame.ts`, ahead of any reading of its settings)
 * and the lighting's keep of the scene trace for its ray-traced method (`rayTracedAoTraced`) share. The module is a switch over the
 * settings, never in their place: off, no view draws it whatever they say; on — or no world's word,
 * a measurement's session —, the settings decide, as a saved scene, a quality level, the page or
 * the editor wrote them.
 */
export const occlusionRuns = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  slotGateRuns(rt.context.ambientOcclusionGate)

/**
 * The mode an image of `settings` draws the occlusion in (`ambientOcclusionMode`), the ray-traced
 * method counted where `traced` says, and the image's indirect light read into `indirect`: whether
 * the bounce is on — the world's probes, and the screen probes over them, light the pixels, so that
 * the probes' own occlusion is the one there — and the short-range occlusion's switch as written,
 * which decides whether the probes' light is occluded here. The reference decides on the settings:
 * a bounce that has not yet rigged its probes counts. The one reading of the row and the code
 * (`./frame.ts`), so what the row wants follows what the code draws; neither asks it while the
 * module is off (`occlusionRuns`).
 */
export function occlusionMode(
  rt: WebgpuPagesRuntime,
  settings: AmbientOcclusionSettings,
  traced: boolean,
  indirect: IndirectLightState,
) {
  modeInput.enabled = settings.enabled
  modeInput.withScreenProbes = settings.withScreenProbes
  modeInput.rayTraced.wanted = traced
  indirect.bounce = rt.bounce.wanted
  indirect.shortRange = readShortRangeOcclusion(rt)
  return ambientOcclusionMode(modeInput, indirect)
}

/**
 * Whether the image would draw the occlusion, or leave the lighting a word of it: a view of the
 * contract's lighting whose own switch draws light (`litView`) and whose mode shows it lit
 * (`drawsLit`), in a mode that draws (`occlusionMode`) — read with the ray-traced method both drawn
 * and not where its setting asks it, since the code draws it only where the image's scene trace is
 * there for it. A SUPERSET of what the code draws: the frame calls the code only in a view whose
 * switch draws light (`render/preLight.ts`, `overrides.lighting`), and the code draws nothing in a
 * view not shown lit, nor in mode `none`; a view that draws none — the sky light's capture of the
 * emission alone — fetches nothing, nor one whose module is off (`occlusionRuns`), its settings
 * unread.
 */
export function occlusionWanted(rt: WebgpuPagesRuntime) {
  if (!litView(rt) || !drawsLit(rt.run.diagnostic) || !occlusionRuns(rt)) return false
  const settings = settingsOf(rt)
  if (occlusionMode(rt, settings, false, rowIndirect) !== 'none') return true
  return settings.rayTraced.wanted && occlusionMode(rt, settings, true, rowIndirect) !== 'none'
}

/** The occlusion's metric for a view that draws none, by the method the settings name: as its code
 *  publishes it (`ambientOcclusionMetrics`, `./frame.ts`) for a view whose occlusion holds no texture
 *  and was not refused — one frozen record a method, so a frame reads it without making one. */
const idleOf = (method: AmbientOcclusionMethod): AmbientOcclusionFrameMetrics =>
  Object.freeze({ method, drawn: false, bytes: 0, why: null })
const IDLE: Record<AmbientOcclusionMethod, AmbientOcclusionFrameMetrics> = {
  disc: idleOf('disc'),
  horizon: idleOf('horizon'),
}

/** What the occlusion's metric reads while its code is absent (`AMBIENT_OCCLUSION_SLOT.idleMetric`):
 *  the code's reading of a view that draws none — nothing drawn, no byte, no refusal, the method the
 *  settings name — once the view has its lighting, whose first image makes the code's state; none
 *  before. */
export const occlusionIdleMetric = (rt: WebgpuPagesRuntime) =>
  rt.gpu.deferred ? IDLE[settingsOf(rt).method] : undefined
