// The thin water's code arriving in a session (`frame/slots/run.ts`, `askPassSlots`), its
// family served by the test behind a gate: a session whose scene holds water ends its preparation
// once the code arrived, its first images drawn with it; a world that comes to draw water later —
// its switch written on — draws on without it, no frame held, and a page's read waits for the code
// and reads the water drawn; a code refused keeps the world drawing, the refusal told once per
// round; a scene without water runs its frames and never loads it. What waits is read on the
// compile ledger of the session's own handle of the device, the one its frame gate reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  drawnNeverLoading,
  refusedFamily,
  servedFamily,
  servedRun,
} from '../../frame/slots/passSlot.fixture.ts'
import {
  preparedOnArrival,
  refusedDrawingOn,
  wantedLater,
} from '../../frame/slots/slotArrival.fixture.ts'
import { loadWaterCode } from './kit.fixture.ts'
import { waterSession } from './waterSession.fixture.ts'

/** The round of its code on the compile ledger (`askPassSlots`). */
const CODE = 'water code'

test("a session whose scene holds water ends its preparation once the water's code arrived, and draws it", async () => {
  const served = servedFamily('water', loadWaterCode)
  const session = waterSession()
  await servedRun(served, session, async () => {
    await preparedOnArrival(session, served, CODE)
    await session.draw(3)
    assert.ok(session.waterCommands() > 0, 'the water is drawn')
  })
})

test('a world that comes to draw water draws on without its code, and a read waits for the code and reads the water drawn', async () => {
  const served = servedFamily('water', loadWaterCode)
  // The water switched off: the preparation ends with no code asked.
  const session = waterSession({ thinWater: false })
  await servedRun(served, session, async () => {
    await wantedLater(
      session,
      served,
      CODE,
      () => session.switchWater(true),
      () =>
        assert.equal(
          session.waterCommands(),
          0,
          'drawn without the water while its code is on its way',
        ),
    )
    await session.draw(2)
    assert.ok(session.waterCommands() > 0, 'the water is drawn once its code arrived')
  })
})

test('a code refused keeps the world drawing without the water, the refusal told once per round', async () => {
  const served = refusedFamily('water')
  const session = waterSession({ thinWater: false })
  await servedRun(served, session, () =>
    refusedDrawingOn(
      session,
      served,
      CODE,
      () => session.switchWater(true),
      () => assert.equal(session.waterCommands(), 0),
    ),
  )
})

test("a scene without water runs its frames and never loads the water's code", async () => {
  const served = servedFamily('water', loadWaterCode)
  const session = waterSession({}, false)
  await drawnNeverLoading(served, session, () => assert.equal(session.waterCommands(), 0))
})
