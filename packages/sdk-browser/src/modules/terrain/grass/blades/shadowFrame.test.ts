// The blades' shadows of an image (`shadowFrame.ts`): the varieties sown planned from the world's
// settings and their changes told before the maps read them — the static layer once, the dynamic
// one about the eye while the wind sways —; cast at the cleared pages with nothing made again from
// an image to the next; a variety that casts none, or is sown no more, casts nothing; all let go
// with the view.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPagedShadowResources } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import type { GrassBladesEntry } from '../bladesStore.ts'
import { bladeListsBytes, releaseBladeListsView, sweepBladeLists } from './bladeLists.ts'
import {
  encodeBladeShadowsAt,
  noteBladeShadows,
  releaseBladeShadowFrameView,
} from './shadowFrame.ts'
import { GRASS_BLADES_SHADOW_PASS } from '../../../../diagnostic/time/stage/passLabels.ts'
import { bladeShadowPrograms } from './shadowPass.ts'
import { followWrites } from './groundClipmap.ts'
import { camera, grassOn, ready, session } from './bladesFrame.fixture.ts'
import { passSlot } from './bladesCode.ts'
import { releaseBladesOfView } from './bladesFrame.ts'
import { destroyRetired } from '../../../../gpu/core/frameRetire.ts'
import { collectUntil } from '../../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { varietyOf, kit, GROUND, ONE, EYE } from './shadowFrame.fixture.ts'

test('a sown variety casts at the cleared pages, its static layer told once, nothing made again', async () => {
  const { fake, device, rt, sown, image, res, boxes } = await kit()
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  assert.deepEqual(boxes, [{ moving: false }], 'still air: the static layer, once')
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), true)
  const groups = fake.bindGroups.length,
    buffers = fake.buffers.length
  for (let image2 = 0; image2 < 5; image2++) {
    noteBladeShadows(rt, [10 + image2, 2, 10], [sown], 1, GROUND, true, image, ONE)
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
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, false, image, ONE)
  encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  assert.deepEqual(
    boxes.map((b) => b.moving),
    [false, true],
  )
  boxes.length = 0
  for (let k = 0; k < 10; k++) {
    noteBladeShadows(rt, [10 + k, 2, 10], [sown], 1, GROUND, false, image, ONE)
    encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  }
  assert.ok(boxes.length === 10 && boxes.every((b) => b.moving), 'the wind stales no static page')
  // The world's clock paused: the blades stand still, their shadows drawn still once.
  boxes.length = 0
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  assert.deepEqual(
    boxes.map((b) => b.moving),
    [false],
  )
  releaseBladeShadowFrameView(rt.gpu)
})

test('castShadow false casts nothing; a variety sown no more is drawn out of its pages once', async () => {
  const { fake, device, rt, entry, sown, image, res, boxes } = await kit()
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  const passes = () =>
    fake.computePasses.filter(({ label }) => label === GRASS_BLADES_SHADOW_PASS).length
  const before = passes()
  boxes.length = 0
  // The variety's fields replaced with a cast turned off: told once, cast no more.
  entry.variety = varietyOf({}, { castShadow: false })
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), false)
  assert.equal(passes(), before)
  assert.deepEqual(boxes, [{ moving: false }])
  // The sweeps of the image that cast none and of the next: its lists let go.
  sweepBladeLists(rt.gpu)
  sweepBladeLists(rt.gpu)
  assert.equal(bladeListsBytes(rt.gpu), 0, 'its lists let go')
  // A grass's shadows scaled to none: the same.
  entry.variety = varietyOf()
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  boxes.length = 0
  // Sown no more: its pages drawn again without it, once.
  noteBladeShadows(rt, EYE, [], 0, GROUND, true, image, ONE)
  noteBladeShadows(rt, EYE, [], 0, GROUND, true, image, ONE)
  assert.deepEqual(boxes, [{ moving: false }])
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), false)
  releaseBladeShadowFrameView(rt.gpu)
})

test('a world whose shadow distance is scaled to none casts nothing', async () => {
  const { fake, device, rt, sown, image, res } = await kit({ grassShadowDistanceScale: 0 })
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), false)
  assert.equal(
    fake.computePasses.filter(({ label }) => label === GRASS_BLADES_SHADOW_PASS).length,
    0,
  )
  releaseBladeShadowFrameView(rt.gpu)
})

