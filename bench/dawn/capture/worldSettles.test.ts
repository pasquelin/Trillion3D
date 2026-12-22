// The played engine's word on its joins (`worldSettles.ts`, #1710), on a world of the engine itself
// over the mock device, its frames driven by the bench: it settles while they go on, and a
// deterministic play's loading ends at the same image however long the machine takes to compile a
// program or to digest a geometry.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import {
  STEP_MS,
  pageWorld,
  quietPage,
} from '../../../packages/sdk-browser/src/session/world/drawingWorld.fixture.ts'
import { countDigests } from '../../kit/digests.ts'
import { countDeviceAnswers } from '../machine/deviceAnswers.ts'
import { createClock, runFrames, settleLoading, type FrameRig } from './frames.ts'
import { idleGpu } from './idleGpu.fixture.ts'
import { SCENE_QUIET_IMAGES, createSceneQuiet, type Programs } from './programWait.ts'
import { worldSettles } from './worldSettles.ts'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

type Asks = Record<string, (descriptor: unknown) => Promise<unknown>>

/** The digests asked until the end of `t` answered `lateMs` after the platform's own, counted as the
 *  bench's page counts them. */
function slowDigests(t: TestContext, lateMs: number) {
  const { subtle } = crypto
  const { digest } = subtle
  const late: typeof digest = async (algorithm, data) => {
    const answer = await digest.call(subtle, algorithm, data)
    if (lateMs) await new Promise((done) => setTimeout(done, lateMs))
    return answer
  }
  const set = (value: typeof digest) =>
    Object.defineProperty(subtle, 'digest', { value, configurable: true, writable: true })
  set(late)
  countDigests()
  t.after(() => set(digest))
}

/** A deterministic play's rig on a world of the engine holding a box, each program asked aside
 *  answered `compileMs` later and each digest `digestMs` later; the images it drew. */
async function engineRig(t: TestContext, compileMs: number, digestMs = 0) {
  slowDigests(t, digestMs)
  const env = process.env.BENCH_FIXED_STEP_MS
  process.env.BENCH_FIXED_STEP_MS = String(STEP_MS)
  const scope = globalThis as { requestAnimationFrame?: unknown; cancelAnimationFrame?: unknown }
  const waiting: ((time: number) => void)[] = []
  const page = quietPage(t)
  const device = page.device as unknown as Asks
  for (const make of ['createRenderPipeline', 'createComputePipeline']) {
    const compile = device[make]
    device[`${make}Async`] = async (descriptor) => {
      await new Promise((done) => setTimeout(done, compileMs))
      return compile.call(device, descriptor)
    }
  }
  const answers = countDeviceAnswers({ GPUDevice: { prototype: device } } as never)
  const world = pageWorld(page, { fixedTimeStep: STEP_MS })
  t.after(() => {
    world.dispose()
    delete scope.requestAnimationFrame
    delete scope.cancelAnimationFrame
    if (env === undefined) delete process.env.BENCH_FIXED_STEP_MS
    else process.env.BENCH_FIXED_STEP_MS = env
  })
  const add = (x: number, surface = material.meshStandard()) => {
    const mesh = object.mesh(geometry.box(1, 1, 1), surface)
    mesh.position.set(x, 0, 0)
    world.scene.add(mesh)
    return mesh
  }
  add(0)
  const drawn = { images: 0 }
  world.onFrame(() => void drawn.images++)
  const frame = (time: number) => {
    world.render()
    for (const callback of waiting.splice(0)) callback(time)
  }
  await world.awaitPages()
  scope.requestAnimationFrame = (callback: (time: number) => void) => waiting.push(callback)
  scope.cancelAnimationFrame = () => {}
  const settles = await worldSettles(ROOT, world)
  assert.ok(settles, 'the engine says when its joins are through')
  const gpu = { ...idleGpu(), answers }
  const rig = { browser: { frame, canvases: [] }, gpu, world, settles } as unknown as FrameRig
  return { rig, add, drawn, programs: answers.programs as Programs, settles }
}

