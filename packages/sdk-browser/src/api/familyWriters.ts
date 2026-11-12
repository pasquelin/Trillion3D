import type { EngineContext } from '../session/engine/types.ts'
import {
  decidedAtOpen,
  readSetting,
  settingWriter,
} from '../../../sdk-core/src/contracts/settingRules.ts'
import {
  setterOf,
  SETTING_FAMILIES,
  type FamilyRules,
  type FamilyTable,
} from '../../../sdk-core/src/runtime/settingFamilies.ts'
import { writeAtOpen } from '../session/world/atOpenWrites.ts'

/**
 * The writers of the families of `table` (`SETTING_FAMILIES`) into `context`, one for each, named
 * `set` and the family's name (`setterOf`): every family but the ones whose settings have a writer
 * of their own each (`named`), which `createExplorerRuleApi` writes. A family added to the table
 * has its writer here, and its documented type in `ExplorerRuleApi`. A setting decided when the
 * world opens (`atOpen`) is refused by its name, once, the value left (`writeAtOpen`): the session
 * that holds `context` has read it.
 */
export function familyWriters(
  context: EngineContext,
  check: () => void,
  table: FamilyTable = SETTING_FAMILIES,
) {
  const writers: Record<string, unknown> = {}
  for (const [name, family] of Object.entries(table))
    if (!family.named) writers[setterOf(name)] = familyWriter(family.rules, context, check)
  return writers
}

/** The session's writer of the settings of `rules` into `context` (`settingWriter`), refusing those decided when the world opens. */
function familyWriter(rules: FamilyRules, context: EngineContext, check: () => void) {
  const write = settingWriter(rules, context as never, check)
  return (field: string, option: unknown) => {
    const rule = rules[field]
    if (rule && decidedAtOpen(rule)) {
      check()
      if (!writeAtOpen(context, field, rule, option, readSetting(rules, context as never, field)))
        return
    }
    write(field as never, option as never)
  }
}
