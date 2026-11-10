/**
 * Where each option of a world (`EXPLORER_OPTIONS_SCHEMA`) lives once the world is made, as Unreal's
 * reflection marks a property editable on an instance or on its defaults alone: in a family of the
 * world's settings by name (`Fields.settings`) — its rules' fields, and the registry's settings it
 * places there (`WORLD_SETTING_PLACES`, by their option: `pixelError`, `temporalAntialiasing`,
 * `bounce`) —, written live; through a member of the world, live too
 * (`world.budget.geometryPool`); or read once, by `createWorld`. `Fields.settings` refuses by name,
 * naming its place, an option a member writes and one read once. Read off the engine's own tables:
 * an option is read once where neither a family nor a member takes it.
 */
import { SETTING_FAMILIES, type FamilyName } from '../runtime/settingFamilies.ts'
import { PLACED_IN } from '../world/fields/placedOption.ts'
import { EXPLORER_OPTIONS_SCHEMA } from './explorerOptionsSchema.ts'

/** Where a world option lives: the family of `Fields.settings` that writes it live, the member of
 *  the world that does (`budget.geometryPool`), or `readOnce`, `createWorld`'s alone. */
export type WorldOptionPlace =
  { readonly family: FamilyName } | { readonly member: string } | { readonly readOnce: true }

/** The world options a member of the world writes live beside the families, by the member's path:
 *  a pool's size, `world.budget`'s, which `worldPools` reads the option into at creation
 *  (`session/world/budget.ts`, its test holding the two to one another). */
const LIVE_MEMBERS: Readonly<Record<string, string>> = {
  geometryPoolBytes: 'budget.geometryPool',
  texturePoolBytes: 'budget.texturePool',
}

/** Every world option's place (`WorldOptionPlace`), by its name, in the order the options list
 *  them. Built by a call marked pure: a bundle that never reads it drops it. */
export const WORLD_OPTION_PLACES: Readonly<Record<string, WorldOptionPlace>> =
  /* @__PURE__ */ (() => {
    const live = new Map<string, FamilyName>()
    for (const [family, { rules }] of Object.entries(SETTING_FAMILIES))
      for (const field of Object.keys(rules)) live.set(field, family as FamilyName)
    for (const [family, options] of Object.entries(PLACED_IN))
      for (const option of options) live.set(option, family as FamilyName)
    return Object.fromEntries(
      Object.keys(EXPLORER_OPTIONS_SCHEMA.properties).map((option) => {
        const family = live.get(option)
        const member = LIVE_MEMBERS[option]
        return [option, family ? { family } : member ? { member } : { readOnce: true }]
      }),
    )
  })()
