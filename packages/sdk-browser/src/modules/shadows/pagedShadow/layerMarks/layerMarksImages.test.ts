// Which images draw the marks of the blended layers and the water, and which hold the pages they asked (`holdsLayerPages`): one in eight, and at
// once where the pages held would not be those the layers ask.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEG2RAD } from '../../../../../../math/src/constants.ts'
import { noDofBias } from '../../../../lighting/shadows/pagedShadow/dofBias.ts'
import { BLEND_ITEM_WORDS, ITEM_DEFORM_WORD, ITEM_PLACEMENT_WORD } from '../../../../blend/items.ts'
import { holdsLayerPages, layerMarksOwed } from './layerMarksPass.ts'
import { ready } from './layerMarksSession.fixture.ts'

/** The world matrix of a camera turned by `degrees` about the vertical, `metres` along its first axis from the origin. */
const place = (degrees: number, metres: number) => {
  const [c, s] = [Math.cos(degrees * DEG2RAD), Math.sin(degrees * DEG2RAD)]
  return Float64Array.of(c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, metres, 0, 0, 1)
}

/** The projection of a camera that magnifies by `scale`. */
const lens = (scale: number) =>
  Float64Array.of(scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0)

/** What moves by itself, no revision announcing it: a skinned placement whose record moves where `moving`, the second of two records and the
 *  sixth placement; `poses` how many times a bank's tracks moved what they draw. */
const skinned = (rt: Awaited<ReturnType<typeof ready>>['rt'], moving: boolean, poses = 0) =>
  void Object.assign(rt.vis, {
    deformationCompute: {},
    deformation: {
      tracks: { count: 1, poses },
      frame: { moving: [0, +moving] },
      entryOf: (rank: number) => [0, -1, -1, -1, -1, 1][rank] ?? -1,
    },
  })

/** The second layer deformed, its record that of placement `rank`, of the two only the second moving. */
function layerDeforms(rt: Parameters<typeof skinned>[0], rank: number) {
  const itemInts = new Int32Array(BLEND_ITEM_WORDS * 2)
  itemInts[BLEND_ITEM_WORDS + ITEM_DEFORM_WORD] = 1
  itemInts[BLEND_ITEM_WORDS + ITEM_PLACEMENT_WORD] = rank
  Object.assign(rt.blendState, { deformed: true, itemWords: BLEND_ITEM_WORDS, itemInts })
  skinned(rt, true)
}

/** A session whose images are drawn one after the other: each says whether it drew the marks. */
async function images() {
  const made = await ready()
  const { rt, res, marking, image, draw } = made
  const cache = { mapsDropped: false, pressureBias: 0 },
    maps = { dof: noDofBias() }
  const revisions = { scene: 1, view: 1, resources: 1 }
  const gate = { temporalRevision: 0, revisions }
  const cam = { world: place(0, 0), projection: lens(1.5), perspective: 1 }
  const run = Object.assign(rt.run, { viewFrames: 0, gate: Object.assign(rt.run.gate ?? {}, gate) })
  Object.assign(res, { prevFrameKept: true })
  assert.equal(marking.holdsPages(), true, 'its program is started ahead, with the marks’')
  const next = (more: object = {}) => {
    run.viewFrames++
    Object.assign(image, { throttled: false }, more)
    image.holdsLayers = holdsLayerPages(
      rt,
      { marking, res, state: { cache, maps } } as never,
      image,
      cam,
    )
    return draw() > 0
  }
  // The first image has nothing to hold.
  assert.equal(next(), true)
  return { ...made, cache, maps, run, cam, next, revisions }
}

test('the marks are drawn one image in eight once two are drawn, and at once after an image that asked none', async () => {
  const { next, run } = await images()
  // `images` drew the first, which leaves nothing to compare with: the next draws too.
  const drawn = Array.from({ length: 16 }, () => next())
  assert.deepEqual(
    drawn.flatMap((marks, k) => (marks ? [k + 1] : [])),
    [1, 9],
  )
  run.viewFrames++
  assert.equal(next(), true)
})

test('the marks are drawn as soon as the camera has gone from where they were, at each image of a fast turn and no sooner in a slow one', async () => {
  const drawn = async (degrees: number, metres: number) => {
    const { next, cam } = await images()
    next()
    return Array.from({ length: 8 }, (_, k) => {
      cam.world = place(degrees * (k + 1), metres * (k + 1))
      return next() ? 1 : 0
    }).join('')
  }
  assert.equal(await drawn(7, 0), '11111111', 'a fast turn')
  assert.equal(await drawn(0, 0.3), '11111111', 'a fast move')
  assert.equal(await drawn(0.75, 0), '00100100', 'two degrees gone')
  assert.equal(await drawn(0.1, 0.0125), '00000001', 'a slow pan')
})

test('an image that draws the marks and one that holds their pages are one work to the frame’s signature', async () => {
  const { next, run } = await images()
  const signed = () => {
    Object.assign(run, { gpuDrawCalls: 0, postDrawCalls: 0 })
    const marks = next()
    return { marks, draws: run.gpuDrawCalls - run.postDrawCalls }
  }
  assert.deepEqual(
    [signed(), signed()],
    [
      { marks: true, draws: 0 },
      { marks: false, draws: 0 },
    ],
  )
})

