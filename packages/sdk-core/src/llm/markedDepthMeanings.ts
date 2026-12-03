import { MARKED_DEPTH_RULES, type MarkedDepthField } from '../contracts/markedDepthOptions.ts'

const R = MARKED_DEPTH_RULES

/** What each marked depth setting means, for the schemas an agent reads. */
export const MARKED_DEPTH_MEANINGS = {
  markedDepth: `Whether the marked depth is drawn, a whole number from 0 to 3 (${R.markedDepth.default} by default): 0 off, 1 on with its targets made when an object sets renderMarkedDepth and let go after, 2 on with its targets kept once made, 3 as 2 with the stencil written too (the objects' markedDepthStencilValue through their markedDepthStencilWriteMask).`,
  markedDepthTemporalAAJitter: `Whether the marked depth keeps the temporal jitter of the view; true by default. Off, it is drawn without the jitter, so the edges of a post-process outline do not shimmer. Reads only while the temporal antialiasing runs.`,
} as const satisfies Record<MarkedDepthField, string>
