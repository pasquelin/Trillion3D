// The colours the view of the stages paints each stage by, as `stageViewWgsl.ts` names them in words, in the order the stages are
// numbered (`REFLECTION_STAGE_*`): what its tests expect, stated apart from what they test — by the colours' names, each one's channels
// once.
const RGB = {
  red: [1, 0, 0],
  green: [0, 1, 0],
  blue: [0, 0, 1],
  cyan: [0, 1, 1],
  white: [1, 1, 1],
  yellow: [1, 1, 0],
  magenta: [1, 0, 1],
} as const

export const STAGE_HUES = {
  screen: RGB.red,
  meshes: RGB.green,
  scene: RGB.blue,
  cache: RGB.cyan,
  distant: RGB.white,
  nothing: RGB.yellow,
  unsettled: RGB.magenta,
} as const

/** The stages by their numbers. */
export const STAGES = Object.keys(STAGE_HUES) as readonly (keyof typeof STAGE_HUES)[]
