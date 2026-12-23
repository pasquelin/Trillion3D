/**
 * THE SAMPLED LIGHTING'S SETTINGS AS THE FRAME READS THEM, always loaded: the module's word folded in
 * (`followSampledLights`), and what the frame decides from them whether the code arrived or not — the
 * nearest translucent layer handed to it (`lightsFrontLayer`), the transparents' front pass drawn
 * before the shadow maps' marking (`drawsFrontBeforeSampledMarking`), and the cuts of the lit
 * contract (`sampledLightsKey`), on only once the code lit a pass with the sampled light. Settings
 * read, no pass.
 */
import { SAMPLED_LIGHTS_RULES } from '../../../../sdk-core/src/contracts/sampledLightsOptions.ts'
import {
  resolveSettings,
  resolveSettingsStamped,
} from '../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { SampledLightsSettings } from '../../lighting/lightSampling/parameters.ts'
import { litLast } from './sampledOutputs.ts'

/** The view's sampled lighting settings, read by the stamped reader into this one object (an image
 *  where no setting was written costs a compare), the module's word written over its switch. */
const settings: SampledLightsSettings = resolveSettings(SAMPLED_LIGHTS_RULES, {})

/**
 * The view's sampled lighting settings, read now: the ONE reader of the module's word, which its row
 * and its code share. `sampledLights` is whether the view is lit by it: the world's gate where one
 * opened the session (`EngineContext.sampledLightsGate`, read live) — the setting is then the page's
 * word on the module, which the gate follows with the editor's, the quality's and the scene's, never
 * read here beside it —, else the session's own setting (a session no world opened). Written over
 * the field at each read, after the stamped reader, which leaves the field as the last read wrote
 * it until a setting is written: every reader reads the gate of now.
 */
export function followSampledLights(rt: WebgpuPagesRuntime): SampledLightsSettings {
  resolveSettingsStamped(SAMPLED_LIGHTS_RULES, rt.context, settings)
  const gate = rt.context.sampledLightsGate
  if (gate) settings.sampledLights = gate.drawn
  return settings
}

/** Whether the view asks the sampled lighting to light its suns (`sampledLightsDirectional`): no other pass then does, once
 *  it lights. */
export function samplesSuns(rt: WebgpuPagesRuntime) {
  const values = followSampledLights(rt)
  return values.sampledLights && values.sampledLightsDirectional
}

/** Whether the sampled lighting lights the nearest translucent layer (`sampledLightsFrontLayer`): it
 *  is on, whatever the directional lights do (the layer's mark says whether its light holds them). */
export function lightsFrontLayer(rt: WebgpuPagesRuntime) {
  const values = followSampledLights(rt)
  return values.sampledLights && values.sampledLightsFrontLayer
}

/** Whether the view's shadow maps are asked for their pages by the samples: the sampled lighting is
 *  on, shadows its lights by the maps, and marks them from the samples alone. */
export const marksPagesFromSamples = (values: SampledLightsSettings) =>
  values.sampledLights &&
  values.sampledLightsShadowMethod === 'pagedShadowMap' &&
  values.sampledLightsPagedShadowMarkPages

/** Whether the nearest translucent layer is to be drawn before the shadow maps' pages are marked: the
 *  samples of the layer mark them too. */
export function drawsFrontBeforeSampledMarking(rt: WebgpuPagesRuntime) {
  const values = followSampledLights(rt)
  return marksPagesFromSamples(values) && values.sampledLightsFrontLayer
}

/**
 * The sampled cuts of the key of the opaque lit passes (`contractKey`): the local lights' pass adds
 * the light the sampled lighting left in place of walking the lights, and the sun's lights none, once
 * the sampled lighting has lit a pass (`litLast`, so that a frame in which it could not run is lit by
 * the passes it leaves, never by none). Its code absent — its family not arrived, or arrived after a
 * stop that forgot what it lit — nothing lit a pass, and the cuts are off: the lights are walked.
 */
export function sampledLightsKey(
  rt: WebgpuPagesRuntime,
  opaque: boolean,
  key: { sampled?: boolean; sampledSun?: boolean },
) {
  const values = followSampledLights(rt)
  const on = opaque && values.sampledLights && litLast(rt)
  key.sampled = on
  key.sampledSun = on && samplesSuns(rt)
}

/**
 * The sampled cuts of the key the opaque lit pass binds (`sampledLightsKey`, taken at the resolve
 * from the last image) turned off where the sampled lighting did not light this image: read after
 * the `litPass` point, which encodes it and tells whether it lit (`holdLit`). Only turned off, never
 * on: the first image it lights keeps the program its resolve asked, whose lights are walked, and the
 * next takes the cut. Whether it turned them off.
 */
export function unlitSampledCutsOff(
  rt: WebgpuPagesRuntime,
  key: { sampled?: boolean; sampledSun?: boolean },
) {
  if (!key.sampled || litLast(rt)) return false
  key.sampled = key.sampledSun = false
  return true
}
