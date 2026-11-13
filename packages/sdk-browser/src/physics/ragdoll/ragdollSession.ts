/**
 * THE RAGDOLLS OF A PHYSICS SESSION (`SessionRagdolls`): each live ragdoll whose model is in the
 * session's scene is made in the module (`ragdollMake.ts`), then each frame its animated targets
 * and drive are sent with the frame's commands, the states a tick brought are drawn at the frame's
 * time (`ragdollStates.ts`) and its bones posed (`ragdollMade.ts`). A level of detail lets the
 * farthest go — past `world.budget.physics.ragdolls` simulated, or beyond the simulation range —,
 * as Unreal's significance manager does (`ragdollLod.ts`). Nothing per frame allocates.
 */
import { hangsUnder } from '../../../../sdk-core/src/world/object/hangsUnder.ts'
import type { SessionRagdolls } from '../session/ragdollHook.ts'
import { createSimulatedIds } from '../simulatedIds.ts'
import { liveRagdolls, type RagdollHandle } from './ragdoll.ts'
import { demote } from './ragdollLod.ts'
import { frameMade, type Made } from './ragdollMade.ts'
import { dropMade, makeMade, type RagdollParts } from './ragdollMake.ts'
import { createRagdollStates } from './ragdollStates.ts'

/** The live ragdolls a walk visits, copied (`liveRagdolls.copyInto`): one a visit disposes or
 *  makes stays walked. Never two walks at once: a visit makes or disposes, and walks nothing. */
const walked: (RagdollHandle | undefined)[] = []

/** `visit` over every live ragdoll, the copy emptied after whatever threw: a ragdoll let go — a
 *  closed world's — is not held there. */
function walkLive(visit: (ragdoll: RagdollHandle) => void) {
  const n = liveRagdolls.copyInto(walked, 0)
  try {
    for (let i = 0; i < n; i++) visit(walked[i]!)
  } finally {
    walked.fill(undefined, 0, n)
  }
}

/** A ragdoll whose root is destroyed goes with it: no bone of it is left to pose. */
const goneWithRoot = (r: RagdollHandle) => {
  if (!r.model._alive) r.dispose()
}

/** The ragdolls of the session `c` (`SessionRagdolls`). */
export function createSessionRagdolls(c: RagdollParts): SessionRagdolls {
  const made = new Map<RagdollHandle, Made>(),
    list: Made[] = []
  const ids = createSimulatedIds<Made>()
  const states = createRagdollStates(c.budget.bodies, ids)
  // A ragdoll is no part of its model's cook: `model.collision` false lets go of the cook alone,
  // as Unreal's physics asset simulates apart from a component's collision preset.
  const wanted = (r: RagdollHandle) => !r._disposed && hangsUnder(r.model, c.root)
  const drop = (m: Made, again: boolean) => {
    dropMade(c, ids, m, again)
    states.forget(m)
    made.delete(m.ragdoll)
    list.splice(list.indexOf(m), 1)
  }
  const adopt = (r: RagdollHandle) => {
    const m = !made.has(r) && wanted(r) ? makeMade(c, ids, r) : null
    if (!m) return
    made.set(r, m)
    list.push(m)
  }
  return {
    reconcile() {
      walkLive(goneWithRoot)
      for (let i = list.length - 1; i >= 0; i--) {
        const m = list[i]
        if (!wanted(m.ragdoll)) drop(m, false)
        else if (m.remakes !== m.ragdoll._remakes) drop(m, true)
      }
      walkLive(adopt)
    },
    frame(t, waiting, steps, seconds, eye, reach) {
      if (!list.length) return false
      demote(list, eye, reach, c.budget.ragdolls)
      let moving = states.apply(t, waiting)
      // The frame's commands go in the next waking message the page sends (`link.flush`).
      const flush = c.s.wakes + 1
      for (let i = 0; i < list.length; i++)
        moving = frameMade(list[i], c.writer, steps, seconds, flush) || moving
      return moving
    },
    receive: (records, steps, heard) => states.receive(records, steps, heard),
    refused(engines) {
      for (const engine of engines) {
        const owner = c.bodies.slots.of(engine)
        const m = owner && 'ragdoll' in owner ? made.get(owner.ragdoll as RagdollHandle) : undefined
        if (!m) continue
        // Its module took it out: let go of, and made again at the next reconcile.
        drop(m, true)
        m.ragdoll._remade()
      }
    },
    clear() {
      while (list.length) drop(list[list.length - 1], false)
    },
    made: () => list,
  }
}
