import { atOpenVerdict, type SettingRule } from '../../../../sdk-core/src/contracts/settingRules.ts'

/**
 * A WRITE AFTER THE OPEN OF A SWITCH DECIDED WHEN THE WORLD OPENS (`atOpen`) IS NEVER SILENT: refused by name, the value left so that
 * reading it back tells the truth, or — a switch the session follows but in part — applied, the part that keeps the open's verdict
 * said. Said once per holder (a world's registry, a session's context) and place, on the console, as the world's other refused
 * writes are (`handles.ts`); the value held written again says nothing.
 */

/** The places each holder said a write after the open of: once per holder and place. */
const said = new WeakMap<object, Set<string>>()

/**
 * A write of `option` into the setting of `rule` at `place` (`world.cut.cutClipPlane`, or the field alone for a session's setter), its
 * value `held` now, by `holder`: whether it goes on (`atOpenVerdict`). Not where the whole switch is decided when the world opens.
 * @throws TypeError naming the field and the values it takes when `rule` takes no such `option`.
 */
export function writeAtOpen(
  holder: object,
  place: string,
  rule: SettingRule,
  option: unknown,
  held: unknown,
) {
  const verdict = atOpenVerdict(rule, option, held)
  if (verdict === undefined) return true
  let places = said.get(holder)
  if (!places) said.set(holder, (places = new Set()))
  if (!places.has(place)) {
    places.add(place)
    console.warn(
      verdict === true
        ? `[trillion3d] ${place}: decided when the world opens; the write is refused, the value stays ${String(held)}`
        : `[trillion3d] ${place}: applied, but ${verdict} keep the verdict the world opened with`,
    )
  }
  return verdict !== true
}
