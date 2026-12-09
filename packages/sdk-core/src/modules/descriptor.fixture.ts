// A module's declaration as the tests of every module read it, in the package that declares them.
import type { ModuleDescriptor } from './descriptor.ts'
import { MODULE_SETTING_FAMILIES } from './settingFamilies.ts'
import type { EngineModuleName } from './table.ts'

/** A module's declaration as its tests read it: its name, whether it runs by default, the modules
 *  it requires and its parts. */
export const declared = ({ name, enabledByDefault, requires, parts }: ModuleDescriptor) => [
  name,
  enabledByDefault,
  requires,
  parts,
]

/** The settings families that act through the module `name` alone (`MODULE_SETTING_FAMILIES`). */
export const ownedFamilies = (name: EngineModuleName) =>
  Object.keys(MODULE_SETTING_FAMILIES).filter(
    (family) => MODULE_SETTING_FAMILIES[family as keyof typeof MODULE_SETTING_FAMILIES] === name,
  )
