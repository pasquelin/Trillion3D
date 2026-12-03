import { WORLD_SETTING_PLACES, type FamilyName } from './settingFamilies.ts'

/** A registry setting placed in a family (`WORLD_SETTING_PLACES`). */
type Placed = keyof typeof WORLD_SETTING_PLACES

/** The registry's placed settings a world option and member of another name writes: the temporal
 *  anti-aliasing's level, `world.temporalAntialiasing`. */
export const PLACED_OPTIONS = { antialiasing: 'temporalAntialiasing' } as const satisfies Partial<
  Record<Placed, string>
>

/** The world options each family holds beside its rules, by family: the registry's placed settings
 *  (`WORLD_SETTING_PLACES`), each by the option and member that writes it — its own name, or the one
 *  `PLACED_OPTIONS` gives it. A family's switches name that member where a field of its object is
 *  one of them (`ruledSwitches.ts`, every world); the fields family says it by that name
 *  (`Fields.settings`), and the LLM kit reads it. Built by a call marked pure. */
export const PLACED_IN: Readonly<Partial<Record<FamilyName, readonly string[]>>> =
  /* @__PURE__ */ (() => {
    const options: Readonly<Partial<Record<Placed, string>>> = PLACED_OPTIONS
    const placed: Partial<Record<FamilyName, string[]>> = {}
    for (const [name, { family }] of Object.entries(WORLD_SETTING_PLACES))
      (placed[family] ??= []).push(options[name as Placed] ?? name)
    return placed
  })()
