// A world whose scene holds no mesh and no model draws all the same: its session opens on the
// empty scene once a frame is asked of it (`world.render`, `world.invalidate`), once its scene is
// read (a light alone), or once its image is waited for, and draws its background and sky. A frame
// the world asks itself — a camera that moves — opens nothing, and frames never ask a failed
// opening again; what the scene gains later joins the session opened on nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { light } from '../../../../sdk-core/src/world/light/light.ts'
import { Scene } from './scene.ts'
import { runtimeOf, sessionStandIn, type Open } from './runtime.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** What each opening was handed: the sources it draws and the primitives of its manifest. */
type Opened = { draws: number; primitives: number }

/** A session stand-in counting its images, and the openings that returned it. */
function openings(fail?: Error) {
  const { session } = sessionStandIn()
  const seen = { opened: [] as Opened[], drawn: 0, handed: [] as string[] }
  Object.assign(session, {
    render: () => (seen.drawn++, {}),
    growsInPlace: () => true,
    addPlacements: async () => void seen.handed.push('source'),
  })
  const open = (async (
    _canvas: unknown,
    _options: unknown,
    source: { scene: { draws: unknown[] }; metadata: { primitives: unknown[] } },
  ) => {
    seen.opened.push({
      draws: source.scene.draws.length,
      primitives: source.metadata.primitives.length,
    })
    if (fail) throw fail
    return session
  }) as unknown as Open
  return { open, seen }
}

const NOTHING: Opened = { draws: 0, primitives: 0 }

test('a world that holds nothing opens its session on the frame the page asks, and draws it', async () => {
  const { open, seen } = openings()
  const runtime = runtimeOf(new Scene(), Promise.resolve(), (e) => assert.fail(String(e)), open)
  await runtime.settled()
  assert.deepEqual(seen.opened, [], 'nothing opens before a frame is asked')
  assert.equal(runtime.render(), null, 'the frame waits for the session it opens')
  await runtime.settled()
  await turns(1)
  assert.deepEqual(seen.opened, [NOTHING], 'one session, on a scene of nothing')
  assert.equal(seen.drawn, 1, 'the frame asked is drawn once the session is open')
  runtime.dispose()
})

test('a scene of lights alone, once read, opens its session', async () => {
  const { open, seen } = openings()
  const scene = new Scene()
  const runtime = runtimeOf(scene, Promise.resolve(), (e) => assert.fail(String(e)), open)
  scene.add(light.directional({ intensity: 2, position: [1, 4, 2] }))
  await runtime.settled()
  assert.deepEqual(seen.opened, [NOTHING])
  runtime.dispose()
})

test('a frame the world asks itself opens nothing; frames never ask a failed opening again', async () => {
  const { open, seen } = openings(new Error('refused'))
  const failures: unknown[] = []
  const runtime = runtimeOf(new Scene(), Promise.resolve(), (e) => failures.push(e), open)
  runtime.invalidate() // a camera that moved, a light changed: no frame of the page
  await runtime.settled()
  assert.equal(
    seen.opened.length,
    0,
    'a model loaded next must not find a session opened without it',
  )
  runtime.ask() // `world.invalidate`
  await runtime.settled()
  assert.equal(seen.opened.length, 1, 'the page asked a frame: the first opening')
  for (let frame = 0; frame < 3; frame++) runtime.render()
  runtime.ask()
  await runtime.settled()
  assert.equal(seen.opened.length, 1, 'a page that leads asks a frame each display frame')
  assert.equal(await runtime.drawable(), null, 'a wait asks it once more, and ends on its failure')
  assert.deepEqual([seen.opened.length, failures.length], [2, 2], 'each failure said')
  runtime.dispose()
})

test('a world opened on nothing takes the meshes added after in place, in one session', async () => {
  const { open, seen } = openings()
  const scene = new Scene()
  const runtime = runtimeOf(scene, Promise.resolve(), (e) => assert.fail(String(e)), open)
  runtime.ask()
  await runtime.settled()
  scene.add(object.mesh(geometry.box()))
  await runtime.drawable()
  assert.deepEqual(seen.opened, [NOTHING], 'no second session')
  assert.deepEqual(seen.handed, ['source'], 'the box’s batch joined the session in place')
  runtime.dispose()
})
