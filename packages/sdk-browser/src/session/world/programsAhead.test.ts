// THE LEDGER OF PROGRAMS ASKED AFTER THE FIRST IMAGE. A program that can be known ahead — from the
// world's options and what its scene holds, never from what is in view nor from whether the camera
// moves — is asked at prepare, or at the latest by the frame that draws the first image: a world
// drawn, then moved, a transparent brought into view and its scale stepped, asks the device for no
// program after its first image, and no frame after it is held empty. A subsystem that forgets its ask
// at prepare, or asks by the view, turns this red, and its labels say which. A world opened on
// nothing, shown, then given its first mesh holds no frame either: the kernels its first roots bind
// were made ahead. The engine's own session over the mock device (`engineWorld`), its pipelines read
// where they are asked (`programsAhead.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { light } from '../../../../sdk-core/src/world/light/light.ts'
import { createWorldEffects } from '../../../../sdk-core/src/world/effect/defaultChain.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { BEHIND, COMPOSE, DESKTOP, ledFrames, ledgerOf } from './programsAhead.fixture.ts'
import { ROOT_BOXES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { stepUntil } from '../../../../../tests/kit/turns.ts'

/** The compositions that drop a test the frame answers false — the source drawn at the display's size,
 *  no colour fringe — (`droppingPipelines`, `../../lighting/deferred/compositions.ts`): started by the
 *  composition that can bind them, the one keeping every test drawing the same image to the bit
 *  meanwhile, no frame waiting. */
const DROPPING = /_COMPOSE_\S* (@t3d:\d+ )?(draw|present|canvas)( at size)?( fringeless)? /

/** The programs a frame may ask: those behind the first image (`BEHIND`) and those that drop a test
 *  (`DROPPING`); every other is asked at prepare. */
const askedByFrames = (name: string) => BEHIND.test(name) || DROPPING.test(name)

test('a world drawn, moved, shown a transparent and stepped in scale asks no program after its first image', async (t) => {
  const camera = new Camera('perspective')
  camera.position.set(2.2, 1.8, 3.2)
  camera.lookAt(0, 0.4, 0)
  const world = engineWorld(
    t,
    undefined,
    { ...BACKEND, asyncPipelines: true, limits: DESKTOP },
    { given: { effects: createWorldEffects() }, camera },
  )
  // A first world: one cube on a floor, a sun that casts shadows and a sky light; a pane of glass
  // behind the eye, out of view until the camera turns.
  const cube = object.mesh(geometry.box(1, 1, 1), material.meshStandard({ color: '#3c8ce0' }))
  cube.position.set(0, 0.5, 0)
  const floor = object.mesh(geometry.box(6, 0.1, 6), material.meshStandard({ color: '#8a8f99' }))
  floor.position.set(0, -0.05, 0)
  const pane = object.mesh(
    geometry.plane(2, 2),
    material.meshStandard({ color: '#ffffff', transparent: true, opacity: 0.4 }),
  )
  pane.position.set(6, 1, 8)
  world.scene.add(cube, floor, pane)
  world.scene.add(light.directional({ intensity: 3, position: [4, 5, -1], castShadow: true }))
  world.scene.add(light.hemisphere({ color: '#bcd4ff', groundColor: '#5a4a3c', intensity: 1 }))
  const { asked, at } = ledgerOf(t, world.gpu.device)
  const { read, frame } = ledFrames(world, at, () => world.draws(cube))
  while (read.first < 0 && at.frame < 120) await frame()
  assert.ok(read.first >= 0, 'the first image is drawn')
  for (let still = 0; still < 8; still++) await frame()
  // A move.
  for (let step = 0; step < 12; step++) await frame(() => void camera.position.x--)
  // The pane comes into view.
  for (let step = 0; step < 8; step++) await frame(() => camera.lookAt(6, 1, 8))
  assert.ok(world.draws(pane), 'the pane is drawn')
  // A step of the render scale, and back.
  const session = world.runtime.explorer!
  for (const scale of [0.5, 1])
    for (let step = 0; step < 8; step++) await frame(() => session.setRenderScale(scale))
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
  // What no frame waits for — the classes of the imprints' capture first — is asked once every program
  // the first image binds landed: none of those is in flight then, nor asked after, and it holds none.
  assert.ok(
    asked.some(({ held }) => held),
    'the ledger reads the session’s compiles: some are asked while the frames wait for others',
  )
  const ahead = asked.findIndex(({ name }) => name.startsWith('imprint classes '))
  assert.ok(ahead > 0, 'the classes of the imprints’ capture are asked at prepare')
  const behind = asked.slice(ahead).filter(({ frame, held }) => frame < 0 && held)
  assert.deepEqual(behind, [], 'asked behind every program the first image binds, holding none')
  // The composition's kernels too, though no parent of this world composes: a parent a page or the
  // editor brings later, or one that first moves, finds them made.
  assert.deepEqual(
    asked.filter(({ name }) => COMPOSE.test(name)).map(({ frame, held }) => [frame, held]),
    [
      [-1, false],
      [-1, false],
    ],
    'the composition’s kernels started at prepare, every scene’s, holding none',
  )
  const after = asked
    .filter(({ frame: asked, name }) => asked > read.first && !BEHIND.test(name))
    .map(({ name }) => name)
  assert.deepEqual(after, [], 'no program asked after the first image')
  assert.deepEqual(read.held, [], 'no frame held empty, before the first image or after it')
  const inFrames = asked
    .filter(({ frame: asked, name }) => asked >= 0 && !askedByFrames(name))
    .map(({ name }) => name)
  assert.deepEqual(
    inFrames,
    [],
    'every other program is asked at prepare, the lit ones of its lights too',
  )
})

test('a world opened on nothing, shown, then given its first mesh holds no frame: the kernels its first roots bind were made ahead, the mesh is drawn', async (t) => {
  const camera = new Camera('perspective')
  camera.position.set(2.2, 1.8, 3.2)
  camera.lookAt(0, 0.4, 0)
  const world = engineWorld(
    t,
    undefined,
    { ...BACKEND, asyncPipelines: true, limits: DESKTOP },
    { camera },
  )
  const { asked, at } = ledgerOf(t, world.gpu.device)
  const { read, frame } = ledFrames(world, at, () => true)
  while (read.first < 0 && at.frame < 120) await frame()
  assert.ok(read.first >= 0, 'the first image, of nothing, is drawn')
  for (let still = 0; still < 4; still++) await frame()
  const cube = object.mesh(geometry.box(1, 1, 1), material.meshStandard({ color: '#3c8ce0' }))
  cube.position.set(0, 0.5, 0)
  await frame(() => world.scene.add(cube))
  await stepUntil(() => world.draws(cube), 60, frame)
  assert.ok(world.draws(cube), 'the mesh is drawn')
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
  assert.deepEqual(
    read.held.filter((held) => held > read.first),
    [],
    'no frame held after the first image',
  )
  assert.deepEqual(
    asked.filter(({ name }) => name.startsWith(ROOT_BOXES_PASS)).map(({ frame }) => frame),
    [-1],
    'the root boxes kernel compiled once, before the first image',
  )
})
