import { numberSetting, rulesOf } from './settingRules.ts'

/**
 * The rules of a matter's shares of what a tyre leaves on it (`PhysicsMatter.rubber`, `print`), as
 * a material and a body set them over their preset (`Material.rubber`, `PhysicsBodyOptions.print`):
 * each a number from 0 to 1, refused past it — a negative print is the tyre marks' word for a
 * track's links —, its default the matter's of a material that says nothing (`DEFAULT_MATTER`).
 */
export const MATTER_SHARE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The share of a sliding tyre's rubber a ground keeps: 1 a road, near 0 a loose or soft
     *  ground. Takes a number from 0 to 1. @defaultValue 1 */
    rubber: numberSetting('rubber', 1, [0, 1]),
    /** The share of print a loaded tyre or track presses into a ground: 0 a hard one, 0.8 mud.
     *  Takes a number from 0 to 1. @defaultValue 0 */
    print: numberSetting('print', 0, [0, 1]),
  }))()
