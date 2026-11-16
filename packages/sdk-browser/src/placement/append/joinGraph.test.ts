// A blended surface wearing a graph joins a running session while the material graph's compiler is
// absent (`joinWebgpuSource`): the join waits for the round under way before it reads any program —
// the blend programs its copy is drawn by among them —, so they are built with its graph; one that
// joined within a refused round's pause, drawn without it, has the blend programs built again with
// it by the images after the compiler arrived, its rows taking it (`followCompiled`,
// `followReleased`, `followBlendGraphs`); a copy joined has the programs checked against it at the
// next image's entry, a graph its rows took while it joined marking none (`growBlend`). A session
// closed while a join waits for the round has the join answer it closed, never thrown, nothing of
// its surface taken; so do a world DAG's roots whose actors wear a graph (`addWebgpuWorldRoots`),
// which wait for it too, and a second DAG that asks to join meanwhile waits for the first's join.
// No fixture holds the compiler here: the family is the test's own (`servedFamily`).
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { HTTP_ATTEMPTS } from '../../geometry/cluster/checked.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import { servedFamily, turn } from '../../frame/slots/passSlot.fixture.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { tinted } from '../../materials/graph/tinted.fixture.ts'
import { blendWorldLanding } from '../../blend/growth.ts'
import { primitive, session } from './appendSession.fixture.ts'
import { emptySession, movingSession, oneImage, rowSource } from './classMove.fixture.ts'
import { addWebgpuPlacements } from './webgpuAppend.ts'
import { addWebgpuWorldRoots } from './webgpuAppendWorld.ts'
import type { WorldRootsHold } from '../../geometry/hlod/worldRoots.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { SESSION_CLOSED } from '../engineSceneUpdates.ts'

/** The code the test serves for the family: the engine's own. */
const graphCode = () => import('../../materials/graph/graphCode.ts')

/** A glass wearing a graph: drawn in the transparent pass. */
const glass = () => G.standardSurface({ transparent: true, opacity: 0.5, graph: tinted() })

/** A session drawing a plain glass already, its view's front layer full size: a glass joins it in
 *  the step that adopts its roots, where one joining a session opened without a blend waits for the
 *  image whose targets make that layer full size (`waitsForFrontDepth`), which `session`'s `join`
 *  draws none of. */
const glassSession = () =>
  session(1, undefined, G.standardSurface({ transparent: true, opacity: 0.5 }))

/** How many graphs the blend programs of `rt` hold. */
const blendGraphs = (rt: Awaited<ReturnType<typeof session>>['rt']) =>
  rt.vis.blendPipelines?.graphs?.length ?? 0

