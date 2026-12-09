// What the hair strands' code gives back (`hairCode.ts`, the pass slots' `release` and
// `releaseView`): the module's stop, reached outside any frame (`Engine.releasePassSlot`), gives
// back all the session holds of the strands — its scene's state and every view's share — and answers
// whether it held any; a view parked or let go gives back its own share; the session's close gives
// back the strands as one step of the pass slots' (`releaseSlotsHeld`); a quiet view is drawn
// again for a hair debug view only once the code arrived, by their row's term; and while the image
// may draw none, the code walks nothing of the strands once all was given back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { passSlotEngine, slotDrawsAgain } from '../../frame/slots/run.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PassFrame } from '../../frame/slots/passSlot.ts'
import type { HairViewGpu } from './viewGpu.ts'
import { HAIR_SLOT } from './engine.ts'
import { loadHairCode } from './kit.fixture.ts'
import { groomSession } from './hairSession.fixture.ts'

/** A view's strands whose give-back pushes `name` onto `given`. */
const strandsOf = (given: string[], name: string) =>
  ({ dispose: () => void given.push(name) }) as unknown as HairViewGpu

/** A groomed session with the strands' code served, prepared and drawn twice, its view's share of
 *  the strands one that lists in `given` when it is given back: `run` reads it, then the session
 *  closes and the code is restored. */
async function drawnGroom(
  run: (groom: ReturnType<typeof groomSession>, given: string[]) => Promise<void> | void,
) {
  const served = servedFamily('hair', loadHairCode)
  served.open()
  const groom = groomSession()
  try {
    await groom.session.backend.prepare()
    await draw(groom.session.backend, 2)
    const given: string[] = []
    groom.session.rt.gpu.hair = strandsOf(given, 'drawn view')
    await run(groom, given)
  } finally {
    groom.session.close()
    served.restore()
  }
}

test("the strands' stop gives back what the session holds of them, every view's share with it, and answers whether it held any", async () => {
  await drawnGroom(({ session: { rt } }, given) => {
    assert.ok(rt.hair, "the strands' state made by their code")
    const engine = passSlotEngine(rt)
    assert.equal(engine.releasePassSlot('hair'), true)
    assert.equal(rt.hair, undefined, "the scene's state given back")
    assert.equal(rt.gpu.hair, undefined)
    assert.deepEqual(given, ['drawn view'], "the view's share given back once")
    assert.equal(engine.releasePassSlot('hair'), false, 'nothing left to give back')
  })
})

test('a view parked or let go gives back its share of the strands, and one that holds none does nothing', async () => {
  const { passSlot } = await loadHairCode()
  const given: string[] = []
  const share: { viewKey?: object; hair?: HairViewGpu } = { hair: strandsOf(given, 'parked') }
  passSlot.releaseView!(share)
  assert.equal(share.hair, undefined)
  passSlot.releaseView!(share)
  assert.deepEqual(given, ['parked'])
})

test("a session's close gives back what it holds of the strands", async () => {
  await drawnGroom(async ({ session }, given) => {
    assert.ok(session.rt.hair)
    await session.backend.dispose()
    assert.equal(session.rt.hair, undefined, "the scene's state given back")
    assert.deepEqual(given, ['drawn view'])
  })
})

test('a quiet view is drawn again for a hair debug view only once their code arrived', async () => {
  // A view whose image shows strands, the strands on and a hair debug view chosen.
  const rt = {
    gpu: { hair: { visible: {} } },
    context: { hairStrands: true },
    run: { diagnostic: 'hair-light-bounds' },
  } as unknown as WebgpuPagesRuntime
  assert.equal(slotDrawsAgain(rt, 'hairDebug'), false, 'their code absent: no run held')
  const served = servedFamily('hair', loadHairCode)
  served.open()
  try {
    await served.demand.load()
    assert.equal(slotDrawsAgain(rt, 'hairDebug'), true)
    rt.run.diagnostic = 'beauty'
    assert.equal(slotDrawsAgain(rt, 'hairDebug'), false, 'no debug view chosen')
  } finally {
    served.restore()
  }
})

test('while the image may draw none, their code touches nothing of the strands once all was given back', async () => {
  const { passSlot } = await loadHairCode()
  // Their module off; the session holds nothing of them. Any read of its views or of a view's
  // share is a walk for nothing.
  const untouched = new Proxy({}, { get: (_, key) => assert.fail(`read ${String(key)}`) })
  const rt = {
    context: { hairGate: { drawn: false }, hairStrandsFile: () => undefined, hairStrands: true },
    hair: undefined,
    gpu: untouched,
    views: untouched,
  } as unknown as WebgpuPagesRuntime
  const frame = { device: {}, encoder: {}, cam: {} } as unknown as PassFrame
  for (const point of HAIR_SLOT.points) passSlot.encode!(rt, point, frame)
})
