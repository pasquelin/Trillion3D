import { CUSTOM_DEPTH_RULES, type CustomDepthField } from '../contracts/customDepthOptions.ts'

const R = CUSTOM_DEPTH_RULES

/** What each custom depth setting means, for the schemas an agent reads. */
export const CUSTOM_DEPTH_MEANINGS = {
  customDepth: `Whether the custom depth is drawn, a whole number from 0 to 3 (${R.customDepth.default} by default): 0 off, 1 on with its targets made when an object sets renderCustomDepth and let go after, 2 on with its targets kept once made, 3 as 2 with the stencil written too (the objects' customDepthStencilValue through their customDepthStencilWriteMask).`,
  customDepthTemporalAAJitter: `Whether the custom depth keeps the temporal jitter of the view; true by default. Off, it is drawn without the jitter, so the edges of a post-process outline do not shimmer. Reads only while the temporal antialiasing runs.`,
} as const satisfies Record<CustomDepthField, string>