test('a glass wearing a graph joins once the compiler arrived: its blend programs hold the graph', async () => {
  const served = servedFamily('materialGraph', graphCode)
  const opened = await glassSession()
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

test('a glass whose copy joined after its programs were granted without its graph: the next image’s entry builds them again with it', async () => {
  const served = servedFamily('materialGraph', graphCode)
  served.open()
  const opened = await glassSession()
  try {
    assert.equal((await opened.join(1, undefined, false, glass())).refused, undefined)
    // The programs as a grant made before the compiler arrived leaves them: its graph taken by the
    // glass's rows at an image while the copy still joined (`followBlendGraphs`), no item marked.
    // No image was drawn since the join (`session`'s `join`): its own mark is the only one.
    const programs = opened.rt.vis.blendPipelines as unknown as { graphs: unknown[] }
    programs.graphs = []
    await blendWorldLanding(opened.rt)
    assert.equal(
      blendGraphs(opened.rt),
      1,
      'its coverage checked once the copy joined: built again',
    )
  } finally {
    opened.dispose()
    served.restore()
  }
})

test('a glass joined within a refused round’s pause has its blend programs built again with its graph once the compiler arrived', async () => {
  const served = servedFamily('materialGraph', graphCode, HTTP_ATTEMPTS)
  served.open()
  const before = stillClock(1000)
  try {
    // The first round refused: the join that asked it goes on once it settled, within the pause,
    // and joins the images after it.
    const { rt } = await movingSession([rowSource(glass())])
    assert.equal(served.refusals(), 1, 'its round refused')
    assert.equal(blendGraphs(rt), 0, 'drawn without its graph')
    const after = stillClock(1000 + RETRY_AFTER_CAP_MS)
    try {
      await served.demand.load()
      await blendWorldLanding(rt)
      assert.equal(blendGraphs(rt), 0, 'nothing built again before an image takes its graph')
      // The images after it: the glass's rows take its graph, the programs are checked against it at
      // the image's entry and built again with it, off the frame.
      for (let image = 0; image < 20 && !blendGraphs(rt); image++) {
        await oneImage(rt)
        await blendWorldLanding(rt)
      }
      assert.equal(blendGraphs(rt), 1, 'the blend programs hold its graph')
    } finally {
      after()
    }
  } finally {
    before()
    served.restore()
  }
})

test('a session closed while a join waits for the compiler: the join answers it closed, never thrown, no texture of its surface taken', async () => {
  const served = servedFamily('materialGraph', graphCode)
  const { rt } = await emptySession()
  const map = G.dataTexture(new Uint8Array(4))
  try {
    const source = rowSource(G.standardSurface({ graph: tinted(), map }))
    const joining = addWebgpuPlacements(rt, source, primitive(7, 'held'))
    for (let waited = 0; waited < 50; waited++) await turn()
    assert.equal(served.asked(), 1, 'the join waits for the compiler')
    rt.closer.abort()
    served.open()
    assert.equal(await joining, SESSION_CLOSED, 'answered closed')
    assert.equal(rt.vis.mapLayer.has(map), false, 'no slot of the atlas taken for its map')
  } finally {
    served.restore()
  }
})

test('a world DAG’s roots whose actor wears a graph wait for the compiler before anything of them is read; a session closed meanwhile is answered closed', async () => {
  const served = servedFamily('materialGraph', graphCode)
  const closer = new AbortController()
  const rt = {
    context: {},
    layout: { selectionRoots: [] },
    gpu: { device: {}, cache: {} },
    run: { lost: false },
    signal: closer.signal,
  } as unknown as WebgpuPagesRuntime
  const hold = {
    dag: {},
    surfaces: [G.standardSurface({ graph: tinted() })],
  } as unknown as WorldRootsHold
  try {
    let ended = false
    const joining = addWebgpuWorldRoots(rt, hold).finally(() => void (ended = true))
    for (let waited = 0; waited < 50; waited++) await turn()
    assert.equal(served.asked(), 1, 'its round started by the join')
    assert.equal(ended, false, 'the join waits for it')
    closer.abort()
    served.open()
    assert.equal(await joining, SESSION_CLOSED, 'answered closed, nothing of it read')
  } finally {
    served.restore()
  }
})

test('two world DAGs that join together: the second waits for the first’s join before it reads the place, never both joined', async () => {
  const served = servedFamily('materialGraph', graphCode)
  const closer = new AbortController()
  const rt = {
    context: {},
    layout: { selectionRoots: [] },
    gpu: { device: {}, cache: {} },
    run: { lost: false },
    signal: closer.signal,
  } as unknown as WebgpuPagesRuntime
  // The first's actor wears a graph: it waits for the compiler. The second's wears none and would
  // answer at once (its DAG passes the pages a key names) were it not to wait for the first.
  const first = {
    dag: { pages: [] },
    surfaces: [G.standardSurface({ graph: tinted() })],
  } as unknown as WorldRootsHold
  const second = {
    dag: { pages: { length: Number.MAX_SAFE_INTEGER } },
    surfaces: [],
  } as unknown as WorldRootsHold
  try {
    let ended = false
    const firstJoin = addWebgpuWorldRoots(rt, first)
    const secondJoin = addWebgpuWorldRoots(rt, second).finally(() => void (ended = true))
    for (let waited = 0; waited < 50; waited++) await turn()
    assert.equal(served.asked(), 1, "the first's round started by its join")
    assert.equal(ended, false, 'the second waits for the join in flight')
    closer.abort()
    served.open()
    assert.equal(await firstJoin, SESSION_CLOSED)
    assert.equal(
      await secondJoin,
      SESSION_CLOSED,
      'the second, once the first settled, reads the session closed',
    )
  } finally {
    served.restore()
  }
})
