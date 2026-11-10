/**
 * A compile job's ragdoll as a host names it, and the function that turns it into the form the
 * compiler reads (`args/ragdoll.rs`): `true` or none the defaults, `false` no ragdoll, or an
 * object of the settings (`ragdollAbi.ts`), each left out for its default. A job keeping the
 * defaults keeps its cache key.
 */
import {
  RAGDOLL_FIELD,
  RAGDOLL_OPTION,
  RAGDOLL_RULES,
  RAGDOLL_SETTINGS,
  type RagdollOption,
  type RagdollWire,
} from './ragdollAbi.ts'
import { fieldsOf, isRecord, jsonJobOption, refusal } from './nameMatch.ts'
import { resolveNamed } from './settingRules.ts'

/**
 * The ragdoll the compiler reads for `option`: none when left out or `true` (the defaults, which
 * the compiler fits unasked), `false` none, an object the settings it names, each within its
 * rule.
 * @throws TypeError naming the setting and what it takes when one is wrong.
 */
function resolveRagdoll(option?: RagdollOption | null): false | RagdollWire | undefined {
  if (option === undefined || option === null || option === true) return undefined
  if (option === false) return false
  const refuse = refusal(RAGDOLL_FIELD)
  if (!isRecord(option)) return refuse('must be true, false or an object of settings')
  const fields = fieldsOf(option, [...RAGDOLL_SETTINGS], RAGDOLL_FIELD, refuse)
  return resolveNamed(RAGDOLL_RULES, fields) as RagdollWire
}

/** A job's `ragdoll` as the job field and the command line's flag the compiler reads
 *  (`jsonJobOption`): `fields` left out, `flags` none, when the job keeps the defaults. */
export const ragdollJob = jsonJobOption(RAGDOLL_FIELD, RAGDOLL_OPTION, resolveRagdoll)
