/**
 * The ragdolls' states a tick brings (`ragdollLayout.ts`): each made ragdoll's parts kept as two
 * steps (`../step/twoSteps.ts`) under its id's slot and drawn between them at the frame's time, as
 * a body's pose is; its status told to it. Read in place: one view of a tick's words, no record
 * copied.
 */
import { slerpArc } from '../../../../math/src/quaternion/quaternion.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_MODE,
  RAGDOLL_STATE_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { interpolateAll, landAll } from '../drawnPoses.ts'
import { keptBefore, type TickRecords } from '../protocol.ts'
import { createTwoSteps } from '../step/twoSteps.ts'
import { keyOf, showsBodies, type Made } from './ragdollMade.ts'
import { LASTING } from './ragdollParts.ts'

/** `made`'s bodies drawn at `t` of their step: between its two states, past 1 their step
 *  continued (`interpolateAll`), at 1 on the newest. */
function placeBodies(made: Made, t: number) {
  const { position, quaternion } = made.pose.sim,
    { list } = made
  if (t === 1) landAll(list, list.length, made.to, position, quaternion)
  else interpolateAll(list, list.length, made.from, made.to, made.arcs, t, position, quaternion)
  made.moved = true
}

/** A float view of `words`, or `null`. */
const floatsOf = (words: Uint32Array | null) =>
  words && new Float32Array(words.buffer, words.byteOffset, words.length)

/** The taker of a tick's records of the ragdolls `ids` names: each record's states into `steps2`
 *  under its ragdoll's key, the ragdoll under that key in `byKey`. */
function recordTaker(
  steps2: ReturnType<typeof createTwoSteps>,
  byKey: (Made | undefined)[],
  ids: { of(id: number): Made | null },
) {
  /** Takes the record at `at` of a tick that had `heard` the page's first waking messages; whether
   *  it changed its ragdoll's states. */
  return (
    records: TickRecords,
    floats: Float32Array,
    earlier: Float32Array | null,
    at: number,
    heard: number,
  ) => {
    const { words, befores } = records,
      m = ids.of(words[at])
    // A record of a ragdoll the page gave back to the animation since, nothing to draw — but one
    // set on its ground, whose bodies are its animation raised onto it (`showsBodies`), and one
    // with a part torn off, which lies where it went in every mode.
    if (!m || (!showsBodies(m.mode, m.grounded) && !words[at + 4])) return false
    // Given back to the animation on the page, a record its bodies wrote before the module took the
    // mode changes none of its states: a bit that rose meanwhile is told by the next record after
    // a mode set back first. Once `'animated'` is sent, it has neither fallen nor settled
    // (`frameMade`): a record — one its bodies wrote before the module took the mode, one set on
    // its ground, one with a part torn off — tells what lasts for its rig's life alone.
    const animated = m.mode === RAGDOLL_MODE.animated,
      status = words[at + 2]
    if (animated || m.ragdoll.mode !== 'animated')
      m.ragdoll._reported(animated ? status & LASTING : status, words[at + 3], words[at + 4], heard)
    const key = keyOf(m),
      kept = earlier && keptBefore(words[at], befores![at]) ? earlier : null
    if (!steps2.recordAt(key, m, floats, at + RAGDOLL_STATE_WORDS, kept, byKey[key] !== m))
      return false
    byKey[key] = m
    for (let k = 0; k < m.list.length; k++) {
      const turn = k * PART_POSE_WORDS + 3
      slerpArc(m.arcs, k * 3, m.from, turn, m.to, turn)
    }
    return true
  }
}

/** The states of the ragdolls `ids` names, under keys below `capacity`. */
export function createRagdollStates(capacity: number, ids: { of(id: number): Made | null }) {
  const steps2 = createTwoSteps(capacity)
  const byKey: (Made | undefined)[] = []
  const alive = (key: number) => byKey[key] !== undefined
  const drawAll = (moving: Readonly<Int32Array>, count: number, t: number) => {
    for (let i = 0; i < count; i++) placeBodies(byKey[moving[i]]!, t)
  }
  // A ragdoll a stepped tick said nothing of stands where its last step left it.
  const land = (key: number) => byKey[key] && placeBodies(byKey[key], 1)
  const take = recordTaker(steps2, byKey, ids)
  return {
    /** Draws every ragdoll on its way at `t` of its step; whether one still is. */
    apply: (t: number, waiting: boolean) => steps2.apply(t, waiting, alive, drawAll),
    /** A tick's records, after `steps` fixed steps, the tick having `heard` the page's first waking
     *  messages (`PhysicsResults.heard`); whether one changed. */
    receive(records: TickRecords | null, steps: number, heard: number) {
      steps2.begin(steps)
      let received = false
      if (records) {
        const floats = floatsOf(records.words)!,
          earlier = floatsOf(records.befores)
        for (let at = 0; at < records.words.length;) {
          received = take(records, floats, earlier, at, heard) || received
          at += RAGDOLL_STATE_WORDS + records.words[at + 1] * PART_POSE_WORDS
        }
      }
      steps2.end(land)
      return received
    },
    /** `made` leaves: its key names nothing. */
    forget: (made: Made) => void (byKey[keyOf(made)] = undefined),
  }
}
