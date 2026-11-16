// The traced reflections module's stop gives back every resource the trace made of a session, by
// whatever label: what a session holds of the reflections once it traced and stopped is what a
// session that never traced holds. Retired, they are destroyed once no image may name them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, litSession } from '../../frame/slots/passSlot.fixture.ts'
import { destroyAllRetired } from '../../gpu/core/frameRetire.ts'
import { GRID, held, type Session, tracedWorld, until } from './tracedWorld.fixture.ts'

/** The reflections' resources by their labels: the view's, the trace's, the see-through surfaces'. */
const REFLECTIONS = /^Trillion3D (reflection|traced translucency)/

/** The textures and buffers of the reflections `session`'s device made and has not destroyed. */
const alive = ({ gpu }: Session) =>
  [...gpu.textures, ...gpu.buffers].filter(
    (made) => REFLECTIONS.test(made.label ?? '') && !gpu.destroyed.includes(made),
  )

test('the stop gives back every resource the trace made, whatever its label: none left once destroyed', async (t) => {
  // What a session holds of the reflections that never traced: its view staged, traced by none.
  const quiet = litSession({ reflectionsGate: { drawn: false } } as never)
  t.after(() => quiet.close())
  await quiet.backend.prepare()
  await draw(quiet.backend, 3)
  const untraced = new Set(alive(quiet).map(({ label }) => label))
  const world = tracedWorld(t)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await until(session, () => held(session).grids > 0)
  const traced = alive(session).filter(({ label }) => !untraced.has(label))
  assert.ok(
    traced.some(({ label }) => label === GRID),
    'the trace made its grids, and what else it holds',
  )
  world.modules.page.set('reflections', false)
  destroyAllRetired(session.rt.gpu.device!)
  const left = traced.filter((made) => !session.gpu.destroyed.includes(made))
  assert.deepEqual(
    left.map(({ label }) => label),
    [],
    'every one given back',
  )
})
