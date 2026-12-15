// The blades' shadows of an image (`shadowFrame.ts`): the varieties sown planned from the world's
// settings and their changes told before the maps read them — the static layer once, the dynamic
// one about the eye while the wind sways —; cast at the cleared pages with nothing made again from
// an image to the next; a variety that casts none, or is sown no more, casts nothing; all let go
// with the view.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { createPagedShadowResources } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { checkedGrass, type CheckedBlades } from '../grassOptions.ts'
import type { GrassBladesEntry } from '../bladesStore.ts'
import { ensureGroundClipmap } from './groundClipmap.ts'
import { hillsTerrain } from './groundClipmap.fixture.ts'
import { ensurePushField } from './pushers.ts'
import { bladeListsBytes, releaseBladeListsView, sweepBladeLists } from './bladeLists.ts'
import { createBladeSeedValues } from './seed.ts'
import {
  BLADE_SHADOW_PUSH_HOLD,
  encodeBladeShadowsAt,
  noteBladeShadows,
  releaseBladeShadowFrameView,
  type BladeShadowSown,
} from './shadowFrame.ts'
import { GRASS_BLADES_SHADOW_PASS } from '../../../../diagnostic/time/stage/passLabels.ts'
import { bladeShadowPrograms } from './shadowPass.ts'
import { camera, grassOn, ready, session } from './bladesFrame.fixture.ts'
import { passSlot } from './bladesCode.ts'
import { releaseBladesOfView } from './bladesFrame.ts'
import { collectUntil } from '../../../../../../sdk-core/src/runtime/collect.fixture.ts'

const varietyOf = (blades: Record<string, unknown> = {}, fields: Record<string, unknown> = {}) =>
  checkedGrass({ layer: 'grass', varieties: [{ blades, ...fields } as never] }, [
    { name: 'rock' },
    { name: 'grass' },
  ]).blades[0] as CheckedBlades

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

async function kit(context: Record<string, unknown> = {}, prepared = true) {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice,
    gpu = {}
  const programs = bladeShadowPrograms(device)
  if (prepared)
    await Promise.all(
      [programs.moving, programs.still, programs.args, programs.sow].map((s) => s.prepare()),
    )
  const boxes: { moving: boolean }[] = [],
    told: { lo: number[]; hi: number[]; moving: boolean }[] = []
  // One sun overhead, its clipmaps about the eye, as the view planned it at the image before.
  const sun = { originWorld: [10, 2, 10], lightDirection: [0, -1, 0], levelBias: 0 }
  const rt = {
    gpu,
    context,
    views: { active: { id: '' } },
    lights: {
      changes: {
        worldChanged: (lo: ArrayLike<number>, hi: ArrayLike<number>, moving = false) => {
          boxes.push({ moving })
          told.push({ lo: Array.from(lo), hi: Array.from(hi), moving })
        },
      },
      pagedShadow: {
        state: { cache: { entryList: [{ view: '', typeTag: 0, clipmap: sun }] } },
      },
    },
  } as unknown as WebgpuPagesRuntime
  const data = hillsTerrain()
  const entry = {
    land: { matrixWorld: { elements: IDENTITY }, _worldVersion: 1 },
    samples: data,
    layer: 1,
    grass: 'meadow',
    variety: varietyOf(),
    pushers: {},
  } as unknown as GrassBladesEntry
  const sown: BladeShadowSown = {
    entry,
    values: createBladeSeedValues(),
    draw: device.createBuffer({ size: 512, usage: GPUBufferUsage.UNIFORM }),
    ground: ensureGroundClipmap(device, data, 1, gpu),
  }
  const image = {
    wind: device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM }),
    field: ensurePushField(device, gpu),
  }
  const res = createPagedShadowResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 7,
    poolPages: 512,
  })
  return { fake, device, rt, entry, sown, image, res, boxes, told, sun, data }
}

const GROUND = () => [-3, 9] as const
/** The view's first image (`BladesView.stamp`). */
const ONE = { stamp: 1 }
const EYE = [10, 2, 10]

