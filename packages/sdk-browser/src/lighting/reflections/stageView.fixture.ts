// The colours the view of the stages paints each stage by, as `stageViewWgsl.ts` documents them, in the order the stages are numbered
// (`REFLECTION_STAGE_*`): what its tests expect, stated apart from what they test.
export const STAGE_HUES = {
  screen: [1, 0, 0],
  meshes: [0, 1, 0],
  scene: [0, 0, 1],
  cache: [0, 1, 1],
  distant: [1, 1, 1],
  nothing: [1, 1, 0],
  unsettled: [1, 0, 1],
} as const

/** The stages by their numbers. */
export const STAGES = Object.keys(STAGE_HUES) as readonly (keyof typeof STAGE_HUES)[]