test('an image whose programs still compile tells the static layer again until one casts', async () => {
  const { device, rt, sown, image, res, boxes } = await kit({}, false)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), false)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  assert.deepEqual(
    boxes,
    [{ moving: false }, { moving: false }],
    'told again: the pages drawn then',
  )
  const programs = bladeShadowPrograms(device)
  await Promise.all(programs.stages.map((s) => s.prepare()))
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), true)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  assert.equal(boxes.length, 2, 'cast: nothing more')
  releaseBladeShadowFrameView(rt.gpu)
})

test('a push moves the pages about the blades it bends alone, their static layer told as they turn', async () => {
  const { rt, sown, image, told } = await kit()
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  told.length = 0
  // A body bends the blades of a metre about (10, 10): the box grown to whole steps, the static
  // layer over it drawn again once, the dynamic layer over it at each image.
  image.field.bent.set([9.5, 9.5, 10.5, 10.5])
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  assert.deepEqual(
    told.map((b) => b.moving),
    [false, true],
  )
  for (const b of told) {
    assert.ok(b.lo[0] <= 8 && b.hi[0] >= 12 && b.lo[2] <= 8 && b.hi[2] >= 12, JSON.stringify(b))
    assert.ok(
      b.hi[0] - b.lo[0] < 8 && b.hi[2] - b.lo[2] < 8,
      `${JSON.stringify(b)}: about it alone`,
    )
  }
  told.length = 0
  // It walks within the step: the dynamic layer alone.
  image.field.bent.set([9.5, 9.5, 11.5, 10.5])
  for (let k = 0; k < 5; k++) noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  assert.ok(told.length === 5 && told.every((b) => b.moving))
  told.length = 0
  // Past it: the static layer over the box grown, once.
  image.field.bent.set([9.5, 9.5, 12.5, 10.5])
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  assert.deepEqual(
    told.map((b) => b.moving),
    [false, true],
  )
  assert.ok(told[0]!.hi[0] >= 16)
  told.length = 0
  // Upright: the static layer over the box once, drawn in the pose of the rest, then nothing.
  image.field.bent.set([Infinity, Infinity, -Infinity, -Infinity])
  for (let k = 0; k < 5; k++) noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  assert.deepEqual(
    told.map((b) => b.moving),
    [false],
  )
  assert.ok(told[0]!.lo[0] <= 8 && told[0]!.hi[0] >= 16)
  releaseBladeShadowFrameView(rt.gpu)
})

test('an image that sows no blade tells the static layer again at the next that does', async () => {
  const { device, rt, sown, image, res, boxes } = await kit()
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  boxes.length = 0
  // Not noted: a view mode that draws no blade.
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), false)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  assert.deepEqual(boxes, [{ moving: false }])
  releaseBladeShadowFrameView(rt.gpu)
})

// A terrain holds its components as its frames load them: a page drawn before one is held holds no
// blade of it, and no write nor step of the eye tells it since — the meadow stood lighter than itself
// until something else drew its pages again (`tests/gpu/grass/wake.gpu.ts`).
test('a component the terrain begins or stops drawing tells the static layer over it alone, once', async () => {
  const { rt, sown, image, boxes, told, data } = await kit()
  const note = () => noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  const { grid } = data,
    side = grid.grain * grid.quad
  const hold = (held: ({ level: number } | undefined)[]) => {
    sown.ground.held = held
    followWrites(sown.ground)
    boxes.length = told.length = 0
    note()
  }
  const every = Array.from(data.revisions, () => ({ level: 0 }))
  note()
  hold(every)
  assert.deepEqual(boxes, [], 'every component drawn before and now: nothing told')
  hold(every.map((held, k) => (k === 0 ? undefined : held)))
  assert.deepEqual(boxes, [{ moving: false }], 'the first no longer drawn')
  hold(every)
  assert.deepEqual(boxes, [{ moving: false }], 'drawn again')
  const [{ lo, hi }] = told
  assert.ok(lo[0]! <= 0 && lo[2]! <= 0 && hi[0]! >= side && hi[2]! >= side, 'its whole ground')
  assert.ok(hi[0]! < 2 * side || grid.componentsX === 1, 'its own alone')
  hold(every)
  assert.deepEqual(boxes, [], 'once')
  releaseBladeShadowFrameView(rt.gpu)
})

