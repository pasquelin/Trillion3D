// The blades' shadows drawn again by what moves them (`shadowFrame.ts`): a brush's stroke, a wind turned
// a little, the clipmaps' origin, the undersides drawn again, a terrain whose pose is written again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { noteBladeShadows, releaseBladeShadowFrameView } from './shadowFrame.ts'
import { varietyOf, kit, GROUND, ONE, EYE } from './shadowFrame.fixture.ts'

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
  const map = {
    ...{ sends: 0, sentFrom: 0, sentImage: 0 },
    ...{ sentBoxes: new Float64Array(16), sentCount: 0 },
  }
  const under = { ...sown, underside: map as never }
  let stamp = 0
  // An image of the view: its map followed first, its sends begun.
  const next = (...boxes: number[][]) => {
    stamp++
    map.sentImage = stamp
    map.sentFrom = map.sends
    map.sends += 2 * boxes.length
    map.sentCount = boxes.length
    boxes.forEach((box, k) => map.sentBoxes.set(box, 4 * k))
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
