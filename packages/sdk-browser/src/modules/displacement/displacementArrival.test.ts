// The displacement's code arrives behind its row of the pass slots (`DISPLACEMENT_SLOT`): a session
// whose scene displaces nothing never asks it; a preparation whose scene holds a displaced surface
// waits for it, and its images tessellate; a view that comes to hold one after the preparation draws
// it flat while the code is on its way — the image of `tessellation` off, no frame waiting, no
// instance held —, a page's read waiting for the code, and the images after its programs landed
// tessellate. The code
// lends the renderer the tessellation once loaded, for the process: the tests that need it absent
// come first.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  draw,
  preparationWaiting,
  readWaitsForCode,
  servedFamily,
} from '../../frame/slots/passSlot.fixture.ts'
import { tessellationWanted } from '../../visibility/tessellation/wanted.ts'
import { swapsSettled } from '../../lighting/deferred/compileLedger.ts'
import { displacedSession } from './displacedSession.fixture.ts'

/** The code as its family loads it. */
const code = () => import('./displacementCode.ts')

/** The label the code's round is tracked under on the compile ledger. */
const CODE = 'displacement code'

test("a session whose scene displaces nothing asks none of the displacement's code", async () => {
  const served = servedFamily('displacement', code)
  const { session, held, live } = displacedSession(false)
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    assert.equal(served.asked(), 0, 'its family never fetched')
    assert.equal(held(), undefined, 'no instance')
    assert.equal(live(), 0, 'no buffer of it')
  } finally {
    session.close()
    served.restore()
  }
})

test('a view that comes to hold a displaced surface draws it flat while the code is on its way, then tessellates', async () => {
  const served = servedFamily('displacement', code)
  const { session, displace, held, live } = displacedSession(false)
  try {
    await session.backend.prepare()
    displace()
    await readWaitsForCode(session, served, CODE, () => {
      assert.equal(tessellationWanted(session.rt), false, 'the image tessellates nothing')
      assert.equal(held(), undefined, 'the raster holds no instance')
      assert.equal(live(), 0, 'nothing of it allocated')
    })
    assert.ok(served.asked() > 0, 'its family fetched by the image that wants it')
    // The code arrived after the first image: its programs are swapped in, the image flat until
    // they landed (`displacementSwap.test.ts`).
    for (let image = 0; image < 20 && !tessellationWanted(session.rt); image++) {
      await draw(session.backend, 1)
      await swapsSettled(session.rt.gpu.device)
    }
    assert.equal(tessellationWanted(session.rt), true, 'the code arrived: the image tessellates')
    assert.ok(held(), 'the raster holds the instance')
    assert.ok(live() > 0, 'its buffers made')
  } finally {
    session.close()
    served.restore()
  }
})

test('a session whose scene holds a displaced surface waits at its preparation for the code, and its first image tessellates', async () => {
  const served = servedFamily('displacement', code)
  const { session, held } = displacedSession(true)
  try {
    const { preparing } = await preparationWaiting(session, CODE)
    served.open()
    await preparing
    await draw(session.backend, 1)
    assert.equal(
      held()?.asked.candidate,
      1024,
      'the instance made at the capacity the settings name',
    )
  } finally {
    session.close()
    served.restore()
  }
})
