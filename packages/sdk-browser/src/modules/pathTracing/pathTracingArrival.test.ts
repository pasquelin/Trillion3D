// The path tracer's code arriving in a session (`frame/slots/run.ts`, `askPassSlots`), its family
// served by the test behind a gate: a session that wants it from its opening ends its preparation
// once the code arrived, and traces; a view that comes to want it later draws on without it, no
// frame held, and traces once the code arrived; a code refused keeps the view drawing, the refusal
// told once for its round; a view that never wants it never loads it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HTTP_ATTEMPTS } from '../../geometry/cluster/checked.ts'
import { running } from '../../session/world/restyle.fixture.ts'
import { servedFamily, turn } from '../../frame/slots/passSlot.fixture.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { floorWorld } from './floorWorld.fixture.ts'
import { loadPathTracingCode } from './kit.fixture.ts'

test('a session that wants the path tracer ends its preparation once its code arrived, and traces', async (t) => {
  const served = servedFamily('pathTracing', loadPathTracingCode)
  try {
    const { world, traced } = floorWorld(t, { pathTracing: true })
    let opened = false
    const opening = world.runtime.drawable().then(() => void (opened = true))
    for (let waited = 0; waited < 2000 && served.asked() === 0; waited++) await turn()
    assert.ok(served.asked() > 0, 'the preparation asked the code')
    for (let waited = 0; waited < 50; waited++) await turn()
    assert.equal(opened, false, 'the preparation waits for the code')
    served.open()
    await opening
    await running(world, () => traced())
  } finally {
    served.restore()
  }
})

test('a view that comes to want the path tracer draws on without it, never held, and traces once its code arrived', async (t) => {
  const served = servedFamily('pathTracing', loadPathTracingCode)
  try {
    const { world, traced, lead } = floorWorld(t)
    await running(world, () => true)
    assert.equal(served.asked(), 0, 'nothing asked before it is wanted')
    world.runtime.explorer!.setPathTracing('pathTracing', true)
    const from = world.gpu.computePasses.length
    const drawn = await lead()
    assert.equal(drawn?.frameVerdict, 'drawn', 'the image after the write is drawn, not held')
    await lead(3)
    assert.ok(served.asked() > 0, 'its code asked')
    assert.equal(traced(from), false, 'lit as without it while it is on its way')
    served.open()
    await served.demand.load()
    await running(world, () => traced(from))
  } finally {
    served.restore()
  }
})

test('a code refused keeps the view drawing without it, the refusal told once for its round', async (t) => {
  // Every load of the first round refused (`HTTP_ATTEMPTS`); the clock held within the family's
  // pause: the frames below ask no new round, and nothing waits for one.
  const served = servedFamily('pathTracing', () => new Promise(() => {}), HTTP_ATTEMPTS)
  let before = () => {}
  try {
    served.open()
    const { world, traced, lead } = floorWorld(t)
    await running(world, () => true)
    before = stillClock(1000)
    world.runtime.explorer!.setPathTracing('pathTracing', true)
    const from = world.gpu.computePasses.length
    await lead()
    await served.demand.settled()
    assert.equal(served.refusals(), 1)
    await lead(3)
    assert.equal(served.tries(), HTTP_ATTEMPTS, 'no round asked while its pause runs')
    assert.equal(served.refusals(), 1, 'told once for its round, not at each frame')
    assert.equal(traced(from), false)
    assert.deepEqual(world.said.failed, [], 'the session runs on')
  } finally {
    before()
    served.restore()
  }
})

test('a view that never wants the path tracer runs its frames and never loads its code', async (t) => {
  const served = servedFamily('pathTracing', loadPathTracingCode)
  served.open()
  try {
    const { world, lead } = floorWorld(t)
    await running(world, () => true)
    await lead(3)
    assert.equal(served.asked(), 0, 'its family never asked')
    assert.equal(served.demand.arrived, false)
  } finally {
    served.restore()
  }
})
