// What a play waits for beside its pages and tiles (#1710): the programs in flight and the joins of
// the engine, each held until the scene is whole, and nothing more for a play whose programs landed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createClock, settleLoading } from './frames.ts'
import { LOADING_TEXTURES_IMAGES } from './loadingTracker.ts'
import { SCENE_QUIET_IMAGES, createSceneQuiet } from './programWait.ts'
import { warmUp } from './warmUp.ts'
import { compilingRig, quietRig } from './quietRig.fixture.ts'

const LIMIT_MS = 60_000

/** The images a loading of `rig` draws. */
async function loadingOf({ rig, began }: ReturnType<typeof quietRig>) {
  await settleLoading(rig, createClock(), LIMIT_MS)
  return began.length
}

/** Programs that landed before the play. */
const landed = () => ({ flying: [] as string[], landed: 3 })

/** The engine's word on its joins, one under way until image `to`. */
const joiningTill = (to: number) => (image: () => number) => async () => {
  while (image() < to) await new Promise((next) => setImmediate(next))
}

test('quiet pages with a program in flight do not end the loading: the object it draws is not in yet', async () => {
  const images = await loadingOf(
    compilingRig((image) =>
      image < 100 ? { flying: ['water'], landed: 0 } : { flying: [], landed: 1 },
    ),
  )
  assert.equal(images, 100 + SCENE_QUIET_IMAGES, 'a few quiet images after it landed')
})

test('an object still joining between two of its programs holds the loading, however long the gap', async () => {
  // The raster lands at image 100, the class is asked at 125: past the quiet images of a program.
  const chain = (image: number) => {
    if (image < 100) return { flying: ['raster'], landed: 0 }
    if (image < 125) return { flying: [], landed: 1 }
    return image < 140 ? { flying: ['class'], landed: 1 } : { flying: [], landed: 2 }
  }
  const silent = await loadingOf(compilingRig(chain))
  assert.equal(silent, 100 + SCENE_QUIET_IMAGES, 'an engine that says nothing of its joins')
  const images = await loadingOf(compilingRig(chain, joiningTill(145)))
  assert.ok(images >= 145 + SCENE_QUIET_IMAGES, `over at image ${images}, the object in at 145`)
  assert.ok(images <= 147 + SCENE_QUIET_IMAGES, `over at image ${images}, long after the join`)
})

test('programs and joins through while the pages settle cost the loading no image', async () => {
  const calm = await loadingOf(quietRig())
  assert.equal(calm, 61)
  const early = (image: number) =>
    image < 30 ? { flying: ['water'], landed: 0 } : { flying: [], landed: 1 }
  assert.equal(await loadingOf(compilingRig(early)), calm)
  assert.equal(await loadingOf(compilingRig(early, joiningTill(30))), calm)
  assert.equal(await loadingOf(compilingRig(landed, joiningTill(0))), calm)
})

test('a word on the joins that fails is asked again, never read as an object in', async () => {
  let asks = 0
  const images = await loadingOf(
    compilingRig(landed, () => async () => {
      if (asks++ < 80) throw new Error('the session was replaced')
    }),
  )
  assert.equal(images, 80 + SCENE_QUIET_IMAGES)
})

test('a program that never lands fails the loading by its name, its reader closed', async () => {
  const { rig, heard } = compilingRig(() => ({ flying: ['resolve water'], landed: 3 }))
  await assert.rejects(
    settleLoading(rig, createClock(), 30),
    /BENCH_PROGRAMS: .*none landed for 0\.03 s: 1 \(resolve water\)/,
  )
  assert.deepEqual(heard, ['open', 'close'])
})

