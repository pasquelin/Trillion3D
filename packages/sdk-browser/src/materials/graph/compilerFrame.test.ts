// The frame a pass asks the material graph's compiler in (`enterGraphFrame`, `leaveGraphFrame`): an
// ask inside a session's frame asks it for that session; once the frame ended, an ask outside every
// frame — another session's code, a page's call — marks no session, so a session whose frame ended
// neither waits for, fetches nor draws again for another's graph — a session's preparation and
// images among those frames —; and nothing of the frame holds a session closed after it. No fixture
// holds the compiler here: the family is the test's own (`servedFamily`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { litSession, servedFamily, settleImages, turn } from '../../frame/slots/passSlot.fixture.ts'
import { heard } from '../../frame/slots/passSlotRun.fixture.ts'
import {
  askGraphCompiler,
  compilerAbsent,
  enterGraphFrame,
  leaveGraphFrame,
} from './graphCompiler.ts'

/** The code the test serves for the family: the engine's own. */
const graphCode = () => import('./graphCode.ts')

/** A runtime that keeps the causes it was drawn again for. */
function heardRuntime() {
  const causes: number[] = []
  return { causes, rt: heard(causes) as unknown as WebgpuPagesRuntime }
}

/** `work` run inside a frame of `rt`, left after it whatever it threw. */
function inFrame(rt: WebgpuPagesRuntime, work: () => void) {
  const within = enterGraphFrame(rt)
  try {
    work()
  } finally {
    leaveGraphFrame(within)
  }
}

test('an ask outside every frame marks no session: a session whose frame ended is not drawn again for another’s graph', async () => {
  const served = servedFamily('materialGraph', graphCode)
  const a = heardRuntime(),
    b = heardRuntime()
  try {
    // Each session's frame entered and ended, neither asking it.
    inFrame(b.rt, () => askGraphCompiler(b.rt, {} as GPUDevice, false))
    inFrame(a.rt, () => askGraphCompiler(a.rt, {} as GPUDevice, false))
    // Asked outside every frame, A's last: it marks no session.
    assert.equal(compilerAbsent(), true)
    assert.equal(served.asked(), 1, 'its round started')
    // A pass inside a frame of B asks it for B.
    inFrame(b.rt, () => assert.equal(compilerAbsent(), true))
    served.open()
    await served.demand.settled()
    assert.deepEqual(a.causes, [], 'A, whose frame ended, is not drawn again')
    assert.deepEqual(b.causes, [CAUSE.programLanded], 'B, which asked it in its frame, is')
  } finally {
    served.restore()
  }
})

test('a session prepared and drawn holding no graph: an ask after its images, outside every frame, marks it not', async () => {
  const served = servedFamily('materialGraph', graphCode)
  const session = litSession()
  try {
    // Its preparation's asks and its images, each a frame entered and left.
    await session.backend.prepare()
    await settleImages(session, 2)
    assert.equal(served.asked(), 0, 'a scene with no graph asks nothing')
    const told: number[] = []
    const { gate } = session.rt.run
    const changed = gate.resourcesChanged.bind(gate)
    gate.resourcesChanged = (cause: number) => {
      told.push(cause)
      changed(cause)
    }
    assert.equal(compilerAbsent(), true, 'asked outside every frame')
    served.open()
    await served.demand.settled()
    await turn()
    assert.equal(told.includes(CAUSE.programLanded), false, 'the session is not drawn again for it')
  } finally {
    session.close()
    served.restore()
  }
})

test('a session whose frame asked the compiler is collected once closed', async () => {
  const served = servedFamily('materialGraph', graphCode)
  try {
    let closed: WeakRef<object> | undefined
    ;(() => {
      const { rt } = heardRuntime()
      inFrame(rt, () => assert.equal(compilerAbsent(), true))
      closed = new WeakRef(rt)
    })()
    assert.ok(await collectUntil(() => !closed!.deref()), 'nothing of the frame holds it')
  } finally {
    served.restore()
  }
})
