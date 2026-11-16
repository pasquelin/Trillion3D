// The debug views' code arriving in a session (`frame/slots/run.ts`, `askPassSlots`), its family
// served by the test behind a gate, over the lit quad under the sun, the shadow casters view the one
// asked (`virtual-shadow-map-shadow-casters`): its legend is written over the image at every image
// that shows it, through the debug views' lines. A session that never asks a view never loads the
// code; one opened asking it ends its preparation once the code arrived; a view that comes to ask it
// draws on without it, no frame held, and a page's read waits for it and reads it drawn; a code
// refused keeps the view drawing, told once for its round; and the code's release gives back what
// the views hold of the session — the lines and, on its device, the shadow casters' false colour's
// uniform and pipeline, retired with the image that may name them —, made again by the next image
// that draws the view. What waits is read on the compile ledger of the session's own
// handle of the device, the one its frame gate reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  draw,
  litSession,
  preparationWaiting,
  readWaitsForCode,
  refusedRound,
  servedFamily,
} from '../../frame/slots/passSlot.fixture.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { HTTP_ATTEMPTS } from '../../geometry/cluster/checked.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { settingsWritten } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { destroyAllRetired, destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'

/** The round of their code on the compile ledger (`askPassSlots`). */
const CODE = 'debugViews code'
/** The view the tests ask: its false colour paints the image the lit quad draws. */
const VIEW = 'virtual-shadow-map-shadow-casters'
/** The buffers the debug views' text is drawn with (the lines pass). */
const LINES = 'debug lines'
/** The shadow casters' false colour (`casterColor.ts`): its pass and its uniform, the debug views'
 *  own label. */
const COLOURS = 'Trillion3D shadow caster colours'

/** The debug views' code, loaded as its family loads it (`session/host/families.ts`). */
const loadCode = () => import('./debugViewsCode.ts')

/** A lit session, the passes of the shadow casters' false colour it drew counted. */
function viewSession() {
  const session = litSession()
  return { ...session, views: () => session.passes(`render ${COLOURS}`) }
}

/** Draws `count` images, flushed, until `done`: the views' pipelines compile off the frame.
 *  Whether it came. */
async function drawnUntil(session: ReturnType<typeof viewSession>, done: () => boolean, count = 8) {
  for (let image = 0; image < count && !done(); image++) await draw(session.backend, 1)
  return done()
}

/** Draws images until the view is drawn (`drawnUntil`). */
const drawnUntilViews = (session: ReturnType<typeof viewSession>) =>
  drawnUntil(session, () => session.views() > 0)

test('a session that asks no debug view runs its frames and never loads their code', async () => {
  const served = servedFamily('debugViews', loadCode)
  served.open()
  const session = viewSession()
  try {
    await session.backend.prepare()
    await draw(session.backend, 3)
    assert.equal(served.tries(), 0, 'its family never loaded')
    assert.equal(served.demand.arrived, false)
    assert.equal(session.views(), 0)
    assert.ok(session.drawnImages() > 0, 'the view is drawn')
  } finally {
    session.close()
    served.restore()
  }
})

test('a session opened asking a debug view ends its preparation once their code arrived, and draws it', async () => {
  const served = servedFamily('debugViews', loadCode)
  const session = viewSession()
  session.backend.setDiagnostic(VIEW)
  try {
    const { preparing } = await preparationWaiting(session, CODE)
    served.open()
    await preparing
    assert.ok(await drawnUntilViews(session), 'the view drawn')
  } finally {
    session.close()
    served.restore()
  }
})

test('a view that comes to ask one draws on without the code, never held, and a read waits for it and reads it drawn', async () => {
  const served = servedFamily('debugViews', loadCode)
  const session = viewSession()
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    assert.equal(served.tries(), 0, 'none asked: nothing fetched')
    session.backend.setDiagnostic(VIEW)
    await readWaitsForCode(session, served, CODE, () =>
      assert.equal(session.views(), 0, 'drawn without it while its code is on its way'),
    )
    assert.ok(served.asked() > 0, 'its code asked')
    assert.ok(await drawnUntilViews(session), 'the view drawn once its code arrived')
  } finally {
    session.close()
    served.restore()
  }
})

test('a code refused keeps the view drawing without it, the refusal told once for its round, no round asked in its pause', async () => {
  const served = servedFamily('debugViews', () => new Promise(() => {}), HTTP_ATTEMPTS)
  served.open()
  const session = viewSession()
  const before = stillClock(1000)
  try {
    const drawn = await refusedRound(session, served, () => session.backend.setDiagnostic(VIEW))
    await draw(session.backend, 3)
    assert.equal(served.demand.arrived, false)
    assert.equal(served.tries(), HTTP_ATTEMPTS, 'no round asked while its pause runs')
    assert.equal(served.refusals(), 1, 'told once for its round, not at each frame')
    assert.equal(session.waitedFor().includes(CODE), false, 'no frame waits')
    assert.equal(session.views(), 0)
    assert.ok(session.drawnImages() > drawn, 'the view draws on after the refusal')
  } finally {
    before()
    session.close()
    served.restore()
  }
})

