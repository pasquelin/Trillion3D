import { LOADING_RULES, type LoadingField } from '../contracts/loadingOptions.ts'
import { ruleProperties } from './settingProperties.ts'

/** What each setting of the loading means (`../contracts/loadingOptions.ts`). */
const LOADING_MEANINGS: Readonly<Record<LoadingField, string>> = {
  loadingVeil:
    'Whether the first image waits for the view ahead to load; off, every image is shown as soon as it is drawn, the world filling in on screen.',
  loadingMist:
    "Whether the far world not loaded yet stands in a light mist while the world loads, which draws back as it arrives, in the sky's colour or the view's background, laid over the page's own fog; loaded, the image is the page's own; a capture and a world in reference mode show none.",
  loadingDither:
    "Whether a mesh that arrives after the first image appears in a screen-space dither over a fifth of a second instead of at once; the first image, a capture, the views other than the page's and a world in reference mode show none.",
  loadingRangeStore:
    "Whether the byte ranges the world reads are kept in the origin's storage while their server marks them fresh, so that the next visit reads them from there; bounded, the oldest let go first; off, nothing is kept or read from there.",
}

/** The schema of the loading's settings, by their field. */
export const loadingProperties = () => ruleProperties(LOADING_RULES, LOADING_MEANINGS)
