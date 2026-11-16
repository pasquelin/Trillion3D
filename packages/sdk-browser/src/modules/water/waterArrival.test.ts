// The single-layer water's code arriving in a session (`frame/slots/run.ts`, `askPassSlots`), its
// family served by the test behind a gate: a session whose scene holds water ends its preparation
// once the code arrived, its first images drawn with it; a world that comes to draw water later —
// its switch written on — draws on without it, no frame held, and a page's read waits for the code
// and reads the water drawn; a code refused keeps the world drawing, the refusal told once per
// round; a scene without water runs its frames and never loads it. What waits is read on the
// compile ledger of the session's own handle of the device, the one its frame gate reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  preparationWaiting,
  readWaitsForCode,
  refusedRound,
  servedFamily,
} from '../../frame/slots/passSlot.fixture.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { HTTP_ATTEMPTS } from '../../geometry/cluster/checked.ts'
import { loadWaterCode } from './kit.fixture.ts'
import { waterSession } from './waterSession.fixture.ts'

/** The round of its code on the compile ledger (`askPassSlots`). */
const CODE = 'water code'

test("a session whose scene holds water ends its preparation once the water's code arrived, and draws it", async () => {
  const served = servedFamily('water', loadWaterCode)
  const session = waterSession()
  try {
    const { preparing } = await preparationWaiting(session, CODE)
    served.open()
    await preparing
    await session.draw(3)
    assert.ok(session.waterCommands() > 0, 'the water is drawn')
  } finally {
    await session.close()
    served.restore()
  }
})

test('a world that comes to draw water draws on without its code, and a read waits for the code and reads the water drawn', async () => {
  const served = servedFamily('water', loadWaterCode)
  // The water switched off: the preparation ends with no code asked.
  const session = waterSession({ singleLayerWater: false })
  try {
    await session.backend.prepare()
    await session.draw(2)
    assert.equal(served.tries(), 0, 'switched off: nothing fetched')
    session.switchWater(true)
    await readWaitsForCode(session, served, CODE, () =>
      assert.equal(
        session.waterCommands(),
        0,
        'drawn without the water while its code is on its way',
      ),
    )
    await session.draw(2)
    assert.ok(session.waterCommands() > 0, 'the water is drawn once its code arrived')
  } finally {
    await session.close()
    served.restore()
  }
})

test('a code refused keeps the world drawing without the water, the refusal told once per round', async () => {
  // Every load of the first round refused (`HTTP_ATTEMPTS`); the clock held within the family's
  // pause (`RETRY_AFTER_CAP_MS`): the frames below ask no new round, and nothing waits for one.
  const served = servedFamily('water', () => new Promise(() => {}), HTTP_ATTEMPTS)
  served.open()
  const session = waterSession({ singleLayerWater: false })
  const before = stillClock(1000)
  try {
    const drawn = await refusedRound(session, served, () => session.switchWater(true))
    await session.draw(3)
    assert.equal(served.demand.arrived, false)
    assert.equal(served.tries(), HTTP_ATTEMPTS, 'no round asked while its pause runs')
    assert.equal(served.refusals(), 1, 'told once for its round, not at each frame')
    assert.equal(session.waitedFor().includes(CODE), false, 'no frame waits')
    assert.equal(session.waterCommands(), 0)
    assert.ok(session.drawnImages() > drawn, 'the world draws on after the refusal')
  } finally {
    before()
    await session.close()
    served.restore()
  }
})

test("a scene without water runs its frames and never loads the water's code", async () => {
  const served = servedFamily('water', loadWaterCode)
  served.open()
  const session = waterSession({}, false)
  try {
    await session.backend.prepare()
    await session.draw(3)
    assert.equal(served.tries(), 0, 'its family never loaded')
    assert.equal(served.demand.arrived, false)
    assert.equal(session.waterCommands(), 0)
  } finally {
    await session.close()
    served.restore()
  }
})
