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
import { turns } from '../../../../../tests/kit/turns.ts'
import { loadWaterCode } from './kit.fixture.ts'
import { track } from '../../lighting/deferred/compileLedger.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { WATER_SLOT } from './engine.ts'
import { slotsArriving, slotsInView } from '../../frame/slots/run.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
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

// Mutants: `slotsArriving` dropped from `firstImageWaits`, red: shown without the water; the refusal's pause unread there, red:
// withheld for good.
for (const refused of [false, true])
  test(`water that joins before the first image is in it${refused ? ', unless its code is refused' : ''} (#1745)`, async () => {
    const served = refused ? refusedFamily('water') : servedFamily('water', loadWaterCode)
    // The rest of the view loaded, what the scene holds still on its way: the water, then in.
    let arriving = true
    const session = waterSession({ thinWater: false }, true, undefined, {
      arriving: () => arriving,
    })
    const { run } = session.rt
    await servedRun(served, session, async () => {
      await session.backend.prepare()
      await session.draw(3)
      session.switchWater(true)
      arriving = false
      for (let image = 0; image < 3; image++) session.backend.render(cameraAt(0.1, 5))
      if (!refused) assert.equal(run.initialLoad, true, 'withheld while the code is on its way')
      served.open()
      await served.demand.settled()
      // Its programs asked as the code arrived: the image kept, bare, is not put on screen meanwhile.
      const compiling = createDeferred<void>()
      track(session.rt.gpu.device!, compiling.promise, true, 'a water program')
      session.backend.render(cameraAt(0.1, 5))
      if (!refused) assert.equal(run.initialLoad, true, 'withheld while its programs compile')
      compiling.resolve()
      await session.draw(3)
      assert.equal(run.initialLoad, false, 'shown')
      assert.equal(session.waterCommands() > 0, !refused)
    })
  })

// Its code asked early, for water declared and not cut yet, or landed while the rest loads: no entry past the load sees it on its
// way. Mutant: the programs of a pass in view not waited for, red: the image kept, bare, put on screen.
for (const joined of ['before', 'after'])
  test(`water that joins ${joined} its code lands has its programs waited for`, async () => {
    const served = servedFamily('water', loadWaterCode)
    let arriving = true
    const session = waterSession({ thinWater: false }, true, undefined, {
      arriving: () => arriving,
    })
    const { run, gpu } = session.rt
    await servedRun(served, session, async () => {
      await session.backend.prepare()
      await session.draw(3)
      if (joined === 'before') session.switchWater(true)
      else served.demand.get()
      session.backend.render(cameraAt(0.1, 5))
      served.open()
      await served.demand.settled()
      session.switchWater(true)
      const compiling = createDeferred<void>()
      track(gpu.device!, compiling.promise, true, 'a water program')
      arriving = false
      session.backend.render(cameraAt(0.1, 5))
      assert.equal(run.initialLoad, true, 'withheld while its programs compile')
      compiling.resolve()
      await session.draw(3)
      assert.equal(run.initialLoad, false, 'shown')
    })
  })

// Mutant: the water's row read as in view with its code refused, red: withheld for a program of another pass.
test('water whose code is refused holds the first image for no program', async () => {
  const served = refusedFamily('water')
  const session = waterSession({})
  await servedRun(served, session, async () => {
    await session.backend.prepare()
    session.backend.render(cameraAt(0.1, 5))
    served.open()
    await served.demand.settled()
    assert.ok(session.rt.blendState.waterItems.length > 0)
    assert.equal(
      slotsInView(session.rt, () => true),
      false,
    )
  })
})

// A network cut off: the code neither arrives nor is refused. Mutant: the bound dropped, red.
test('water whose code never arrives holds the first image a bounded time', async (t) => {
  const served = servedFamily('water', loadWaterCode)
  let arriving = true
  const session = waterSession({ thinWater: false }, true, undefined, { arriving: () => arriving })
  const { run } = session.rt
  await servedRun(served, session, async () => {
    await session.backend.prepare()
    await session.draw(3)
    session.switchWater(true)
    arriving = false
    session.backend.render(cameraAt(0.1, 5))
    assert.equal(run.initialLoad, true)
    let now = performance.now()
    t.mock.method(performance, 'now', () => now)
    // The bound of the waits, five seconds, an image every tenth of one (`firstImageWaits.ts`).
    for (let image = 0; image <= 50; image++) {
      now += 100
      session.backend.render(cameraAt(0.1, 5))
    }
    assert.equal(run.initialLoad, false, 'shown without the water')
  })
})

// Mutant: `holds` unread by the row's `shows`, red: withheld for water behind the camera.
test('water out of the first view holds no first image', async () => {
  const served = servedFamily('water', loadWaterCode)
  const session = waterSession({ thinWater: false })
  await servedRun(served, session, async () => {
    await session.backend.prepare()
    session.switchWater(true)
    const { blendState, run } = session.rt
    session.backend.render(cameraAt(0.1, 5))
    assert.ok(blendState.waterItems.length > 0)
    const { shows } = WATER_SLOT
    assert.equal(
      shows!(session.rt, () => true),
      true,
    )
    assert.equal(
      shows!(session.rt, () => false),
      false,
    )
    assert.equal(
      slotsArriving(session.rt, () => true),
      true,
    )
    assert.equal(
      slotsArriving(session.rt, () => false),
      false,
    )
    assert.equal(run.initialLoad, true, 'the camera sees it')
    // The view stands beside it: nothing it shows is awaited.
    for (let image = 0; image < 8; image++) {
      session.backend.render(cameraAt(40, 5))
      await turns(4)
    }
    assert.equal(run.initialLoad, false)
  })
})

// A pass that says nothing of the view (`PassSlot.shows`) comes in a later image, as it did: a scene without water opened four
// seconds later for them. Mutant: such a row waited for, red: withheld for a code no one says the view shows.
test('a pass that does not say what the view shows holds no first image', async () => {
  const served = servedFamily('water', loadWaterCode)
  const { shows } = WATER_SLOT
  const session = waterSession({ thinWater: false })
  await servedRun(served, session, async () => {
    await session.backend.prepare()
    Object.assign(WATER_SLOT, { shows: undefined })
    try {
      session.switchWater(true)
      assert.equal(slotsArriving(session.rt), false)
      for (let image = 0; image < 8; image++) {
        session.backend.render(cameraAt(0.1, 5))
        await turns(4)
      }
      assert.equal(session.rt.run.initialLoad, false, 'shown')
    } finally {
      Object.assign(WATER_SLOT, { shows })
    }
  })
})

// Mutants: the declared surfaces unread by `WATER_SLOT.early`, red: the code asked a round trip later, as the water joins; read by
// `wanted`, red: the preparation held on water no view may show.
test('a scene that declares water not cut yet has the code asked as its session prepares, and waits for none', async () => {
  const declared = { revision: 1, surfaces: [{ surface: { water: true }, blended: true }] }
  const session = (settings = {}) =>
    waterSession(settings, false, undefined, { declared } as never).rt
  assert.deepEqual([WATER_SLOT.early!(session()), WATER_SLOT.wanted(session())], [true, false])
  assert.equal(WATER_SLOT.early!(session({ thinWater: false })), false, 'switched off')
  declared.surfaces = []
  assert.equal(WATER_SLOT.early!(session()), false, 'it joined, or left')
})
