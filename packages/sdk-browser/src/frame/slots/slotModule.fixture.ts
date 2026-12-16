// A slot module's life over a session of the lit quad (`./passSlot.fixture.ts`): its session, its
// code served at once and closed with the test; a session that holds nothing of it asking nothing,
// the module on or off; its stop giving back all the session holds of it. For the modules' own tests
// (`modules/marks/marksModule.test.ts`, `modules/decals/decalsModule.test.ts`).
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import type { FamilyName } from '../../session/host/families.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { draw, litSession, servedFamily } from './passSlot.fixture.ts'
import type { PassSlot } from './passSlot.ts'

/** A session of the lit quad (`litSession`). */
type ModuleSession = ReturnType<typeof litSession>

/** The world's word on a module, as its life writes it: drawn or not. */
type ModuleGate = { drawn: boolean }

/** A session of the lit quad over `context`, the family `name` served its code (`load`) at once;
 *  the session closed and the family put back with the test `t`. */
export function moduleSession<N extends FamilyName>(
  t: TestContext,
  name: N,
  load: Parameters<typeof servedFamily<N>>[1],
  context: Partial<EngineContext>,
) {
  const served = servedFamily(name, load)
  served.open()
  const session = litSession(context)
  t.after(() => {
    session.close()
    served.restore()
  })
  return { served, session }
}

/** A session that holds nothing of the row `slot`: prepared and two images drawn, the module's
 *  `gate` turned off — nothing held to give back —, then on again and two images drawn; none of its
 *  code asked (`served`) nor any of its passes (`passes`) drawn. */
export async function emptyAsksNothing(
  session: ModuleSession,
  served: ReturnType<typeof servedFamily>,
  gate: ModuleGate,
  slot: PassSlot,
  passes: () => number,
) {
  await session.backend.prepare()
  await draw(session.backend, 2)
  gate.drawn = false
  assert.equal(session.backend.releasePassSlot(slot.family), false, 'nothing held to give back')
  gate.drawn = true
  await draw(session.backend, 2)
  assert.deepEqual([served.asked(), passes()], [0, 0])
}

/** The module's stop, as its life writes it: its `gate` off — its row `slot` wanted no more —, then
 *  what the session holds of it given back once and nothing after; `buffers`, those it made,
 *  destroyed at once — stopped outside any frame, no encoder open that may name them, not left for a
 *  later submit (`releasePassSlot`'s `destroyRetired`) —; three images drawn while off, none of its
 *  passes (`passes`) among them. Its passes as they stood before those images. */
export async function stopGivesBack<Passes>(
  session: ModuleSession,
  gate: ModuleGate,
  slot: PassSlot,
  buffers: ModuleSession['gpu']['buffers'],
  passes: () => Passes,
) {
  gate.drawn = false
  assert.equal(slot.wanted(session.rt), false, 'its code is asked no more')
  assert.equal(session.backend.releasePassSlot(slot.family), true, 'what it held given back')
  assert.equal(session.backend.releasePassSlot(slot.family), false, 'nothing left')
  const destroyed = buffers.filter((made) => session.gpu.destroyed.includes(made)).length
  assert.equal(destroyed, buffers.length, 'gone at once, no image naming them')
  const before = passes()
  await draw(session.backend, 3)
  assert.deepEqual(passes(), before, 'none drawn while off')
  return before
}
