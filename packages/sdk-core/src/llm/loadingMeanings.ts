import { LOADING_RULES, type LoadingField } from '../contracts/loadingOptions.ts'
import { ruleProperties } from './settingProperties.ts'

/** What each setting of the loading means (`../contracts/loadingOptions.ts`). */
const LOADING_MEANINGS: Readonly<Record<LoadingField, string>> = {
  loadingVeil:
    'Whether the first image waits for the view ahead to load; off, every image is shown as soon as it is drawn, the world filling in on screen.',
  loadingDither:
    'Whether what arrives while the world loads, an object shown for the first time or the detail that replaces a stand-in, comes in through a dither of finer and finer dots over a fifth of a second instead of at once.',
  loadingMist:
    "Whether the far world not loaded yet stands in a light mist that draws back as it arrives, laid over the page's own fog.",
}

/** The schema of the loading's settings, by their field. */
export const loadingProperties = () => ruleProperties(LOADING_RULES, LOADING_MEANINGS)
