import { settingFits, type SettingRule } from '../../../sdk-core/src/contracts/settingRules.ts'

/** A value `rule` takes other than `now`: the other switch, another name, numbers moved within
 *  their range — the first candidate the rule's own check takes. */
export function another(rule: SettingRule, now: unknown): unknown {
  if (rule.kind === 'flag') return !now
  if (rule.kind === 'choice') return rule.choices.find((name) => name !== now)
  if (rule.kind === 'text') return now === 'headless' ? 'a world' : 'headless'
  if (rule.kind === 'vector') {
    const [low, high] = rule.range ?? [-1, 2]
    return (now as number[]).map((n) => (n === (low + high) / 2 ? low : (low + high) / 2))
  }
  const at = now as number,
    [low, high] = rule.range
  const near = [at + 1, at - 1, at * 2, at / 2, 1, 0.5, 2, 0, low, high, (low + high) / 2]
  return near.find((n) => n !== at && settingFits(rule, n))
}