test('lists let go at an image that did not cast them tell the static layer again once made anew', async () => {
  const { device, rt, sown, image, res, boxes } = await kit()
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  sweepBladeLists(rt.gpu)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  sweepBladeLists(rt.gpu)
  boxes.length = 0
  // Noted but not cast — a sun under the horizon lists no page —: the sweep lets its lists go.
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  sweepBladeLists(rt.gpu)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), true)
  sweepBladeLists(rt.gpu)
  assert.deepEqual(boxes, [], 'nothing told while the records were held')
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  assert.deepEqual(boxes, [{ moving: false }], 'records made at zero: the static layer, once')
  encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  sweepBladeLists(rt.gpu)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  assert.equal(boxes.length, 1, 'the same lists after: nothing more')
  releaseBladeShadowFrameView(rt.gpu)
  releaseBladeListsView(rt.gpu)
})

test("the blades sown at writtenSurfaces cast at shadowPagesCleared, the image's scratch let go between", async () => {
  const { store } = grassOn()
  const { device, rt } = session(store)
  await ready(device)
  const programs = bladeShadowPrograms(device)
  await Promise.all(programs.stages.map((s) => s.prepare()))
  const res = createPagedShadowResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 7,
    poolPages: 512,
  })
  const encoder = device.createCommandEncoder()
  const cam = camera()
  // The slots' order: the surfaces written, then the pages the shadow maps cleared.
  passSlot.encode!(rt, 'writtenSurfaces', { device, encoder, cam } as never)
  passSlot.encode!(rt, 'shadowPagesCleared', { device, encoder, cam, shadowPages: res } as never)
  assert.equal(encodeBladeShadowsAt(rt, device, encoder, res), false, 'cast once an image')
  releaseBladesOfView(rt.gpu)
})

test("a session given back retires its shadows' pages' dispatch with its views", async () => {
  const { store } = grassOn()
  const { fake, device, rt } = session(store)
  await ready(device)
  await Promise.all(bladeShadowPrograms(device).stages.map((s) => s.prepare()))
  const res = createPagedShadowResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 7,
    poolPages: 512,
  })
  const encoder = device.createCommandEncoder()
  passSlot.encode!(rt, 'writtenSurfaces', { device, encoder, cam: camera() } as never)
  passSlot.encode!(rt, 'shadowPagesCleared', { device, encoder, shadowPages: res } as never)
  const dispatch = fake.buffers.find(({ label }) => label?.endsWith("shadow pages' dispatch"))
  assert.ok(dispatch, 'cast: the dispatch made')
  assert.equal(passSlot.release!(rt), true)
  destroyRetired(device)
  assert.ok(fake.destroyed.includes(dispatch as never), "the session's close finds none left")
})

test("a variety sown no more is named by none of the view's lists", async () => {
  const { device, rt, sown, image, res } = await kit()
  const gone = (() => {
    const other = { ...sown, entry: { ...sown.entry } as GrassBladesEntry }
    noteBladeShadows(rt, EYE, [sown, other], 2, GROUND, true, image, ONE)
    encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
    return new WeakRef(other.entry)
  })()
  // Each image sweeps the view's lists as it sows (`sweepBladeLists`).
  sweepBladeLists(rt.gpu)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  // The next image's sweep lets its lists go.
  sweepBladeLists(rt.gpu)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  assert.ok(await collectUntil(() => !gone.deref()), 'let go')
  releaseBladeShadowFrameView(rt.gpu)
})

test('a long walk tells the maps a bounded box: the pages of the levels the push moves about the eye alone', async () => {
  const { rt, sown, image, told, sun } = await kit()
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  told.length = 0
  // A walk of 200 m along x, the eye and the clipmaps' origin following it: a field that would
  // keep the whole way still tells the maps no more than the square its pushed levels cover — under
  // the default distance and no bias, level 9's window and its snap, about 72 m a side; the field
  // holds its own box to its window, 32 m (`pushers.test.ts`).
  for (let x = 0; x < 200; x += 0.5) {
    image.field.bent.set([0, 9.5, x + 0.5, 10.5])
    ;(sun.originWorld as number[])[0] = x
    noteBladeShadows(rt, [x, 2, 10], [sown], 1, GROUND, true, image, ONE)
  }
  assert.ok(told.length > 0)
  for (const b of told)
    assert.ok(b.hi[0] - b.lo[0] < 80 && b.hi[2] - b.lo[2] < 80, JSON.stringify(b))
  releaseBladeShadowFrameView(rt.gpu)
})
