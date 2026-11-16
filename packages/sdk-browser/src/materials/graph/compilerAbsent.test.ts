// The material graph's compiler absent (`graphCompiler.ts`): on its way, or its round refused and the
// pause before the next running. No compile is reached meanwhile — a surface's graph has no program, a
// post-process material is left out —, nothing is kept nor named of the graph: a family's refusal is
// never a graph's, and the round that lands compiles it. A runtime is told of its arrival from its
// first frame on, so a view at rest whose pass asked it inside a frame is drawn again; one whose
// compiler came in through a check alone, no pass asking it, is not, nor is a session that asked it
// for none of its graphs, another asking it beside. No fixture holds the compiler here: the family is
// the test's own (`servedFamily`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { HTTP_ATTEMPTS } from '../../geometry/cluster/checked.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { heard } from '../../frame/slots/passSlotRun.fixture.ts'
import { stillClock, trackFamilies } from '../../frame/slots/censusHold.fixture.ts'
import { settledNow } from '../table/materialTable.fixture.ts'
import { material as pageMaterial } from '../../api/materialFamily.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { usablePostProgram } from '../../post/materials/postProgram.ts'
import { askGraphCompiler, compilerAbsent, graphsArriving } from './graphCompiler.ts'
import { inFrame } from './graphFrame.fixture.ts'
import { isProgram, programOf } from './surfaceProgram.ts'
import { compileKept, takeGraphRefusals } from './kept.ts'
import { heldCompiles } from '../../lighting/deferred/compileLedger.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { tinted } from './tinted.fixture.ts'

/** The code the test serves for the family: the engine's own. */
const graphCode = () => import('./graphCode.ts')

/** A post-process material whose graph gives a constant colour. */
function postMaterial() {
  const graph = material.graph('postProcess')
  graph.output('emissive', graph.constant(1, 0, 0))
  return material.postProcess({ graph })
}

test('a compiler that came in through a check, no pass asking it, tells no runtime it arrived', async () => {
  const served = servedFamily('materialGraph', graphCode)
  served.open()
  const causes: number[] = []
  const rt = heard(causes) as unknown as WebgpuPagesRuntime
  try {
    askGraphCompiler(rt, {} as GPUDevice, false)
    assert.equal(served.asked(), 0, 'no pass asked it: no round')
    // The page's check fetches the compiler; no pass asks it.
    await pageMaterial.check(tinted())
    assert.equal(served.demand.arrived, true)
    assert.deepEqual(causes, [], 'no view drawn again for it')
  } finally {
    served.restore()
  }
})

test('a runtime is told once the compiler arrived, from its first frame, though a pass asked it after that frame’s entry', async () => {
  const served = servedFamily('materialGraph', graphCode)
  const causes: number[] = []
  const rt = heard(causes) as unknown as WebgpuPagesRuntime
  const device = {} as GPUDevice
  try {
    inFrame(rt, () => {
      askGraphCompiler(rt, device, false)
      assert.equal(served.asked(), 0, 'no pass asked it: no round')
      assert.equal(compilerAbsent(), true, 'a pass asks it inside the frame')
    })
    assert.equal(served.asked(), 1, 'its round started')
    served.open()
    await served.demand.settled()
    assert.deepEqual(causes, [CAUSE.programLanded], 'told: the view at rest is drawn again')
    inFrame(rt, () => {
      askGraphCompiler(rt, device, false)
      assert.equal(compilerAbsent(), false)
    })
    assert.deepEqual(causes, [CAUSE.programLanded], 'once')
  } finally {
    served.restore()
  }
})

