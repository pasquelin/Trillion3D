import { entryOf } from '../../../../../math/src/sequence/counts.ts'

/** The writes of the main view's render scale and temporal antialiasing, counted from the session's start: every call
 *  of their setters (`setMainRenderScale`, `setWebgpuTemporalAntialiasing` on the main view) moves its count, a write
 *  of the value held too. A reader that wrote one itself knows from its count whether another wrote it since — never
 *  from the value it holds now (`standReference`'s release). */
export interface MainWrites {
  scale: number
  temporal: number
}

const counts = new WeakMap<object, MainWrites>()
const none = (): MainWrites => ({ scale: 0, temporal: 0 })

/** The write counts of the session of `rt`, made at its first write or read. */
export const mainWrites = (rt: object) => entryOf(counts, rt, none)
