// `world.awaitPages` answers once the world has drawn what it will draw (`readiness.ts`): a model
// still loading, the session opened on it, the scene's changes and the page's camera handed to the
// session, then the pages the view reads — never at once on a world whose session is not open yet,
// nor on the view the last frame left. The editor's thumbnails wait on it, and so does a capture.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import type { MeasuredWorld } from '../explorer.ts'
import type { LoadedModel } from './models/loadedModel.ts'
import { loadedModel, meshLinks } from './models/models.fixture.ts'
import { Scene } from './scene.ts'
import { awaitViewPages } from './session.ts'
import { runtimeOf, sessionStandIn, type Open } from './runtime.fixture.ts'
import { spliceAll } from '../../../../math/src/sequence/lists.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { drawableOf, handingOf, type ImageWait } from './readiness.ts'
import { LIVE_MS } from './residentWait.ts'
import type { WorldReopens, WorldRuntimeParts } from './runtimeParts.ts'

const fail = (error: unknown) => assert.fail(String(error))

/** A session whose page waits note what the steps were, and the openings that return it. */
function steppedSession() {
  const { session } = sessionStandIn()
  const steps: string[] = []
  const at: number[] = []
  session.camera.position.set = (...xyz: number[]) => void spliceAll(at, 0, 3, xyz)
  Object.assign(session, {
    awaitPages: async () => void steps.push(`pages at ${at}`),
    growsInPlace: () => true,
    addPlacements: async () => void steps.push('joined'),
  })
  const open = (async (_c: unknown, _o: unknown, source: { metadata: { primitives: [] } }) => (
    steps.push(`open on ${source.metadata.primitives.length}`),
    session
  )) as unknown as Open
  return { open, steps }
}

/** The view a world's wait reads: its runtime's session. */
const viewOf = (runtime: { explorer: unknown }) => () => runtime.explorer as MeasuredWorld | null

test('world.awaitPages waits for a model still loading, the session opened on it, then its pages', async () => {
  const { open, steps } = steppedSession()
  const landing = createDeferred<LoadedModel>()
  let flying: Promise<unknown> | undefined
  const scene = new Scene(Object.assign(() => landing.promise, { added: () => {} }))
  const inFlight = () => flying
  const runtime = runtimeOf(scene, Promise.resolve(), fail, open, undefined, undefined, {
    ...{ loading: inFlight, flying: inFlight },
  })
  const load = (flying = scene.load('model/manifest.json'))
  void load.finally(() => (flying = undefined))
  let answered = false
  const waited = awaitViewPages(runtime, viewOf(runtime)).then(() => (answered = true))
  await new Promise(setImmediate)
  assert.deepEqual([answered, steps], [false, []], 'no answer while the model loads')
  landing.resolve(loadedModel(meshLinks(2)).loaded)
  await waited
  assert.deepEqual(steps, ['open on 2', 'pages at 0,0,0'], 'opened on the model, then its pages')
  runtime.dispose()
})

test('world.awaitPages on a world that holds nothing opens its session and waits for its pages', async () => {
  const { open, steps } = steppedSession()
  const runtime = runtimeOf(new Scene(), Promise.resolve(), fail, open)
  await awaitViewPages(runtime, viewOf(runtime))
  assert.deepEqual(steps, ['open on 0', 'pages at 0,0,0'])
  runtime.dispose()
})

test('world.awaitPages hands the session the camera and the scene as they stand', async () => {
  const { open, steps } = steppedSession()
  const camera = new Camera('perspective')
  const scene = new Scene()
  const runtime = runtimeOf(scene, Promise.resolve(), fail, open, undefined, undefined, {
    camera: () => camera,
  })
  scene.add(object.mesh(geometry.box()))
  await runtime.settled()
  // The page moves its camera and adds a shape, no frame drawn since: the wait reads both, in one
  // pass — a box is one cluster, cut on one level for good, and no mesh waits on a hand-over.
  camera.position.set(4, 5, 6)
  scene.add(object.mesh(geometry.box(2, 1, 1)))
  await awaitViewPages(runtime, viewOf(runtime))
  assert.deepEqual(steps, ['open on 1', 'joined', 'pages at 4,5,6'])
  runtime.dispose()
})

// A mesh made in code joins on its one level, then on its coarser levels once cut (`cuts.ts`,
// `refine`): the wait reads the image the world will draw, the second batch joined and the mesh
// handed over to it, then the pages, once.
test('world.awaitPages waits for a mesh’s coarser levels to join, then reads the pages once', async () => {
  const { open, steps } = steppedSession()
  const scene = new Scene()
  const runtime = runtimeOf(scene, Promise.resolve(), fail, open)
  scene.add(object.mesh(geometry.box()))
  await runtime.settled()
  scene.add(object.mesh(geometry.sphere()))
  await awaitViewPages(runtime, viewOf(runtime))
  assert.deepEqual(steps, ['open on 1', 'joined', 'joined', 'pages at 0,0,0'])
  runtime.dispose()
})

// A wait for the world's image waits on the hand-overs of the meshes moving at its first look
// (`handingOf`): never on one that starts moving after — a page that keeps giving its meshes new
// rows ends its wait —, never past `LIVE_MS` of its own time — it steps no clock —, never once its
// world is gone.
test('a wait for the image waits on the hand-overs it first saw, LIVE_MS at most', (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const [first, later] = [object.mesh(geometry.box()), object.mesh(geometry.sphere())]
  const waiting = new Set<Mesh>([first])
  const state = { disposed: false }
  const contents = {
    handing: () => [...waiting],
    waitsOnHandOver: (mesh: Mesh) => waiting.has(mesh),
  }
  const parts = { state, contents } as unknown as WorldRuntimeParts
  const wait: ImageWait = {}
  assert.equal(handingOf(parts, wait), true, 'a mesh moving at its first look')
  waiting.add(later)
  waiting.delete(first)
  assert.equal(handingOf(parts, wait), false, 'handed over: one moving since is not waited for')
  const long: ImageWait = {}
  assert.equal(handingOf(parts, long), true)
  now = LIVE_MS - 1
  assert.equal(handingOf(parts, long), true, 'waited on a while')
  now = LIVE_MS
  assert.equal(handingOf(parts, long), false, 'never past LIVE_MS of its own time')
  state.disposed = true
  assert.equal(handingOf(parts, {}), false, 'nor once its world is gone')
})

// A wait for the world's image waits for the coarser levels asked once its scene's resolution and
// joins were first through (`onItsWay`): a page that keeps adding meshes faster than they refine —
// here each refinement, as it ends, followed by another — ends its wait once those are over.
test('a wait for the image waits for the refinements asked as it first looked, not those asked since', async () => {
  const refinements = { asked: 1, over: 0 }
  let looks = 0
  const cuts = {
    get asked() {
      return refinements.asked
    },
    through: (asked: number) => {
      if (refinements.over >= asked || ++looks > 10) return undefined
      return Promise.resolve().then(() => void (refinements.over++, refinements.asked++))
    },
  }
  const session = { frameWaits: async () => {} }
  const parts = {
    state: { disposed: false, explorer: session },
    contents: { joining: undefined, cuts },
    inputs: {},
    resolves: { running: null },
  } as unknown as WorldRuntimeParts
  const reopens = { running: null } as unknown as WorldReopens
  assert.equal(await drawableOf(parts, reopens, () => {}), session)
  assert.equal(looks, 1, 'the one asked as it looked waited for, none asked since')
})
