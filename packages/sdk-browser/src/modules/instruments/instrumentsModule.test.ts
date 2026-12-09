// The instruments are a module, on by default, a switch over the diagnostic mode and the debug
// settings: a world that says nothing draws the debug views over its image as it always did. Off,
// none is drawn whatever they say: the views' row wants no image, so their code is never asked, a
// code that arrived draws nothing at its head, and the stop gives back what the views hold of the
// session (the row's release), destroyed at once outside a frame; the read sides that work for the
// views alone — the sorted pass's copy of the cursor's pixel among them — work no more. The start
// draws them again. A session opened while the module is off draws none and fetches nothing.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { INSTRUMENTS_MODULE } from '../../../../sdk-core/src/modules/instruments/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { drawnUntil, litSession, servedFamily, turn } from '../../frame/slots/passSlot.fixture.ts'
import { oitDebugAsked } from '../../blend/oit/oitDebug.ts'
import { standInWorld } from '../../session/world/standInSession.fixture.ts'
import { DEBUG_VIEWS_SLOT } from './engine.ts'
import { createInstrumentsGate } from './world/engine.ts'
import { slotWorld } from '../../session/world/slotWorld.fixture.ts'
import { madeAlive } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { declared } from '../../../../sdk-core/src/modules/descriptor.fixture.ts'

/** The view the tests ask: its false colour paints the image the lit quad draws. */
const VIEW = 'paged-shadow-map-shadow-casters'
/** The shadow casters' false colour (`casterColor.ts`): its pass and its uniform. */
const COLOURS = 'Trillion3D shadow caster colours'

/** The debug views' code, loaded as its family loads it (`session/host/families.ts`). */
const loadCode = () => import('./debugViewsCode.ts')

type Session = ReturnType<typeof litSession>

/** The views' false colour passes `session` drew. */
const views = (session: Session) => session.passes(`render ${COLOURS}`)

/** The false colour's uniforms `session`'s device made and has not destroyed. */
const coloursHeld = ({ gpu }: Session) => madeAlive(gpu, COLOURS, gpu.buffers).length

/** Images drawn a turn apart until `done`, or twelve. Whether it came. */
const drawUntil = (session: Session, done: () => boolean) => drawnUntil(session, done, 12, turn)

/** The lit quad asking the shadow casters' view, opened under a world's gate on its instruments
 *  (`slotWorld`), the family served at once; `open` opens the session prepared and asking the
 *  view. */
function instrumentsWorld(t: TestContext) {
  const served = servedFamily('debugViews', loadCode)
  served.open()
  const world = slotWorld(t, 'instruments', served, (gate) => litSession({ instrumentsGate: gate }))
  const open = async () => {
    const session = world.open()
    await session.backend.prepare()
    session.backend.setDiagnostic(VIEW)
    return session
  }
  return { ...world, open }
}

test('the instruments module is on by default, with no part; no settings family is its own', () => {
  assert.deepEqual(declared(INSTRUMENTS_MODULE), ['instruments', true, [], []])
  assert.equal(Object.values(MODULE_SETTING_FAMILIES).includes('instruments'), false)
})

test('off, the views’ row wants no image and the sorted pass copies no pixel, whatever the mode and the settings say', () => {
  const gate = createInstrumentsGate()
  const rt = {
    context: { instrumentsGate: gate, oitDebug: 2 },
    run: { diagnostic: VIEW },
  } as unknown as WebgpuPagesRuntime
  assert.equal(DEBUG_VIEWS_SLOT.wanted(rt), true)
  assert.equal(oitDebugAsked(rt), true)
  gate.drawn = false
  assert.equal(DEBUG_VIEWS_SLOT.wanted(rt), false, 'the row wants none')
  assert.equal(oitDebugAsked(rt), false, 'the cursor’s pixel copied for no view')
})

test('on: the view drawn; off: all given back, none drawn nor asked though the code arrived; on again: drawn', async (t) => {
  const world = instrumentsWorld(t)
  const session = await world.open()
  assert.ok(await drawUntil(session, () => views(session) > 0), 'the view drawn')
  assert.ok(coloursHeld(session) > 0, 'its false colour held')
  world.modules.page.set('instruments', false)
  assert.deepEqual(world.released, [true], 'the stop gave back what the views held')
  assert.equal(coloursHeld(session), 0, 'destroyed at once outside a frame')
  const drawn = views(session)
  const asked = world.served.asked()
  await drawUntil(session, () => false)
  assert.equal(views(session), drawn, 'off: none drawn, the code arrived returning at its head')
  assert.equal(coloursHeld(session), 0, 'off: nothing made again')
  assert.equal(world.served.asked(), asked, 'off: no code asked')
  world.modules.page.set('instruments', true)
  assert.ok(await drawUntil(session, () => views(session) > drawn), 'back on: drawn again')
})

test('a session opened after the stop honours it from its first image: no code fetched, no view drawn', async (t) => {
  const world = instrumentsWorld(t)
  world.modules.page.set('instruments', false)
  const session = await world.open()
  assert.deepEqual(world.released, [false], 'told as it opened, holding nothing')
  await drawUntil(session, () => false)
  assert.deepEqual([world.served.tries(), views(session)], [0, 0])
  assert.equal(world.served.demand.arrived, false, 'its family never loaded')
})

test("a world's word on the instruments gives back the views' row alone", (t) => {
  const { world, told } = standInWorld(t)
  t.after(() => world.dispose())
  const said = told.said.length
  world.modules.set('instruments', false)
  assert.deepEqual(told.said.slice(said), ['debugViews'], 'the stop released the row, nothing else')
  const started = told.started
  world.modules.set('instruments', true)
  assert.equal(told.started, started + 1, 'the start drew the views again')
})
