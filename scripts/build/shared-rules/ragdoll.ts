// The constants of the ragdoll the compiler fits to a skinned model, written once in TypeScript
// (`packages/sdk-core/src/contracts/ragdollAbi.ts`) and printed into the compiler's Rust
// (`../generate-shared-rules.ts`): the job field and flag, the settings' names, defaults and
// ranges, and the roles a part plays, by the name the contract gives them, in the runtime's order
// (`packages/sdk-core/src/physics/ragdoll/ragdollSpec.ts`).
import * as ragdoll from '../../../packages/sdk-core/src/contracts/ragdollAbi.ts'
import { RAGDOLL_ROLES } from '../../../packages/sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import type { SettingRule } from '../../../packages/sdk-core/src/contracts/settingRules.ts'
import { float, header, rustStrings } from './statements.ts'

const snake = (name: string) => name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`).toUpperCase()

/** The Rust constants of one setting `rule`: its name, its default and, a number or a list of
 *  them, its range. */
function settingLines(rule: SettingRule) {
  const name = `RAGDOLL_${snake(rule.field)}`
  const setting = `pub const ${name}_SETTING: &str = ${JSON.stringify(rule.field)};`
  if (rule.kind === 'flag') return `${setting}\npub const DEFAULT_${name}: bool = ${rule.default};`
  if (rule.kind === 'vector') {
    if (!rule.range) throw new Error(`the ragdoll list ${rule.field} has no range`)
    const [low, high] = rule.range
    return [
      setting,
      `pub const DEFAULT_${name}: [f64; ${rule.default.length}] = [${rule.default.map(float).join(', ')}];`,
      `pub const ${name}_RANGE: (f64, f64) = (${float(low)}, ${float(high)});`,
    ].join('\n')
  }
  if (rule.kind === 'choice')
    return `${setting}\npub const DEFAULT_${name}: &str = ${JSON.stringify(rule.default)};`
  if (rule.kind === 'int') {
    const [low, high] = rule.range
    return `${setting}\npub const DEFAULT_${name}: u32 = ${rule.default};\npub const ${name}_RANGE: (u32, u32) = (${low}, ${high});`
  }
  if (rule.kind !== 'float') throw new Error(`a ragdoll setting of kind ${rule.kind}`)
  const [low, high] = rule.range
  return [
    setting,
    `pub const DEFAULT_${name}: f64 = ${float(rule.default)};`,
    `pub const ${name}_RANGE: (f64, f64) = (${float(low)}, ${float(high)});`,
  ].join('\n')
}

/** The ragdoll's shared constants, `compiler/tables/ragdoll/abi.rs`. */
export function ragdollAbiRust() {
  const rules: Readonly<Record<string, SettingRule>> = ragdoll.RAGDOLL_RULES
  const lines = ragdoll.RAGDOLL_SETTINGS.map((field) => settingLines(rules[field]))
  return `${header(['packages/sdk-core/src/contracts/ragdollAbi.ts', 'packages/sdk-core/src/physics/ragdoll/ragdollSpec.ts'], '//!')}

/// The job field naming the ragdoll and the command line's flag holding it as JSON.
pub const RAGDOLL_FIELD: &str = ${JSON.stringify(ragdoll.RAGDOLL_FIELD)};
pub const RAGDOLL_OPTION: &str = ${JSON.stringify(ragdoll.RAGDOLL_OPTION)};
/// The settings' names, defaults and ranges.
pub const RAGDOLL_SETTINGS: ${rustStrings(ragdoll.RAGDOLL_SETTINGS)};
${lines.join('\n')}
/// Which bones a vertex counts for: the bone of its largest weight, or every bone weighting it.
pub const RAGDOLL_VERTEX_WEIGHTS: ${rustStrings(ragdoll.RAGDOLL_VERTEX_WEIGHTS)};
/// The roles a part plays, by the contract's names, in its order.
pub const RAGDOLL_ROLES: ${rustStrings(RAGDOLL_ROLES)};
`
}
