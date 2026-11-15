// Whether an image would draw the ambient occlusion with its code, read while the code has not
// arrived (`AMBIENT_OCCLUSION_SLOT.wanted`, `./engine.ts`): from the settings and the frame's facts
// alone, every function the core's, so a frame that wants none fetches no byte of the occlusion.
import {
  AMBIENT_OCCLUSION_RULES,
  ambientOcclusionMode,
  resolveAmbientOcclusion,
  type AmbientOcclusionSettings,
} from '../../../../sdk-core/src/contracts/ambientOcclusionOptions.ts'
import { settingsWatch } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { readShortRangeOcclusion } from '../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { wantsContractLighting } from '../../frame/prepare/lit.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'

/** A runtime's reading of the occlusion's settings: resolved again only when one moved, so a frame
 *  that reads them allocates nothing. */
interface Reading {
  readonly watch: ReturnType<typeof settingsWatch<typeof AMBIENT_OCCLUSION_RULES>>
  settings: AmbientOcclusionSettings | undefined
}
const readings = new WeakMap<WebgpuPagesRuntime, Reading>()

/** What the mode is decided from, refilled at each reading. */
const modeInput = { enabled: false, withScreenProbes: false, rayTraced: { wanted: false } }
const indirect = { bounce: false, shortRange: true }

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
 * Whether the image would draw the occlusion, or leave the lighting a word of it: a view of the
 * contract's lighting that draws light (`wantsContractLighting`, `drawsLit`), in a mode that draws
 * (`ambientOcclusionMode`) — read with the ray-traced method both drawn and not where its setting
 * asks it, since the code draws it only where the image's scene trace is there for it. A SUPERSET
 * of what the code draws: the code draws nothing outside such a view, nor in mode `none`.
 */
export function occlusionWanted(rt: WebgpuPagesRuntime) {
  if (!wantsContractLighting(rt) || !drawsLit(rt.run.diagnostic)) return false
  const settings = settingsOf(rt)
  modeInput.enabled = settings.enabled
  modeInput.withScreenProbes = settings.withScreenProbes
  modeInput.rayTraced.wanted = false
  indirect.bounce = rt.bounce.wanted
  indirect.shortRange = readShortRangeOcclusion(rt)
  if (ambientOcclusionMode(modeInput, indirect) !== 'none') return true
  modeInput.rayTraced.wanted = settings.rayTraced.wanted
  return ambientOcclusionMode(modeInput, indirect) !== 'none'
}
