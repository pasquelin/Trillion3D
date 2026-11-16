// A blended surface wearing a graph joins a running session while the material graph's compiler is
// absent (`joinWebgpuSource`): the join waits for the round under way before it reads any program —
// the blend programs its copy is drawn by among them —, so they are built with its graph; one that
// joined within a refused round's pause, drawn without it, has the blend programs built again with
// it once the compiler arrived and its rows took it (`followBlendGraphs`). No fixture holds the
// compiler here: the family is the test's own (`servedFamily`).
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { HTTP_ATTEMPTS } from '../../geometry/cluster/checked.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import { servedFamily, turn } from '../../frame/slots/passSlot.fixture.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { tinted } from '../../materials/graph/tinted.fixture.ts'
import { blendWorldLanding, followBlendGraphs } from '../../blend/growth.ts'
import { session } from './appendSession.fixture.ts'

/** The code the test serves for the family: the engine's own. */
const graphCode = () => import('../../materials/graph/graphCode.ts')

/** A glass wearing a graph: drawn in the transparent pass. */
const glass = () => G.standardSurface({ transparent: true, opacity: 0.5, graph: tinted() })

/** How many graphs the blend programs of `rt` hold. */
const blendGraphs = (rt: Awaited<ReturnType<typeof session>>['rt']) =>
  rt.vis.blendPipelines?.graphs.length ?? 0

test('a glass wearing a graph joins once the compiler arrived: its blend programs hold the graph', async () => {
  const served = servedFamily('materialGraph', graphCode)
  const opened = await session(1)
  try {
    let joined = false
    const joining = opened.join(1, undefined, false, glass()).then((made) => {
      joined = true
      return made
    })
    for (let waited = 0; waited < 50; waited++) await turn()
    assert.equal(served.asked(), 1, 'its round started by the join')
    assert.equal(joined, false, 'the join waits for it')
    assert.equal(blendGraphs(opened.rt), 0, 'no blend program built before it')
    served.open()
    const { refused } = await joining
    assert.equal(refused, undefined)
    assert.equal(blendGraphs(opened.rt), 1, 'the blend programs hold its graph')
  } finally {
    opened.dispose()
    served.restore()
  }
})

test('a glass joined within a refused round’s pause has its blend programs built again with its graph once the compiler arrived', async () => {
  const served = servedFamily('materialGraph', graphCode, HTTP_ATTEMPTS)
  served.open()
  const before = stillClock(1000)
  const opened = await session(1)
  const { rt } = opened
  try {
    // The first round refused: the join that asked it goes on once it settled, within the pause.
    const { refused } = await opened.join(1, undefined, false, glass())
    assert.equal(refused, undefined)
    assert.equal(served.refusals(), 1, 'its round refused')
    assert.equal(blendGraphs(rt), 0, 'drawn without its graph')
    const after = stillClock(1000 + RETRY_AFTER_CAP_MS)
    try {
      await served.demand.load()
      // Rows that took another surface's values: nothing to build again.
      followBlendGraphs(rt, new Set([G.basicSurface()]))
      await blendWorldLanding(rt)
      assert.equal(blendGraphs(rt), 0, 'no blended surface moved: nothing built again')
      // The glass's rows took its graph (`followCompiled`): its programs are built again with it.
      followBlendGraphs(rt, new Set(rt.blendState.blendGpu.map((item) => item.surface)))
      await blendWorldLanding(rt)
      assert.equal(blendGraphs(rt), 1, 'the blend programs hold its graph')
    } finally {
      after()
    }
  } finally {
    before()
    opened.dispose()
    served.restore()
  }
})
