// The material graph's compiler absent (`graphCompiler.ts`): on its way, or its round refused and the
// pause before the next running. No compile is reached meanwhile — a surface's graph has no program, a
// post-process material is left out —, nothing is kept nor named of the graph: a family's refusal is
// never a graph's, and the round that lands compiles it. A runtime is told of its arrival from its
// first frame on, so a view at rest whose pass asked it inside a frame is drawn again; one whose
// compiler came in through a check alone, no pass asking it, is not. No fixture holds the compiler
// here: the family is the test's own (`servedFamily`).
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
import { isProgram, programOf } from './surfaceProgram.ts'
import { takeGraphRefusals } from './kept.ts'

/** The code the test serves for the family: the engine's own. */
const graphCode = () => import('./graphCode.ts')

/** A surface graph whose base colour is a parameter. */
function tinted() {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.vectorParameter('tint', [1, 0.5, 0.25, 1]) as never)
  return graph
}

/** A post-process material whose graph gives a constant colour. */
function postMaterial() {
  const graph = material.graph('postProcess')
  graph.output('emissive', graph.constant(1, 0, 0))
  return material.postProcess({ graph })
}

// First in its file: no pass has asked the compiler of this process before it, nor does one here.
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

// Second: the test above asked no pass either.
test('a runtime is told once the compiler arrived, from its first frame, though a pass asked it after that frame’s entry', async () => {
  const served = servedFamily('materialGraph', graphCode)
  const causes: number[] = []
  const rt = heard(causes) as unknown as WebgpuPagesRuntime
  const device = {} as GPUDevice
  try {
    askGraphCompiler(rt, device, false)
    assert.equal(served.asked(), 0, 'no pass asked it: no round')
    assert.equal(compilerAbsent(), true, 'a pass asks it inside the frame')
    assert.equal(served.asked(), 1, 'its round started')
    served.open()
    await served.demand.settled()
    assert.deepEqual(causes, [CAUSE.programLanded], 'told: the view at rest is drawn again')
    askGraphCompiler(rt, device, false)
    assert.equal(compilerAbsent(), false)
    assert.deepEqual(causes, [CAUSE.programLanded], 'once')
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
      assert.equal(programOf(surface), undefined, 'the first ask after the pause starts the next round')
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
