import { intensityOf, lightColour } from '../../../../sdk-core/src/scene/light/fields.ts'
import { contactShadowOfLight } from '../../../../sdk-core/src/scene/light/lightContactShadow.ts'
import type { SceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { readSurfaceAtlasSetting } from '../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import { effectiveSkyLightColor, skyLightStateOf } from '../render/skyLightState.ts'
import { skyShown } from '../../modules/sky/read/engine.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** The factor a colour must grow or shrink by to be a big change of the lighting. */
const BIG_CHANGE = 4
/** The least colour a change is measured against, so that a light that appears or goes is a change of its whole. */
const LEAST_COLOUR = 0.00001

/** The greatest channel of the declared colour times the intensity of the first directional light of the store that gives indirect light
 *  (before the air tints it, which follows the sun's height and is no change of the light); zero where none does. */
function sunColourOf(store: Pick<SceneLightStore, 'ids' | 'light'>) {
  for (const id of store.ids) {
    const light = store.light(id)
    if (light?.kind !== 'directional' || contactShadowOfLight(light).indirectLightingIntensity <= 0)
      continue
    return maxOf(lightColour(light)) * intensityOf(light)
  }
  return 0
}

/** Whether `now` is more than `BIG_CHANGE` times, or less than its inverse, what `before` was. */
const changedGreatly = (before: number, now: number) => {
  const ratio = Math.max(before, LEAST_COLOUR) / Math.max(now, LEAST_COLOUR)
  return ratio > BIG_CHANGE || ratio < 1 / BIG_CHANGE
}

/**
 * The colours of the sun and of the sky light this image against the last — the sky light's as it
 * gives it, none while the sky is not shown
 * (`skyShown`: the image is of no sky, its light comes whole at the landing): a change of either by more than four
 * times, up or down, is a big change of the lighting, and the probes it left are of a lighting that
 * was. Where the setting allows (`surfaceAtlasPropagateGlobalLightingChange`), the cache the probes
 * hold is discarded and the image traces every probe it reads at no budget (`probes.discard`), and
 * the view probes read no history in it (`bounce.historyLost`); so does a reference's first image (`bounce.anew`). The colours are
 * kept either way.
 */
export function followGlobalLighting(rt: WebgpuPagesRuntime, probes: { discard(): void }) {
  const { bounce, lights } = rt
  const { source } = skyLightStateOf(rt)
  // No sun lights the probes while the lights are off (`lampsOn`).
  const sun = lights.lampsOn ? sunColourOf(lights.store) : 0
  const sky = source && skyShown(rt) ? maxOf(effectiveSkyLightColor(source, true)) : 0
  const changed = changedGreatly(bounce.sunColour, sun) || changedGreatly(bounce.skyColour, sky)
  bounce.sunColour = sun
  bounce.skyColour = sky
  bounce.historyLost =
    bounce.anew ||
    (changed && readSurfaceAtlasSetting(rt, 'surfaceAtlasPropagateGlobalLightingChange'))
  bounce.anew = false
  if (bounce.historyLost) probes.discard()
}