test('the engine’s word on its joins settles while the bench drives the frames', async (t) => {
  const { rig, add, drawn, settles } = await engineRig(t, 1)
  const clock = createClock()
  clock.frozen = true
  await runFrames(rig, clock, 4)
  add(2)
  let settled = false
  const wait = settles().then(() => (settled = true))
  for (let frame = 0; frame < 200 && !settled; frame++) await runFrames(rig, clock, 1)
  assert.ok(drawn.images > 4, 'the engine drew the frames')
  assert.ok(settled, 'settled beside the frames, nobody awaiting it in their place')
  await wait
})

/** The image of the loading an object is added at: late, so that its join says when it ends. */
const JOINS_AT = 55

/** The images of a loading, an object joining as it ends, on a machine that takes `compileMs`
 *  a program and `digestMs` a digest; the programs it compiled. */
async function loadingImages(t: TestContext, compileMs: number, digestMs = 0) {
  const { rig, add, drawn, programs } = await engineRig(t, compileMs, digestMs)
  const clock = createClock()
  clock.frozen = true
  await runFrames(rig, clock, 4)
  const landed = programs.landed()
  const from = drawn.images
  rig.world.onFrame(() => {
    if (drawn.images === from + JOINS_AT) add(2, material.meshPhysical({ clearcoat: 1 }))
  })
  await settleLoading(rig, clock, 60_000)
  return { images: drawn.images - from, programs: programs.landed() - landed }
}

test('a deterministic play’s loading ends at the same image on a fast machine and a slow one', async (t) => {
  const seen: { images: number; programs: number }[] = []
  for (const [compileMs, digestMs] of [
    [0, 0],
    [5, 0],
    [40, 0],
    [0, 40],
  ])
    await t.test(`${compileMs} ms a program, ${digestMs} ms a digest`, async (each) => {
      seen.push(await loadingImages(each, compileMs, digestMs))
    })
  assert.ok(seen[0].programs > 0, 'the object asked programs of its own')
  assert.deepEqual(
    seen,
    seen.map(() => seen[0]),
  )
})

test('an image of the engine is told incomplete from an object’s join to the last of its programs, in the gaps between them too; a calm scene or one that moves without end never', async (t) => {
  const { rig, add, programs, settles } = await engineRig(t, 5)
  const clock = createClock()
  clock.frozen = true
  await runFrames(rig, clock, 4)
  const moving = add(3)
  await settleLoading(rig, clock, 60_000)
  const scene = createSceneQuiet(programs, settles)
  rig.world.onFrame(() => scene.push())
  /** Why each of `count` images may miss an object, read once it is drawn as a capture reads it. */
  const images = async (count: number, before = (_: number) => {}) => {
    const said: { why: string | null; flying: number }[] = []
    for (let at = 0; at < count; at++) {
      before(at)
      await runFrames(rig, clock, 1)
      said.push({ why: scene.incomplete, flying: programs.flying().length })
    }
    return said
  }
  const whole = (said: { why: string | null }[]) => said.every(({ why }) => why === null)
  assert.ok(whole(await images(6)), 'calm')
  const moved = await images(40, (at) => {
    moving.position.set(3 + at / 10, 0, 0)
    ;(moving.material as { color: { setRGB(r: number, g: number, b: number): void } }).color.setRGB(
      at / 40,
      0,
      0,
    )
    rig.world.camera.position.set(at / 10, 0, 5)
  })
  assert.ok(whole(moved), `moving: ${JSON.stringify(moved.find(({ why }) => why))}`)
  const joined = await images(3 * SCENE_QUIET_IMAGES, (at) => {
    if (at === 0) add(2, material.meshPhysical({ clearcoat: 1 }))
  })
  const last = joined.findLastIndex(({ why }) => why !== null)
  assert.ok(last >= SCENE_QUIET_IMAGES - 1 && last < joined.length - 1, `whole after ${last}`)
  assert.ok(!whole(joined.slice(0, 1)) && joined.slice(0, last).every(({ why }) => why !== null))
  assert.ok(
    joined.slice(0, last).some(({ flying }) => flying === 0),
    'no program in flight alone tells',
  )
})
