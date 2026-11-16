// The tracks' own defaults, apart from the tracks: what they play by (`animationTrack.ts`,
// `audioTrack.ts`) and the schema the editor reads publishes (`../../llm/sequenceSchema.ts`).

/** The layer an animation track's actions take by default: over a model's own animation, at 0. */
export const SEQUENCE_LAYER = 100

export const MAX_DESYNC = 0.5
