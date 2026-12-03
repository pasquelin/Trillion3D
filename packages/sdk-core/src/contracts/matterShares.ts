import { numberSetting, rulesOf } from './settingRules.ts'

/**
 * The rules of a matter's shares of what a tyre leaves on it (`PhysicsMatter.rubber`, `print`), as
 * a material and a body set them over their preset (`Material.rubber`, `PhysicsBodyOptions.print`):
 * each a number from 0 to 1, refused past it — a negative print is the tyre marks' word for a
 * track's links —, its default the matter's of a material that says nothing (`DEFAULT_MATTER`).
 */
export const MATTER_SHARE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The share of a sliding tyre's rubber the bodies wearing it keep (the tyre marks,
     *  `world.marks`), 0 to 1; unset, the preset's, else 1. Takes a number from 0 to 1.
     *  @defaultValue 1 */
    rubber: numberSetting('rubber', 1, [0, 1]),
    /** The share of print a loaded tyre or track presses into the bodies wearing it, 0 to 1; unset,
     *  the preset's, else 0. Takes a number from 0 to 1. @defaultValue 0 */
    print: numberSetting('print', 0, [0, 1]),
  }))()