test('the marks are drawn at once where the pages held would not be those the layers ask', async () => {
  const causes: Record<string, (s: Awaited<ReturnType<typeof images>>) => object | void> = {
    'a light new or moved': ({ cache }) => void (cache.mapsDropped = true),
    'another resolution bias': ({ cache }) => void (cache.pressureBias = 0.5),
    'another focus': ({ maps }) => void (maps.dof.focusDistance = 3),
    'a layer its skeleton moves': ({ rt }) => layerDeforms(rt, 5),
    'a capture': ({ rt }) => void (rt.capture.capturing = true),
    'a layer less': ({ rt }) => void rt.blendState.runCount--,
    'another view': ({ rt }) => void Object.assign(rt.gpu, { viewKey: rt.gpu.viewKey && {} }),
    'another size': ({ image }) => void (image.view!.viewSize[0] /= 2),
    'another lens': ({ cam }) => void (cam.projection = lens(1.6)),
    'a layer that moved': ({ rt }) => void rt.blendState.posesMovedAt++,
    'a cut of the view': ({ rt }) => void Object.assign(rt.run.gate, { temporalRevision: 1 }),
    'no table kept of the last image': ({ res }) =>
      void Object.assign(res, { prevFrameKept: false }),
    'throttled maps': () => ({ throttled: true }),
  }
  for (const [name, move] of Object.entries(causes)) {
    const made = await images()
    assert.deepEqual([made.next(), made.next()], [true, false])
    const image = move(made) ?? {}
    const { rt } = made
    if (name === 'another view') {
      const views = rt.blendState.viewGroups as WeakMap<object, unknown>
      views.set(rt.gpu.viewKey!, { identity: { slot: 0 }, sharedGroups: [], filteredGroups: [] })
    }
    // Throttled maps have a stage of their own, compiled once asked: what is held then is asked alone.
    if (name === 'throttled maps') {
      made.next(image)
      assert.equal(made.image.holdsLayers, true, 'its program compiles')
      await new Promise((done) => setTimeout(done))
      made.next(image)
      assert.equal(made.image.holdsLayers, false, name)
    } else assert.equal(made.next(image), true, name)
  }
})

test('a deformed layer at rest is held whatever else is deformed', async () => {
  const { next, rt } = await images()
  next()
  layerDeforms(rt, 0)
  assert.deepEqual([next(), next()], [false, false])
})

test('a view that held pages over marks something moved since goes on until they are drawn, one image in eight whatever moves', async () => {
  const { next, revisions, rt, marking } = await images()
  const seen = (moves: string, move: (on: boolean) => void) => {
    const marks = [...moves].map((on) => {
      move(on === '1')
      const drawn = next()
      return drawn ? 'D' : layerMarksOwed(rt, marking) ? 'o' : '.'
    })
    return marks.join('')
  }
  assert.equal(next(), true)
  assert.equal(
    seen('0000000', () => {}),
    '.......',
    'at rest, nothing is owed',
  )
  const scene = (on: boolean) => void (revisions.scene += +on)
  // A door moves before a pane and stops: the view does not rest before the marks.
  assert.equal(seen('011100000000', scene), 'DoooooooD...')
  // One that moves every other image costs no more.
  assert.equal(seen('10101010', scene), 'ooooD.oo')
  // A skinned object, no revision announcing it.
  assert.equal(
    seen('000001100000', (on) => skinned(rt, on)),
    'ooooDooooooo',
  )
  // The tracks of an animation bank: paused, they move nothing, and the view rests.
  let poses = 0
  skinned(rt, false)
  next()
  const paused = seen('00001100000000000000', (on) => skinned(rt, false, (poses += +on))).slice(12)
  assert.match(paused, /^[.D]+$/, 'nothing is owed')
  assert.ok(seen('1', (on) => skinned(rt, false, (poses += +on))).match(/[oD]/), 'they play')
})

test('marks an image was to draw and could not are drawn by the next that can', async () => {
  const { next, rt, image } = await images()
  assert.deepEqual([next(), next()], [true, false])
  const source = rt.vis.blendPipelines!.layerMarks
  // Programs built again whose mark still compiles.
  const other = { ...source, translucentShadow: { quality: 1, localShadows: true } }
  Object.assign(rt.vis.blendPipelines!, { layerMarks: other })
  for (let k = 0; k < 2; k++)
    assert.deepEqual([next(), image.holdsLayers], [false, true], 'the pages asked before are held')
  await new Promise((done) => setTimeout(done))
  assert.equal(next(), true)
})

test('a refused program holds no page: they would stay those of the image that asked them', async () => {
  const { next, rt, image } = await images()
  assert.deepEqual([next(), next()], [true, false])
  const source = rt.vis.blendPipelines!.layerMarks
  Object.assign(rt.gpu.device!, {
    createRenderPipelineAsync: () => Promise.reject(new Error('refused')),
  })
  const other = { ...source, translucentShadow: { quality: 2, localShadows: false } }
  Object.assign(rt.vis.blendPipelines!, { layerMarks: other })
  assert.deepEqual([next(), image.holdsLayers], [false, true], 'it compiles')
  await new Promise((done) => setTimeout(done))
  assert.deepEqual([next(), image.holdsLayers], [false, false], 'refused')
})
