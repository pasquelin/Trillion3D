/**
 * A ragdoll's tuning as the page holds it (`Ragdoll.tuning`): the defaults (`RAGDOLL_TUNING`), its
 * asset's `tuning` over them, then what the page set — kept over an asset swapped —, each value the
 * page sets checked as an asset's are (`checkRagdollTuning`). A change is counted, and written to
 * the module by the next frame of its made ragdoll (`ragdollLayout.ts` RAGDOLL_TUNE), each length
 * in metres for its body (`scaledTuning`, `ragdollMeasures.ts`); a ragdoll made is written its own
 * at once.
 */
import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  checkRagdollTuning,
  refuseRagdollProblems,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollCheck.ts'
import { writeRagdollTune } from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import {
  defaultTuning,
  patchTuning,
  scaledTuning,
  type RagdollMeasures,
  type RagdollTuningPatch,
  type RagdollTuningValues,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { frozenCopy } from './ragdollFrozen.ts'
import type { RagdollTuning } from './ragdollTypes.ts'

/** The tuning of one ragdoll (`Ragdoll.tuning`), `asked` told of each change. */
export class TuningControl {
  #values: RagdollTuningValues
  /** What the page set, by group then name. */
  readonly #page: Record<string, Record<string, number>> = {}
  /** The values as last read, until one changes. */
  #read: RagdollTuning | null = null
  readonly #asked: () => void
  /** Counts its changes: a frame writes them once (`write`). */
  changes = 0
  constructor(asset: RagdollAsset, asked: () => void) {
    this.#asked = asked
    this.#values = this.#over(asset)
  }
  /** The defaults, `asset`'s tuning over them, then the page's. */
  #over(asset: RagdollAsset) {
    const values = defaultTuning()
    if (asset.tuning) patchTuning(values, asset.tuning)
    patchTuning(values, this.#page as RagdollTuningPatch)
    return values
  }
  /** Its values, read only. */
  get values() {
    return (this.#read ??= frozenCopy(this.#values))
  }
  /** Its asset swapped for `asset`: its values over the defaults, the page's over them. */
  reset(asset: RagdollAsset) {
    this.#values = this.#over(asset)
    this.#read = null
  }
  /** Forgets what the page set — `asset`'s tuning over the defaults again —; counted when the
   *  page had set a value. */
  forget(asset: RagdollAsset) {
    const groups = Object.keys(this.#page)
    if (!groups.length) return
    for (const group of groups) delete this.#page[group]
    this.reset(asset)
    this.changes++
    this.#asked()
  }
  /** Sets each value `patch` gives, all checked before any is set (`checkRagdollTuning`, a
   *  `RangeError` naming the first problem); counted when one changed. A group given no value
   *  keeps nothing of the page's. */
  set(patch: RagdollTuningPatch) {
    refuseRagdollProblems(checkRagdollTuning(patch))
    for (const [group, values] of Object.entries(patch) as [string, Record<string, number>][])
      if (Object.keys(values).length) Object.assign((this.#page[group] ??= {}), values)
    if (!patchTuning(this.#values, patch)) return
    this.#read = null
    this.changes++
    this.#asked()
  }
  /** Writes it for the made ragdoll `id`, its lengths in metres for a body of `measures`, through
   *  `scratch` (`RAGDOLL_TUNING_COUNT` floats). */
  write(writer: CommandWriter, id: number, measures: RagdollMeasures, scratch: Float32Array) {
    writeRagdollTune(writer, id, scaledTuning(this.#values, measures, scratch))
  }
}