test('a sown variety casts at the cleared pages, its static layer told once, nothing made again', async () => {
  const { fake, device, rt, sown, image, res, boxes } = await kit()
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  assert.deepEqual(boxes, [{ moving: false }], 'still air: the static layer, once')
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), true)
  const groups = fake.bindGroups.length,
    buffers = fake.buffers.length
  for (let image2 = 0; image2 < 5; image2++) {
    noteBladeShadows(rt, [10 + image2, 2, 10], [sown], 1, GROUND, true, false, image, ONE)
    encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  }
  assert.equal(boxes.length, 1, 'a still meadow tells nothing more')
  assert.equal(fake.bindGroups.length, groups)
  assert.equal(fake.buffers.length, buffers)
  assert.equal(
    fake.computePasses.filter(({ label }) => label === GRASS_BLADES_SHADOW_PASS).length,
    6,
  )
  boxes.length = 0
  assert.equal(releaseBladeShadowFrameView(rt.gpu), true)
  assert.deepEqual(boxes, [{ moving: false }], 'let go: drawn out of its pages once')
  // Its lists are the view's varieties', let go with them.
  assert.equal(releaseBladeListsView(rt.gpu), true)
  assert.equal(bladeListsBytes(rt.gpu), 0)
  assert.equal(releaseBladeShadowFrameView(rt.gpu), false)
})

test('the wind sways the blades: the dynamic layer about the eye at every image, never the static', async () => {
  const { device, rt, sown, image, res, boxes } = await kit({ windSpeed: 6, windGustStrength: 0.5 })
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, false, false, image, ONE)
  encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  assert.deepEqual(
    boxes.map((b) => b.moving),
    [false, true],
  )
  boxes.length = 0
  for (let k = 0; k < 10; k++) {
    noteBladeShadows(rt, [10 + k, 2, 10], [sown], 1, GROUND, false, false, image, ONE)
    encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  }
  assert.ok(boxes.length === 10 && boxes.every((b) => b.moving), 'the wind stales no static page')
  // The world's clock paused: the blades stand still, their shadows drawn still once.
  boxes.length = 0
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  assert.deepEqual(
    boxes.map((b) => b.moving),
    [false],
  )
  releaseBladeShadowFrameView(rt.gpu)
})

test('castShadow false casts nothing; a variety sown no more is drawn out of its pages once', async () => {
  const { fake, device, rt, entry, sown, image, res, boxes } = await kit()
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  const passes = () =>
    fake.computePasses.filter(({ label }) => label === GRASS_BLADES_SHADOW_PASS).length
  const before = passes()
  boxes.length = 0
  // The variety's fields replaced with a cast turned off: told once, cast no more.
  entry.variety = varietyOf({}, { castShadow: false })
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), false)
  assert.equal(passes(), before)
  assert.deepEqual(boxes, [{ moving: false }])
  // The sweeps of the image that cast none and of the next: its lists let go.
  sweepBladeLists(rt.gpu)
  sweepBladeLists(rt.gpu)
  assert.equal(bladeListsBytes(rt.gpu), 0, 'its lists let go')
  // A grass's shadows scaled to none: the same.
  entry.variety = varietyOf()
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  boxes.length = 0
  // Sown no more: its pages drawn again without it, once.
  noteBladeShadows(rt, EYE, [], 0, GROUND, true, false, image, ONE)
  noteBladeShadows(rt, EYE, [], 0, GROUND, true, false, image, ONE)
  assert.deepEqual(boxes, [{ moving: false }])
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), false)
  releaseBladeShadowFrameView(rt.gpu)
})

test('a world whose shadow distance is scaled to none casts nothing', async () => {
  const { fake, device, rt, sown, image, res } = await kit({ grassShadowDistanceScale: 0 })
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), false)
  assert.equal(
    fake.computePasses.filter(({ label }) => label === GRASS_BLADES_SHADOW_PASS).length,
    0,
  )
  releaseBladeShadowFrameView(rt.gpu)
})

test('an image whose programs still compile tells the static layer again until one casts', async () => {
  const { device, rt, sown, image, res, boxes } = await kit({}, false)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), false)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  assert.deepEqual(
    boxes,
    [{ moving: false }, { moving: false }],
    'told again: the pages drawn then',
  )
  const programs = bladeShadowPrograms(device)
  await Promise.all(
    [programs.moving, programs.still, programs.args, programs.sow].map((s) => s.prepare()),
  )
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), true)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  assert.equal(boxes.length, 2, 'cast: nothing more')
  releaseBladeShadowFrameView(rt.gpu)
})