test('an object that never joins fails the loading, said', async () => {
  const { rig } = compilingRig(landed, () => () => new Promise(() => {}))
  await assert.rejects(
    settleLoading(rig, createClock(), 30),
    /BENCH_LOADING: .*objects still joining/,
  )
  const failing = compilingRig(landed, () => async () => {
    throw new Error('the session was replaced')
  })
  await assert.rejects(
    settleLoading(failing.rig, createClock(), 30),
    /BENCH_LOADING: .*objects still joining \(the engine's word failed: Error: the session was replaced\)/,
  )
})

test('the textures of an object that joins late hold the loading as long as the first ones, counted from its join', async (t) => {
  const step = process.env.BENCH_FIXED_STEP_MS
  process.env.BENCH_FIXED_STEP_MS = '8'
  t.after(() => {
    if (step === undefined) delete process.env.BENCH_FIXED_STEP_MS
    else process.env.BENCH_FIXED_STEP_MS = step
  })
  t.mock.method(console, 'error', () => {})
  // A tile at every image, without end: the grace alone ends the loading. The object's program lands
  // as the grace of the first tiles is over.
  const late = LOADING_TEXTURES_IMAGES - 10
  const tiles = Array.from({ length: 3 * LOADING_TEXTURES_IMAGES }, (_, image) => ({
    textureTilesServed: image,
  }))
  const { rig, began } = compilingRig(
    (image) => (image < late ? { flying: ['water'], landed: 0 } : { flying: [], landed: 1 }),
    undefined,
    tiles,
  )
  Object.assign(rig.world, { clock: { paused: false } })
  await settleLoading(rig, createClock(), LIMIT_MS)
  assert.ok(
    began.length >= late + LOADING_TEXTURES_IMAGES &&
      began.length <= late + LOADING_TEXTURES_IMAGES + 2,
    `over at image ${began.length}, the object in at ${late}`,
  )
})

/** A rig whose every image the engine's timer measured. */
function timed(made: ReturnType<typeof quietRig>) {
  const reader = { read: () => ({ gpu: { frame: { n: 1 } } }), flush: async () => {}, close() {} }
  Object.assign(made.rig.world.diagnostic, { time: { open: async () => reader } })
  return made
}

test('a setting written mid-play is waited for: a program in flight, one landed in the frames before, an object joining', async () => {
  const warm = async (made: ReturnType<typeof quietRig>, before?: number) =>
    warmUp(timed(made).rig, createClock(), LIMIT_MS, 4, before)
  assert.equal(await warm(compilingRig(landed), 3), 4, 'nothing asked: no frame more')
  assert.equal(await warm(compilingRig(landed)), 4, 'no setting written: no frame more')
  assert.equal(await warm(compilingRig(landed), 2), SCENE_QUIET_IMAGES, 'one landed just before')
  const flying = (image: number) =>
    image < 9 ? { flying: ['class'], landed: 3 } : { flying: [], landed: 4 }
  assert.equal(await warm(compilingRig(flying), 3), 9 + SCENE_QUIET_IMAGES)
  const joined = await warm(compilingRig(landed, joiningTill(9)), 3)
  assert.ok(joined >= 8 + SCENE_QUIET_IMAGES, `${joined} frames for an object in at 9`)
})

/** Lets what was asked be answered. */
const heard = () => new Promise((next) => setImmediate(next))

test('an image may miss an object while a program flies, lands or an object joins, and for the quiet images after; a calm scene’s never does', async () => {
  const at = { flying: [] as string[], landed: 7 }
  let join: Promise<void> = Promise.resolve()
  const programs = { flying: () => at.flying, landed: () => at.landed }
  const scene = createSceneQuiet(programs, () => join, 3)
  const image = async () => {
    await heard()
    scene.push()
    await heard()
    return scene.incomplete
  }
  assert.deepEqual([await image(), await image()], [null, null])
  at.flying = ['class']
  assert.equal(await image(), 'programs compiling 1 (class)')
  Object.assign(at, { flying: [], landed: 8 })
  assert.equal(await image(), 'a program landed', 'the gap before the next program is asked')
  assert.deepEqual(
    [await image(), await image(), await image()],
    ['a program landed 1 images before', 'a program landed 2 images before', null],
  )
  let through!: () => void
  join = new Promise((done) => (through = done))
  assert.equal(
    await image(),
    'objects still joining',
    'asked as the image ended, out at its capture',
  )
  assert.equal(await image(), 'objects still joining')
  through()
  assert.equal(await image(), 'objects still joining 1 images before')
})

test('a reference is told by its own state as it ends, never by the live image before it', () => {
  const at = { flying: [] as string[], landed: 7 }
  const scene = createSceneQuiet({ flying: () => at.flying, landed: () => at.landed })
  at.landed = 8
  scene.push()
  assert.equal(scene.incomplete, 'a program landed')
  assert.equal(scene.aside()(), null, 'nothing under way while it drew')
  const asked = scene.aside()
  Object.assign(at, { landed: 9 })
  assert.equal(asked(), null, 'a program of its own, landed before its samples')
  at.flying = ['class']
  const across = scene.aside()
  assert.equal(across(), 'programs compiling 1 (class)')
  Object.assign(at, { flying: [], landed: 10 })
  assert.equal(across(), 'a program landed', 'some of its samples missed the object')
})
