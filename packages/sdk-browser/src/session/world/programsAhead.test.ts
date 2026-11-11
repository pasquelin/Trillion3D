// THE LEDGER OF PROGRAMS ASKED AFTER THE FIRST IMAGE. A program that can be known ahead — from the
// world's options and what its scene holds, never from what is in view nor from whether the camera
// moves — is asked at prepare, or at the latest by the frame that draws the first image: a world
// drawn, then moved, a transparent brought into view and its scale stepped, asks the device for no
// program after its first image, and no frame after it is held empty. A subsystem that forgets its ask
// at prepare, or asks by the view, turns this red, and its labels say which. The engine's own session
// over the mock device (`engineWorld`), its pipelines compiled off the thread, read where they are
// asked: the device's `create*PipelineAsync`, which every pipeline the engine builds goes through
// (`../../lighting/deferred/fullscreen.ts`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { light } from '../../../../sdk-core/src/world/light/light.ts'
import { createWorldEffects } from '../../../../sdk-core/src/world/effect/defaultChain.ts'
import type { FrameMetrics, FrameVerdict } from '../../../../sdk-core/src/contracts/metrics.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'

/**
 * The one family still asked behind the first image, by name: the surface cache's — its kernels, the
 * capture of its cards and the reflections' radiance cache that reads the bounce's —, made by its state
 * at the first image that asks the cache and keyed by what that state holds (its atlas formats, its
 * lights' count). Each is started, never waited for: its pass is skipped until it lands. Asking them
 * ahead is a lot of its own.
 */
const BEHIND = /^Trillion3D (surface cache|card capture|reflection radiance cache) /

/** The compositions that drop a test the frame answers false — the source drawn at the display's size,
 *  no colour fringe — (`droppingPipelines`, `../../lighting/deferred/compositions.ts`): started by the
 *  composition that can bind them, the one keeping every test drawing the same image to the bit
 *  meanwhile, no frame waiting. */
const DROPPING = /_COMPOSE_\S* (@t3d:\d+ )?(draw|present|canvas)( at size)?( fringeless)? /

/** The programs a frame may ask: those behind the first image (`BEHIND`) and those that drop a test
 *  (`DROPPING`); every other is asked at prepare. */
const askedByFrames = (name: string) => BEHIND.test(name) || DROPPING.test(name)

/** A display frame's span. */
const FRAME_MS = 16
/** The verdicts of a frame whose image the display shows. */
const SHOWN: ReadonlySet<FrameVerdict> = new Set(['drawn', 'swapped', 'noiseFinal'])
/** Room for every storage texture the engine's passes bind on a desktop GPU. */
const DESKTOP = { maxStorageTexturesPerShaderStage: 8 }

const pause = (ms: number) => new Promise((settle) => setTimeout(settle, ms))

/** How late each compile answers, as a slow compiler's would: what prepare holds is still in flight
 *  when the rest is asked, so the order is seen. */
const ANSWER_MS = 4

/** The session's own handle on `device` (`../../gpu/core/sessionHandle.ts`), the device its compile
 *  ledger is kept on (`pipelinesCompiling`): heard as the handle is mapped to the device it shares
 *  (`sharedGpuDevice`), once the session claims it. */
function handleOf(t: TestContext, device: GPUDevice) {
  const heard: { handle?: GPUDevice } = {}
  const set = WeakMap.prototype.set
  const spy = t.mock.method(
    WeakMap.prototype,
    'set',
    function (this: WeakMap<object, unknown>, key: object, value: unknown) {
      if (value === device && key !== device) {
        heard.handle = key as GPUDevice
        spy.mock.restore()
      }
      return set.call(this, key, value)
    },
  )
  return heard
}

/** Every pipeline `device` compiles off the thread, by the frame it was asked in (`frame`, -1 before
 *  the first), its name — its label, else its module's, and its entry point — and whether a compile
 *  the frames wait for was in flight on the session's handle as it was asked (`held`); each answers
 *  `ANSWER_MS` late. */
function ledgerOf(t: TestContext, device: GPUDevice) {
  const asked: { frame: number; name: string; held: boolean }[] = []
  const at = { frame: -1 }
  const session = handleOf(t, device)
  const creates = device as unknown as Record<string, (descriptor: never) => unknown>
  for (const kind of ['createComputePipelineAsync', 'createRenderPipelineAsync']) {
    const create = creates[kind].bind(device)
    creates[kind] = (descriptor: never) => {
      const { label, compute, fragment, vertex } = descriptor as GPUComputePipelineDescriptor &
        GPURenderPipelineDescriptor
      const stage = compute ?? fragment ?? vertex
      // The resolve classes the cards' capture shades with (`ShadeClasses.cards`), named apart: asked
      // ahead, they are not of the cache's own family (`BEHIND`).
      const capture = compute?.constants?.CARD_VIEWS ? 'card classes ' : ''
      asked.push({
        frame: at.frame,
        name: `${capture}${label || stage?.module.label || '?'} ${stage?.entryPoint ?? ''}`,
        held: pipelinesCompiling(session.handle),
      })
      return Promise.resolve(create(descriptor)).then((made) => pause(ANSWER_MS).then(() => made))
    }
  }
  return { asked, at }
}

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
  let first = -1
  const held: number[] = []
  /** One frame as the page leads it: `change` made before it, its image read. */
  const frame = async (change: () => void = () => {}) => {
    change()
    assert.ok(await world.runtime.drawable(), `a session runs: ${world.said.failed}`)
    at.frame++
    const metrics = world.runtime.render() as FrameMetrics | null
    if (first < 0 && metrics && SHOWN.has(metrics.frameVerdict ?? 'drawn') && world.draws(cube))
      first = at.frame
    else if (metrics?.frameVerdict === 'heldOnAnswer') held.push(at.frame)
    await Promise.all([pause(FRAME_MS), world.runtime.settled()])
  }
  while (first < 0 && at.frame < 120) await frame()
  assert.ok(first >= 0, 'the first image is drawn')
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
  // What no frame waits for — the classes of the cards' capture first — is asked once every program
  // the first image binds landed: none of those is in flight then, nor asked after, and it holds none.
  assert.ok(
    asked.some(({ held }) => held),
    'the ledger reads the session’s compiles: some are asked while the frames wait for others',
  )
  const ahead = asked.findIndex(({ name }) => name.startsWith('card classes '))
  assert.ok(ahead > 0, 'the classes of the cards’ capture are asked at prepare')
  const behind = asked.slice(ahead).filter(({ frame, held }) => frame < 0 && held)
  assert.deepEqual(behind, [], 'asked behind every program the first image binds, holding none')
  const after = asked
    .filter(({ frame: asked, name }) => asked > first && !BEHIND.test(name))
    .map(({ name }) => name)
  assert.deepEqual(after, [], 'no program asked after the first image')
  assert.deepEqual(held, [], 'no frame held empty, before the first image or after it')
  const inFrames = asked
    .filter(({ frame: asked, name }) => asked >= 0 && !askedByFrames(name))
    .map(({ name }) => name)
  assert.deepEqual(
    inFrames,
    [],
    'every other program is asked at prepare, the lit ones of its lights too',
  )
})
