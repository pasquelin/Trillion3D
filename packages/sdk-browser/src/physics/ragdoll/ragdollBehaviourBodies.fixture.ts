/**
 * The other ragdolls a row's scene holds (`RagdollNeed` `'character'`), as the engine's staging
 * made them beside the test humanoid (`staged`, `RagdollStaged.others`): kept for a test to read,
 * where the first one's parts stood once staged; and bodies a test stands on their feet itself.
 * Lengths in metres, the humanoid's front -z, its right +x.
 */
import assert from 'node:assert/strict'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { centreOf, lineOf, type World } from './ragdollBehaviour.fixture.ts'
import type { Ragdoll, RagdollPartControl, RagdollStaged } from './ragdollTypes.ts'

/** The others staged beside a row's body: their ragdolls, the part of the first its act is about,
 *  and where the first one's parts' capsule centres stood and their lines lay once the row's body
 *  was staged. */
interface Others {
  readonly bodies: readonly Ragdoll[]
  readonly about?: RagdollPartControl
  readonly from: readonly Vector3[]
  readonly lines: readonly Vector3[]
}
const kept = new WeakMap<Ragdoll, Others>()

/** The others staged beside `ragdoll`, a row's body; none for a row with no other body. */
export const othersOf = (ragdoll: Ragdoll) => kept.get(ragdoll)

/** Keeps the others `staged` made beside `ragdoll` (`othersOf`), where the first stands now. */
export function noteOthers(ragdoll: Ragdoll, { others, about }: RagdollStaged) {
  if (others.length) {
    const [first] = others
    kept.set(ragdoll, { bodies: others, about, from: centresOf(first), lines: linesOf(first) })
  }
}

/** Frames a body a test stands takes on its feet before anything is asked of it (`standActive`'s,
 *  `standingBody`'s). */
export const SETTLE = 30

/** `bodies` active on their feet, with no get-up, after `SETTLE` frames of `world`. */
export function standActive(world: World, bodies: readonly Ragdoll[]) {
  for (const body of bodies) {
    body.reflexes = { getUp: 0 }
    body.mode = 'active'
  }
  world.run(SETTLE)
}

/** Each part's capsule centre of `ragdoll` now. */
export const centresOf = (ragdoll: Ragdoll) =>
  ragdoll.asset.parts.map((_, k) => centreOf(ragdoll, k))
/** Each part's capsule line (`lineOf`) of `ragdoll` now. */
export const linesOf = (ragdoll: Ragdoll) => ragdoll.parts.map((_, k) => lineOf(ragdoll, k))

/** The first other staged beside `ragdoll` as a measure reads a showing (`Seen` but what it told,
 *  never heard): itself, and its parts' capsule centres and lines where it was staged, then now. */
export function otherSeen(ragdoll: Ragdoll) {
  const others = othersOf(ragdoll)
  assert.ok(others, 'its scene holds another body')
  const other = others.bodies[0]
  return {
    ragdoll: other,
    frames: [[...others.from], centresOf(other)],
    lines: [[...others.lines], linesOf(other)],
    fell: 0,
  }
}