test('the release gives back what the views hold of the session, retired, holds nothing after, and the next image makes it again', async () => {
  const served = servedFamily('debugViews', loadCode)
  served.open()
  const session = viewSession()
  const { passSlot } = await loadCode()
  const { buffers, destroyed } = session.gpu
  /** The false colour's uniforms the device made, in order. */
  const colours = () => buffers.filter((buffer) => buffer.label === COLOURS)
  try {
    await session.backend.prepare()
    session.backend.setDiagnostic(VIEW)
    const drawn = () => session.views() > 0 && colours().length > 0
    assert.ok(await drawnUntil(session, drawn), 'the view drawn, its false colour with it')
    const lines = buffers.filter((buffer) => buffer.label?.includes(LINES))
    const [colour] = colours()
    assert.equal(passSlot.release!(session.rt), true, 'it held the view')
    destroyRetired(session.rt.gpu.device!)
    assert.ok(lines.length > 0 && lines.every((buffer) => destroyed.includes(buffer)), 'lines')
    assert.ok(destroyed.includes(colour!), "the false colour's uniform given back")
    assert.equal(passSlot.release!(session.rt), false, 'nothing held after')
    const madeAgain = () => colours().length > 1
    assert.ok(await drawnUntil(session, madeAgain), 'made again by the next image')
  } finally {
    session.close()
    served.restore()
  }
})

test("the release retires the surface cache views' parts whole with the image that may name them", async () => {
  const served = servedFamily('debugViews', loadCode)
  served.open()
  const session = viewSession()
  const { passSlot } = await loadCode()
  const { buffers, destroyed } = session.gpu
  /** The material view's own buffers (its readback's free buffers, which no image names, aside). */
  const parts = () =>
    buffers.filter((buffer) => /material properties (query|result)$/.test(buffer.label ?? ''))
  const given = (made: readonly object[]) => made.filter((one) => destroyed.includes(one)).length
  try {
    await session.backend.prepare()
    session.backend.setDiagnostic('material-properties')
    assert.ok(await drawnUntil(session, () => parts().length === 2), "the view's part made")
    const made = parts()
    const device = session.rt.gpu.device!
    openEncoder(device, () => device.createCommandEncoder())
    assert.equal(passSlot.release!(session.rt), true, 'it held the view')
    assert.equal(given(made), 0, 'none destroyed while an image may name them')
    destroyAllRetired(device)
    assert.equal(given(made), 2, 'all destroyed once none may')
  } finally {
    session.close()
    served.restore()
  }
})

test('a part whose view turns off while another stays shown is retired whole with the image that may name it', async () => {
  const served = servedFamily('debugViews', loadCode)
  served.open()
  // The probes' counters stay shown by their setting while the material's view goes.
  const session = litSession({ screenProbeGatherDebug: true })
  const { buffers, destroyed } = session.gpu
  const parts = () =>
    buffers.filter((buffer) => /material properties (query|result)$/.test(buffer.label ?? ''))
  const given = (made: readonly object[]) => made.filter((one) => destroyed.includes(one)).length
  try {
    await session.backend.prepare()
    session.backend.setDiagnostic('material-properties')
    for (let image = 0; image < 8 && parts().length < 2; image++) await draw(session.backend, 1)
    const made = parts()
    assert.equal(made.length, 2, "the material's part made")
    const device = session.rt.gpu.device!
    // An image held open for its slot, which may still name the part.
    openEncoder(device, () => device.createCommandEncoder())
    session.backend.setDiagnostic('beauty')
    await draw(session.backend, 1)
    assert.equal(given(made), 0, 'none destroyed while an image may name them')
    destroyAllRetired(device)
    assert.equal(given(made), 2, 'all destroyed once none may')
  } finally {
    session.close()
    served.restore()
  }
})

test('a session opened asking a view by a setting the encode reads ends its preparation once their code arrived', async () => {
  const served = servedFamily('debugViews', loadCode)
  // The distance fields' own copy of the setting is made by the first image's encode.
  const session = litSession({ globalDistanceFieldDebugShowStats: true })
  try {
    const { preparing } = await preparationWaiting(session, CODE)
    served.open()
    await preparing
  } finally {
    session.close()
    served.restore()
  }
})

test('a view asked by a setting written at rest is asked by the very next image', async () => {
  const served = servedFamily('debugViews', loadCode)
  const session = litSession()
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    assert.equal(served.asked(), 0, 'none asked: nothing fetched')
    // The shadow maps' own copy of the setting still holds none until an image's encode.
    Object.assign(session.rt.context, { shadowShowClipmapStats: 0 })
    settingsWritten(session.rt.context)
    session.backend.render(cameraAt(0.3, 5))
    assert.ok(served.asked() > 0, 'its code asked at the entry of the image after the write')
  } finally {
    session.close()
    served.restore()
  }
})