test('a push held a while: a body stopping and walking on in the grass stales the static layer once', async () => {
  const { rt, sown, image, boxes } = await kit()
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  boxes.length = 0
  // Pushed: the near levels turn dynamic, their static layer drawn without them once.
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, true, image, ONE)
  assert.deepEqual(
    boxes.map((b) => b.moving),
    [false, true],
  )
  boxes.length = 0
  // Stopping and walking on: nothing more told the static layer.
  for (let k = 0; k < 40; k++)
    noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, k % 7 < 3, image, ONE)
  assert.ok(boxes.length === 40 && boxes.every((b) => b.moving))
  boxes.length = 0
  // Long still: the levels back to the static layer, once, then nothing.
  for (let k = 0; k < BLADE_SHADOW_PUSH_HOLD + 5; k++)
    noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  assert.equal(boxes.filter((b) => !b.moving).length, 1)
  releaseBladeShadowFrameView(rt.gpu)
})

test('an image that sows no blade tells the static layer again at the next that does', async () => {
  const { device, rt, sown, image, res, boxes } = await kit()
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  boxes.length = 0
  // Not noted: a view mode that draws no blade.
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), false)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  assert.deepEqual(boxes, [{ moving: false }])
  releaseBladeShadowFrameView(rt.gpu)
})

test("the blades sown at writtenSurfaces cast at shadowPagesCleared, the image's scratch let go between", async () => {
  const { store } = grassOn()
  const { device, rt } = session(store)
  await ready(device)
  const programs = bladeShadowPrograms(device)
  await Promise.all(
    [programs.moving, programs.still, programs.args, programs.sow].map((s) => s.prepare()),
  )
  const res = createPagedShadowResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 7,
    poolPages: 512,
  })
  const encoder = device.createCommandEncoder()
  const cam = camera()
  // The slots' order: the surfaces written, then the pages the shadow maps cleared.
  passSlot.encode(rt, 'writtenSurfaces', { device, encoder, cam } as never)
  passSlot.encode(rt, 'shadowPagesCleared', { device, encoder, cam, shadowPages: res } as never)
  assert.equal(encodeBladeShadowsAt(rt, device, encoder, res), false, 'cast once an image')
  releaseBladesOfView(rt.gpu)
})

test("a variety sown no more is named by none of the view's lists", async () => {
  const { device, rt, sown, image, res } = await kit()
  const gone = (() => {
    const other = { ...sown, entry: { ...sown.entry } as GrassBladesEntry }
    noteBladeShadows(rt, EYE, [sown, other], 2, GROUND, true, false, image, ONE)
    encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
    return new WeakRef(other.entry)
  })()
  // Each image sweeps the view's lists as it sows (`sweepBladeLists`).
  sweepBladeLists(rt.gpu)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  // The next image's sweep lets its lists go.
  sweepBladeLists(rt.gpu)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  assert.ok(await collectUntil(() => !gone.deref()), 'let go')
  releaseBladeShadowFrameView(rt.gpu)
})

test("a brush's stroke draws again the pages over the component it wrote, never the variety's whole", async () => {
  const { rt, sown, image, told, data } = await kit()
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  told.length = 0
  // One component written.
  data.revisions[1]!++
  data.revision++
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  assert.equal(told.length, 1)
  const side = data.grid.grain * data.grid.quad,
    [box] = told
  assert.ok(!box!.moving)
  assert.ok(box!.hi[0]! - box!.lo[0]! < side + 2, 'the component alone')
  assert.ok(box!.lo[0]! > side - 1, 'the second component')
  // Nothing written since: nothing more.
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  assert.equal(told.length, 1)
  releaseBladeShadowFrameView(rt.gpu)
})

test('a wind turned or quickened a little draws no static page again; a step past it does, once', async () => {
  const { rt, sown, image, told } = await kit({ windSpeed: 3, windDirection: 40 })
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  told.length = 0
  const context = rt.context as { windSpeed: number; windDirection: number }
  for (let k = 0; k < 20; k++) {
    context.windSpeed = 3 + 0.01 * k
    context.windDirection = 40 + 0.05 * k
    noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  }
  assert.equal(told.filter((b) => !b.moving).length, 0)
  context.windSpeed = 5
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  assert.equal(told.filter((b) => !b.moving).length, 1)
  releaseBladeShadowFrameView(rt.gpu)
})

