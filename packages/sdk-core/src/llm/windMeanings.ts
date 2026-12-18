import { WIND_RULES, type WindField } from '../contracts/windOptions.ts'
import { ruleProperties } from './settingProperties.ts'

/** What each setting of the wind means (`../contracts/windOptions.ts`). */
const WIND_MEANINGS: Readonly<Record<WindField, string>> = {
  windDirection:
    'Degrees on the ground the wind blows toward, from the world +X axis turning toward +Z: 0 along +X, 90 along +Z.',
  windSpeed:
    'Metres per second the wind blows at between its gusts, and the speed its swirls drift at along its direction; 0 is still air.',
  windGustStrength:
    "How much a gust adds to the wind's speed at its height: 1 doubles it, 0 no gust.",
  windGustFrequency:
    'Gusts a second on average, in hertz, each rising and falling smoothly; 0 none.',
  windScale:
    'Metres across the wind swirls: the size of the patches of stronger and weaker air that drift over the ground.',
}

/** The schema of the wind's settings, by their field. */
export const windProperties = () => ruleProperties(WIND_RULES, WIND_MEANINGS)
