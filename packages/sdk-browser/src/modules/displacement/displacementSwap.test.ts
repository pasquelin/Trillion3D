// The tessellation's programs never hold a frame after the session's first image
// (`visibility/tessellation/ready.ts`): a view whose scene comes to hold a displaced surface, the code
// already here, draws it flat — the image's word off, no frame waiting on the ledger — while the
// programs the image binds of the tessellation compile, swapped in as one set; the set's landing
// draws the view again once, and the image after it tessellates. The sun's shadow maps take the
// displaced surface tessellated by a chain asked ahead by its own set (`askTessellationShadows`),
// its landing told once too (`../../visibility/tessellation/ready.test.ts`). The velocity stage's
// displaced program is in neither set: the first image that tessellates asks it, swapped in by its
// own set, the image's vectors drawn with the flat program until it lands, told once
// (`../../post/taa/velocityFrame.ts`, `askVelocity`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { pipelinesCompiling, swapsSettled } from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { tessellationWanted } from '../../visibility/tessellation/wanted.ts'
import { displacedSession } from './displacedSession.fixture.ts'
import { loadDisplacementCode } from './kit.fixture.ts'
import { tessellationPrograms } from './engine.ts'
import { velocityProgram } from '../../post/taa/velocity.ts'
import { velocityWpo } from '../../post/taa/velocityWpo.ts'

test("a surface displaced after the first image is drawn flat, no frame held, until its programs landed, then tessellated, each set's landing told once", async (t) => {
  const served = servedFamily('displacement', loadDisplacementCode)
  served.open()
  // The code here before: nothing waits for it, its arrival tells nothing.
  await served.demand.load()
  const { session, displace, held } = displacedSession(false)
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    const { rt } = session
    const device = rt.gpu.device!
    const landed = t.mock.method(rt.run.gate, 'resourcesChanged')
    const landings = () =>
      landed.mock.calls.filter(({ arguments: [cause] }) => cause === CAUSE.programLanded).length
    displace()
    session.backend.render(cameraAt(0.3, 5))
    assert.equal(pipelinesCompiling(device), false, 'no frame held on its programs')
    assert.equal(tessellationWanted(rt), false, 'the image draws its displaced surface flat')
    assert.ok(held(), 'the raster holds its instance, made while its programs compile')
    await swapsSettled(device)
    // Was 1 while the shadow maps' chain sat in the word's set: its own set lands apart.
    assert.equal(landings(), 2, "the word's set and the shadow maps' chain landed, each told once")
    const velocity = velocityProgram(device, velocityWpo(rt.vis.rasters.offsets)).displaced
    assert.equal(
      velocity.ready || velocity.pending,
      false,
      "the velocity stage's displaced program is not asked while the image draws flat",
    )
    session.backend.render(cameraAt(0.32, 5))
    assert.equal(tessellationWanted(rt), true, 'the image after the landing tessellates')
    assert.equal(velocity.ready, false, 'the image that tessellates draws no frame held on it')
    const kernels = tessellationPrograms(device, !!rt.setup.clipping, rt.vis.rasters)!
    assert.ok(
      kernels.every((kernel) => kernel.ready),
      'the word waited for every kernel of the instance',
    )
    await session.backend.flush()
    assert.ok(velocity.ready, "the velocity stage's displaced program, swapped in, landed")
    assert.equal(landings(), 3, "its landing told once, its own set's, and nothing more told")
  } finally {
    session.close()
    served.restore()
  }
})
