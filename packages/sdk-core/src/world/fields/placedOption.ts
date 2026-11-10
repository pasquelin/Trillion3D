import { WORLD_SETTING_PLACES, type FamilyName } from '../../runtime/settingFamilies.ts'

/** A registry setting placed in a family (`WORLD_SETTING_PLACES`). */
type Placed = keyof typeof WORLD_SETTING_PLACES

/** The registry's placed settings a world option and member of another name writes: the temporal
 *  anti-aliasing's level, `world.temporalAntialiasing`. Reflection data of the fields family and the
 *  LLM kit (`WORLD_OPTION_PLACES`), never the CDN core's. */
export const PLACED_OPTIONS = { antialiasing: 'temporalAntialiasing' } as const satisfies Partial<
  Record<Placed, string>
>

/** The world options each family holds beside its rules, by family: the registry's placed settings
 *  (`WORLD_SETTING_PLACES`), each by the option and member that writes it — its own name, or the one
 *  `PLACED_OPTIONS` gives it —, what `Fields.settings` names it by in its family. The one reading of
 *  them, the fields family's and the LLM kit's. Built by a call marked pure. */
export const PLACED_IN: Readonly<Partial<Record<FamilyName, readonly string[]>>> =
  /* @__PURE__ */ (() => {
    const options: Readonly<Partial<Record<Placed, string>>> = PLACED_OPTIONS
    const placed: Partial<Record<FamilyName, string[]>> = {}
    for (const [name, { family }] of Object.entries(WORLD_SETTING_PLACES))
      (placed[family] ??= []).push(options[name as Placed] ?? name)
    return placed
  })()