test('two sessions, one wearing a graph: the other neither waits for the compiler, nor asks it, nor draws again once it arrived', async () => {
  const served = servedFamily('materialGraph', graphCode)
  const [causesA, causesB] = [[] as number[], [] as number[]]
  const [rtA, rtB] = [heard(causesA), heard(causesB)] as unknown as WebgpuPagesRuntime[]
  const [deviceA, deviceB] = [fakeDevice().device, fakeDevice().device] as unknown as GPUDevice[]
  try {
    // B's preparation, its scene holding no graph: no round, nothing waited for.
    inFrame(rtB, () => askGraphCompiler(rtB, deviceB, true))
    // A's preparation, whose scene wears one: its round asked for A and waited for there.
    assert.ok(graphsArriving([tinted()], rtA), 'A waits for it')
    inFrame(rtA, () => askGraphCompiler(rtA, deviceA, true))
    assert.equal(served.asked(), 1, 'one round, A’s')
    // B's frames after: none asks it, follows it nor waits for it.
    inFrame(rtB, () => askGraphCompiler(rtB, deviceB, true))
    assert.ok(heldCompiles(deviceA).includes('material graph compiler'), 'A’s frames wait for it')
    assert.equal(heldCompiles(deviceB).includes('material graph compiler'), false, 'B’s do not')
    served.open()
    await served.demand.settled()
    assert.deepEqual(causesA, [CAUSE.programLanded], 'A drawn again')
    assert.deepEqual(causesB, [], 'B not')
  } finally {
    served.restore()
  }
})

test('the compiler refused: within its pause no compile is reached, no round asked, nothing kept nor named; the round after it compiles the graph', async () => {
  // Every load of the first round refused (`HTTP_ATTEMPTS`); the clock held within the family's
  // pause (`RETRY_AFTER_CAP_MS`), then moved past it.
  const served = servedFamily('materialGraph', graphCode, HTTP_ATTEMPTS)
  served.open()
  const before = stillClock(1000)
  const surface = { graph: tinted() }
  const post = postMaterial()
  try {
    assert.equal(programOf(surface), undefined, 'no program while the compiler is on its way')
    await served.demand.settled()
    assert.equal(served.refusals(), 1, 'its round refused, told once')
    assert.equal(compilerAbsent(), true, 'absent within the pause')
    assert.equal(programOf(surface), undefined, 'no program, and no refusal kept of the graph')
    assert.equal(usablePostProgram(post), undefined, 'the post-process material left out')
    assert.equal(graphsArriving([surface.graph]), undefined, 'nothing to wait for within the pause')
    assert.equal(served.asked(), HTTP_ATTEMPTS, 'no round asked within the pause')
    assert.deepEqual(takeGraphRefusals(), [], 'no graph named refused')
    // Every ask within the pause again, the frame's entry's among them: none starts a round.
    const rounds = trackFamilies({ materialGraph: served.demand })
    try {
      programOf(surface)
      usablePostProgram(post)
      graphsArriving([surface.graph])
      askGraphCompiler(heard([]) as unknown as WebgpuPagesRuntime, {} as GPUDevice, false)
      assert.deepEqual(rounds.names(), [], 'no round asked within the pause')
    } finally {
      rounds.restore()
    }
    assert.equal(await settledNow(served.demand.settled()), true, 'no round under way')
    const after = stillClock(1000 + RETRY_AFTER_CAP_MS)
    try {
      assert.equal(
        programOf(surface),
        undefined,
        'the first ask after the pause starts the next round',
      )
      assert.equal(served.asked(), HTTP_ATTEMPTS + 1)
      await served.demand.settled()
      assert.equal(served.demand.arrived, true)
      assert.ok(isProgram(programOf(surface)), 'the round that landed compiles the graph')
      assert.ok(usablePostProgram(post), 'and the post-process material’s')
      assert.deepEqual(takeGraphRefusals(), [], 'none refused')
    } finally {
      after()
    }
  } finally {
    before()
    served.restore()
  }
})

test('a compile asked while the compiler is absent answers none: never made, nothing kept nor named; the first ask after it arrived compiles, kept from then on', async () => {
  const served = servedFamily('materialGraph', graphCode)
  try {
    const graph = tinted()
    let made = 0
    const make = () => ++made
    assert.equal(compileKept(graph, 'test', make), undefined, 'none while it is on its way')
    assert.equal(made, 0, 'no compile reached')
    assert.deepEqual(takeGraphRefusals(), [], 'nothing named')
    served.open()
    await served.demand.settled()
    assert.equal(compileKept(graph, 'test', make), 1, 'compiled once it arrived: nothing was kept')
    assert.equal(compileKept(graph, 'test', make), 1, 'kept')
    assert.equal(made, 1)
  } finally {
    served.restore()
  }
})
