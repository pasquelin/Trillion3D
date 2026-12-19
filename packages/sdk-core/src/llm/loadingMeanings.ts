import { LOADING_RULES, type LoadingField } from '../contracts/loadingOptions.ts'
import { ruleProperties } from './settingProperties.ts'

/** What each setting of the loading means (`../contracts/loadingOptions.ts`). */
const LOADING_MEANINGS: Readonly<Record<LoadingField, string>> = {
  loadingVeil:
    'Whether the first image waits for the view ahead to load; off, every image is shown as soon as it is drawn, the world filling in on screen.',
}

/** The schema of the loading's settings, by their field. */
export const loadingProperties = () => ruleProperties(LOADING_RULES, LOADING_MEANINGS)
