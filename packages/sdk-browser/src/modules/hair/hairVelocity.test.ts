// The temporal pass's patch of the strands' velocity asked only where a session may draw strands
// (`hairCode.ts`, the row's `ask`; `post/taa/velocityFrame.ts`, `askStrandsVelocity`): a session
// whose cache carries none compiles no pipeline of it and makes no layout of the strands' group; a
// session whose strands are on has them asked by the strands' code, its first images included; a
// session whose hair module is off, none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, litSession, servedFamily, turn } from '../../frame/slots/passSlot.fixture.ts'
import { VELOCITY_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { loadHairCode } from './kit.fixture.ts'
import { groomSession } from './hairSession.fixture.ts'

/** The pipelines of the strands' velocity patch and the layouts of their group `gpu` made. The
 *  device takes a descriptor as it is at the call, its label tagged with the session that made it
 *  (`sessionHandle`, `… @t3d:N`): a layout is the patch's by the start of its label. */
function strandsVelocity(gpu: ReturnType<typeof litSession>['gpu']) {
  return {
    pipelines: gpu.computePipelines.filter(({ compute }) =>
      compute.entryPoint?.startsWith('hairVelocity'),
    ).length,
    layouts: gpu.bindGroupLayouts.filter(({ label }) => label?.startsWith(`${VELOCITY_PASS} hair`))
      .length,
  }
}

/** `run` with the strands' code served as a page serves it (`servedFamily`), restored after. */
async function withHairCode(run: (served: ReturnType<typeof servedFamily>) => Promise<void>) {
  const served = servedFamily('hair', loadHairCode)
  try {
    served.open()
    await run(served)
  } finally {
    served.restore()
  }
}

/** Images drawn a turn apart until the velocity stage runs — the temporal pass rigged off the
 *  frame, its program compiled —, or fifty, then one more: the frame's entry of that image asks
 *  the programs the stage reads (`askStrandsVelocity` under the stage's own condition). */
async function drawWithVelocity(session: ReturnType<typeof litSession>) {
  for (let image = 0; image < 50 && !session.rt.gpu.velocity; image++) {
    await draw(session.backend, 1)
    await turn()
  }
  assert.ok(session.rt.gpu.velocity, 'the velocity stage runs')
  await draw(session.backend, 1)
}

/** The strands' velocity patch `groom`'s session made, prepared and drawn until the velocity stage
 *  runs (`drawWithVelocity`), the session closed after. */
async function groomVelocity(groom: ReturnType<typeof groomSession>) {
  try {
    await groom.session.backend.prepare()
    await drawWithVelocity(groom.session)
    return strandsVelocity(groom.session.gpu)
  } finally {
    groom.session.close()
  }
}

test("a session whose cache carries no strands compiles nothing of their velocity's patch, their code arrived or not", async () => {
  await withHairCode(async (served) => {
    // Their code arrived, as another session of the page fetched it: its ask runs at every entry.
    await served.demand.load()
    const session = litSession({ hairStrands: true })
    try {
      await session.backend.prepare()
      await draw(session.backend, 3)
      assert.ok(session.rt.gpu.velocity, 'the velocity stage runs')
      assert.deepEqual(strandsVelocity(session.gpu), { pipelines: 0, layouts: 0 })
    } finally {
      session.close()
    }
  })
})

test("a session whose strands are on has their velocity's patch asked by their code", async () => {
  await withHairCode(async () =>
    assert.deepEqual(await groomVelocity(groomSession()), { pipelines: 3, layouts: 1 }),
  )
})

test("a session whose hair module is off asks nothing of their velocity's patch, their code arrived and the strands on", async () => {
  await withHairCode(async (served) => {
    // Their code arrived, as another session of the page fetched it: its ask runs at every entry.
    await served.demand.load()
    const groom = groomSession(true, { hairGate: { drawn: false } })
    assert.deepEqual(await groomVelocity(groom), { pipelines: 0, layouts: 0 })
    assert.equal(groom.reads(), 0, "the strands' file never read")
  })
})
