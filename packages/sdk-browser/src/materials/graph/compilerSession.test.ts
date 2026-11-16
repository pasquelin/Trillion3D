// A session whose scene wears a graph and the material graph's compiler (`graphCompiler.ts`): its
// preparation waits for the round it starts, so the first image wears the graph as it did when the
// compiler rode with the renderer; a round refused lets the preparation go, the surface drawn as one
// with no graph — no refusal of the graph kept nor named, no round within the pause —, and the round a
// frame asks after the pause lands and draws the graph. No fixture holds the compiler here: the family
// is the test's own (`servedFamily`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { tinted } from './tinted.fixture.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { HTTP_ATTEMPTS } from '../../geometry/cluster/checked.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import {
  draw,
  litSession,
  servedFamily,
  settleImages,
  turn,
} from '../../frame/slots/passSlot.fixture.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { isProgram, programOf } from './surfaceProgram.ts'

/** The code the test serves for the family: the engine's own. */
const graphCode = () => import('./graphCode.ts')

/** The lit quad's session wearing a surface whose graph gives its base colour by a parameter. */
function graphSession() {
  const session = litSession({}, G.standardSurface({ graph: tinted() }))
  /** The surface its pages wear. */
  const surface = (): PageSurface => session.rt.setup.allPages[0].material
  /** The program the rows of that surface wear, by id; none where they wear none. */
  const rows = () => session.rt.vis.materialTable.surface(surface(), session.rt.vis).row.graph?.id
  return { session, surface, rows }
}

test('a scene that wears a graph: its preparation waits for the compiler, and its first image wears the graph', async () => {
  const served = servedFamily('materialGraph', graphCode)
  const { session, surface, rows } = graphSession()
  try {
    let prepared = false
    const preparing = session.backend.prepare().then(() => void (prepared = true))
    for (let waited = 0; waited < 50; waited++) await turn()
    assert.equal(served.asked(), 1, 'its round started with the preparation')
    assert.equal(prepared, false, 'the preparation waits for it')
    served.open()
    await preparing
    await draw(session.backend, 1)
    const program = programOf(surface())
    assert.ok(isProgram(program), 'compiled, never refused')
    assert.equal(rows(), program.id, 'the rows of the first image wear it')
  } finally {
    session.close()
    served.restore()
  }
})

// The preparation's wait hears the session's close (`preparePages.ts`): left to the download, the
// close waited for it holding the session's memory, then the steps after it ran for a dead session.
test('a session closed while its preparation waits for the compiler: the preparation stops at once, and nothing is made after the wait', async () => {
  const served = servedFamily('materialGraph', graphCode)
  const { session } = graphSession()
  try {
    let stopped: unknown
    const preparing = session.backend.prepare().catch((error: unknown) => void (stopped = error))
    for (let waited = 0; waited < 50; waited++) await turn()
    assert.equal(served.asked(), 1, 'its round started with the preparation')
    session.close()
    for (let waited = 0; waited < 50; waited++) await turn()
    assert.equal((stopped as Error | undefined)?.name, 'AbortError', 'stopped, its round on its way')
    served.open()
    await served.demand.settled()
    await preparing
    for (let waited = 0; waited < 50; waited++) await turn()
    assert.equal(session.rt.lights.buffer, undefined, 'no program asked after the wait')
  } finally {
    served.open()
    served.restore()
  }
})

test('the compiler refused at the preparation:the scene is drawn with no graph, nothing refused, no round within the pause; the round after it draws the graph', async () => {
  // Every load of the first round refused (`HTTP_ATTEMPTS`); the clock held within the family's
  // pause (`RETRY_AFTER_CAP_MS`), then moved past it.
  const served = servedFamily('materialGraph', graphCode, HTTP_ATTEMPTS)
  served.open()
  const before = stillClock(1000)
  const { session, surface, rows } = graphSession()
  try {
    await session.backend.prepare()
    assert.equal(served.refusals(), 1, 'its round refused: the preparation went on')
    await draw(session.backend, 2)
    assert.equal(served.asked(), HTTP_ATTEMPTS, 'no round within the pause')
    assert.equal(programOf(surface()), undefined, 'no program, and no refusal kept of the graph')
    assert.equal(rows(), undefined, 'drawn as a surface with no graph')
    const after = stillClock(1000 + RETRY_AFTER_CAP_MS)
    try {
      // The first frame after the pause asks the next round.
      await draw(session.backend, 1)
      assert.equal(served.asked(), HTTP_ATTEMPTS + 1, 'the next round asked')
      await served.demand.settled()
      assert.equal(served.demand.arrived, true, 'and landed')
      await settleImages(session, 4)
      const program = programOf(surface())
      assert.ok(isProgram(program), 'the round that landed compiles the graph')
      assert.equal(rows(), program.id, 'its rows wear it')
    } finally {
      after()
    }
  } finally {
    before()
    session.close()
    served.restore()
  }
})