test("the boxes are told about the view's clipmaps' origin, an orthographic view's target", async () => {
  const { rt, sown, image, told, sun } = await kit()
  // Its clipmaps about the eye: the terrain's pages told.
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  assert.ok(told.length > 0)
  releaseBladeShadowFrameView(rt.gpu)
  told.length = 0
  // The view stands at the eye, its clipmaps centred 2 km away on what it looks at: no page of
  // theirs holds the terrain, none told.
  sun.originWorld = [2010, 2, 10]
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  assert.equal(told.length, 0)
  releaseBladeShadowFrameView(rt.gpu)
})

test('the undersides drawn again draw the static pages over what they sent, the whole where sends were missed', async () => {
  const { rt, sown, image, told, data, entry } = await kit()
  const empty = [Infinity, Infinity, -Infinity, -Infinity]
  const map = {
    ...{ sends: 0, sentFrom: 0, sentImage: 0 },
    ...{ sentBox: Float64Array.from(empty), leftBox: Float64Array.from(empty) },
  }
  const under = { ...sown, underside: map as never }
  let stamp = 0
  // An image of the view: its map followed first, its sends begun.
  const next = (sent?: number[], left?: number[], sends = sent || left ? 2 : 0) => {
    stamp++
    map.sentImage = stamp
    map.sentFrom = map.sends
    map.sends += sends
    map.sentBox.set(sent ?? empty)
    map.leftBox.set(left ?? empty)
    noteBladeShadows(rt, EYE, [under], 1, GROUND, true, false, image, { stamp })
  }
  next()
  told.length = 0
  // The map's image sends a chunk about (20, 30).
  next([18, 28, 22, 32])
  assert.equal(told.length, 1)
  assert.ok(told[0]!.lo[0]! > 17 && told[0]!.hi[0]! < 23 && told[0]!.lo[2]! > 27, 'its box')
  // Nothing sent: nothing told.
  next()
  assert.equal(told.length, 1)
  // A window jumped: the one come and the one left, each its own box, never the ground between.
  next([40, 40, 44, 44], [0, 0, 4, 4])
  assert.equal(told.length, 3)
  assert.ok(told[1]!.lo[0]! > 39 && told[2]!.hi[0]! < 5)
  told.length = 0
  // Sends of images not noted: the variety's static layer whole, once.
  map.sends += 3
  next([18, 28, 22, 32])
  next()
  next()
  const width = (data.grid.samplesX - 1) * data.grid.quad
  assert.equal(told.length, 1)
  assert.ok(told[0]!.lo[0]! <= 0 && told[0]!.hi[0]! >= width, 'the whole')
  told.length = 0
  // Sends said of another image than the view's: missed, the whole once.
  stamp++
  map.sentImage = stamp + 5
  map.sentFrom = map.sends
  map.sends += 1
  noteBladeShadows(rt, EYE, [under], 1, GROUND, true, false, image, { stamp })
  next()
  assert.equal(told.length, 1)
  assert.ok(told[0]!.lo[0]! <= 0 && told[0]!.hi[0]! >= width, 'the whole')
  told.length = 0
  // A variety that casts none while the map sends, then casts again: the whole layer once, no more.
  entry.variety = varietyOf({}, { castShadow: false })
  next([18, 28, 22, 32])
  next([18, 28, 22, 32])
  told.length = 0
  entry.variety = varietyOf()
  next()
  next()
  next()
  assert.equal(told.length, 1, 'told whole once')
  releaseBladeShadowFrameView(rt.gpu)
})

test('a terrain whose pose is written again in place draws nothing again; one moved does, once', async () => {
  const { rt, sown, image, told, entry } = await kit()
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  told.length = 0
  const land = entry.land as unknown as {
    _worldVersion: number
    matrixWorld: { elements: number[] }
  }
  // Its pose written again, its parent worked again: a version more, the same matrix.
  for (let k = 0; k < 10; k++) {
    land._worldVersion++
    noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  }
  assert.equal(told.length, 0)
  // Moved a metre: once.
  land.matrixWorld.elements = [...land.matrixWorld.elements]
  land.matrixWorld.elements[12] = 1
  land._worldVersion++
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image, ONE)
  assert.equal(told.filter((b) => !b.moving).length, 1)
  releaseBladeShadowFrameView(rt.gpu)
})
