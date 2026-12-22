// A move of the settings after the first image that makes the shadows' set again (`heldPagedShadow`): where
// the next set's programs are not compiled — here the occlusion culling turned off with the quality
// raised from 3 to 5, or the overdraw view's counts asked —, the set held stays, planned and drawn
// with the settings of its last plan — its cache's key and its sun's levels with them —, every image
// shadowed and none held, while they compile off the frame (`setMoveHeld`); their landing swaps the
// next set in, told once. A quality level moved alone (its pool) asks no program: made again at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { draw, settleImages, turn } from '../../frame/slots/passSlot.fixture.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { swapsLanded } from '../../lighting/deferred/compileLedger.ts'
import {
  maskNeedsFor,
  pagedShadowAsked,
} from '../../lighting/shadows/pagedShadow/frame/pagedShadowLightMaps.ts'
import {
  planMapSettings,
  setMoveOf,
} from '../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import { heard, shadowed, shadowsHeld, type Session } from './shadowedWorld.fixture.ts'
import {
  heldImages,
  LEVEL_3,
  landed,
  landings,
  levelThree,
  MOVED,
} from './shadowsSetMove.fixture.ts'
import { stepUntil } from '../../../../../tests/kit/turns.ts'
import { madeAlive } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'

/** How many times the cache of the set `session` holds is emptied from now on. */
function emptied({ rt }: Session) {
  const cache = rt.lights.pagedShadow!.state.cache
  const invalidate = cache.invalidate.bind(cache)
  const count = { times: 0 }
  cache.invalidate = () => {
    count.times++
    invalidate()
  }
  return count
}

test('a set made again with programs not compiled stays until they land: every image shadowed by the set held, planned as it was, then swapped once, told once', async (t) => {
  const { session, held, hold, land } = await levelThree(t)
  const { rt } = session
  const cache = emptied(session)
  hold()
  Object.assign(rt.context, MOVED)
  const causes = heard(session)
  // Programs in place, no layer held nor declared: none is noted as marked over the next set.
  rt.vis.blendPipelines ??= { layerMarks: {} } as never
  await heldImages(session, held, 3)
  assert.ok(rt.vis.blendPipelines!.layerMarks)
  assert.equal(setMoveOf(rt.lights)!.marked, undefined)
  assert.equal(cache.times, 0, "the held set's cache kept: what its pages hold did not move")
  await landed(session, land, causes)
  const made = rt.lights.pagedShadow
  assert.ok(made && made !== held, 'the set made again')
  assert.equal(made.res.layout.occlusion, false, 'as the settings ask')
  assert.equal(made.state.maps.shadows.shadowQuality, 5, 'planned with the settings asked')
  assert.equal(rt.lights.pagedShadowLights?.plan[0]?.sunLevels, 16, "the sun's levels asked")
  assert.equal(shadowed(session), true)
  assert.equal(landings(causes), 1, 'told once, however many images asked')
})

test("a second move during the first's compile ends on the last asked, the first's landing forgotten", async (t) => {
  const { session, held, hold, land } = await levelThree(t)
  const { rt } = session
  const alive = shadowsHeld(session).maps
  hold()
  Object.assign(rt.context, MOVED)
  const causes = heard(session)
  await heldImages(session, held, 2)
  const first = pagedShadowAsked(rt).poolPages
  Object.assign(rt.context, { shadowMaxPoolPages: 2048 })
  const last = pagedShadowAsked(rt).poolPages
  assert.notEqual(last, first, 'another pool asked')
  await heldImages(session, held, 2)
  assert.equal(shadowsHeld(session).maps, alive, 'no set made while the set held stays')
  await landed(session, land, causes)
  const made = rt.lights.pagedShadow
  assert.ok(made && made !== held, 'the set made again')
  assert.equal(made.poolAsked, last, 'for the last pool asked')
  assert.equal(made.res.layout.occlusion, false)
  assert.equal(shadowed(session), true)
  assert.equal(landings(causes), 1, "the first move's landing tells nothing")
})

/** What the shadows' set of `session` holds alive: its own resources, and the staging buffers its
 *  readback rings made (`createReadbackRing`). A ring makes a staging buffer only when a frame finds
 *  every one it holds still mapping, up to its count: how many a set grew follows the frames in
 *  flight while it lived, never a leak. Since the first image no longer waits for the traced
 *  reflections, the first set grows a second staging in its feedback and descent rings. */
function setHeld({ gpu }: Session) {
  const alive = madeAlive<{ label?: string; usage?: number }>(gpu, (label) =>
    Boolean(label?.startsWith('pagedShadow.')),
  )
  const staging = alive.filter(({ usage = 0 }) => usage & GPUBufferUsage.MAP_READ).length
  return { own: alive.length - staging, staging }
}

test('moved and back twice, every set given back: as many held at quality 3 after each round as before', async (t) => {
  const { session, hold, land } = await levelThree(t)
  const { rt } = session
  const before = setHeld(session)
  assert.equal(before.own + before.staging, shadowsHeld(session).maps)
  hold()
  const counts: number[] = []
  const stagings: number[] = []
  for (let round = 0; round < 2; round++) {
    Object.assign(rt.context, MOVED)
    const causes = heard(session)
    // The first round's programs land once asked; the second's are compiled: made again at once.
    if (round === 0) await landed(session, land, causes)
    await settleImages(session)
    assert.equal(rt.lights.pagedShadow?.res.layout.occlusion, false, `round ${round}: moved`)
    // Back to quality 3, whose programs are compiled.
    Object.assign(rt.context, LEVEL_3)
    await settleImages(session)
    await settleImages(session)
    assert.equal(rt.lights.pagedShadow?.res.layout.occlusion, true, `round ${round}: back`)
    assert.equal(shadowed(session), true)
    const { own, staging } = setHeld(session)
    counts.push(own)
    stagings.push(staging)
  }
  assert.deepEqual(
    counts,
    [before.own, before.own],
    'nothing leaked by a move, the held set nor the next',
  )
  // A set given back destroys its rings: a staging buffer left alive would add to the next set's.
  for (const staging of stagings)
    assert.ok(
      staging <= before.staging,
      `${staging} stagings held, the first set's ${before.staging}`,
    )
})

test('a quality level moved alone (3 to 5, its pool with it) asks no program: the set is made again at once, shadowed', async (t) => {
  const { session, held, hold } = await levelThree(t)
  const { rt } = session
  hold()
  Object.assign(rt.context, { shadowQuality: 5, shadowMaxPoolPages: 1024 })
  const causes = heard(session)
  session.backend.render(cameraAt(0.12, 5))
  await turn()
  const made = rt.lights.pagedShadow
  assert.ok(made && made !== held, 'made again at once')
  assert.equal(made.poolAsked, pagedShadowAsked(rt).poolPages)
  assert.equal(shadowed(session), true, 'the image shadowed')
  assert.equal(causes.includes(CAUSE.programLanded), false, 'nothing to land')
})

test("the overdraw view asked: the set held, which has no counts, stays until the counting set's programs land", async (t) => {
  const { session, held, hold, land } = await levelThree(t)
  const { rt } = session
  hold()
  rt.run.diagnostic = 'paged-shadow-map-overdraw'
  const causes = heard(session)
  for (let image = 0; image < 2; image++) {
    session.backend.render(cameraAt(0.12 + image * 0.02, 5))
    await turn()
    assert.equal(rt.lights.pagedShadow, held, 'the set held stays')
    assert.equal(held.res.layout.overdraw, false, 'without its counts')
  }
  await landed(session, land, causes)
  assert.notEqual(rt.lights.pagedShadow, held)
  assert.equal(rt.lights.pagedShadow?.res.layout.overdraw, true, 'the counting set swapped in')
})

test("the masks of the set held follow the settings of its last plan: none made again at each image, its suns' occluders kept", async (t) => {
  const { session, held, hold, land } = await levelThree(t)
  const { rt, gpu } = session
  hold()
  Object.assign(rt.context, MOVED, {
    shadowRayCountDirectional: 2,
    shadowOnePassProjectionMaxLightsPerPixel: 8,
  })
  const causes = heard(session)
  const masks = () =>
    gpu.textures.filter((made: { label?: string }) => made.label?.startsWith('pagedShadow.engine.'))
      .length
  await heldImages(session, held, 1)
  const made = masks()
  await heldImages(session, held, 2)
  assert.equal(masks(), made, 'no mask made again while the set held stays')
  const needs = maskNeedsFor(rt, [])
  assert.equal(needs.occluders, true, "the suns' occluders of its last plan, which traced no ray")
  assert.equal(needs.localLights, 16, 'the lights a pixel keeps of its last plan')
  await landed(session, land, causes)
  assert.equal(maskNeedsFor(rt, []).occluders, false, 'the settings asked, once swapped')
})

test('a move is one record: the set held, the settings it is planned with, what the next set is asked, its landing', async (t) => {
  const { session, held, hold, land } = await levelThree(t)
  const { rt } = session
  hold()
  Object.assign(rt.context, MOVED)
  const causes = heard(session)
  await heldImages(session, held, 1)
  const move = setMoveOf(rt.lights)
  assert.ok(move, 'the move under way')
  assert.equal(move.from, held)
  assert.equal(
    held.state.maps,
    move.maps,
    'the set held planned with the settings the record holds',
  )
  assert.equal(move.asked.occlusion, false, 'what the next set is asked')
  assert.equal(move.landed, false)
  land()
  await stepUntil(() => causes.includes(CAUSE.programLanded), 200, turn)
  assert.equal(move.landed, true, 'landed')
  assert.equal(
    planMapSettings(rt).shadows.shadowQuality,
    5,
    'the session plans with its own from then',
  )
  await draw(session.backend, 2)
  assert.equal(setMoveOf(rt.lights), undefined, 'forgotten once the next set swapped in')
})

test("the held set's level of detail is its last plan's: its pages kept though the move asks another bias", async (t) => {
  const { session, held, hold } = await levelThree(t)
  const { rt } = session
  const cache = emptied(session)
  hold()
  Object.assign(rt.context, MOVED, { shadowGeometryLodBias: 1.5 })
  await heldImages(session, held, 2)
  assert.equal(cache.times, 0, 'pages drawn and kept at the scale of its last plan')
})

test("the held set's occlusion pyramid is built as its last plan asks: over the pages drawn, though the move asks every page", async (t) => {
  const { session, held, hold } = await levelThree(t)
  const { rt } = session
  hold()
  Object.assign(rt.context, MOVED, { shadowOcclusionFullUpdate: true })
  // Every page drawn again: the raster runs, and builds the pyramid over what it drew.
  held.state.cache.invalidate()
  await heldImages(session, held, 2)
  assert.ok(held.res.occlusionPass, 'the pyramid built')
  assert.equal(held.res.occlusionPass.fullUpdate, 0, 'over the pages drawn, as its last plan asks')
})

// The ledger follows each of the next set's programs itself: a move whose every compile is refused
// owes a page's read no image. Before, the ledger was handed their end with the refusals settled,
// which ended as landed; and the move's lists held the programs compiled already, whose ask lands at
// once, after the move's image was entered: a page's read drew an image for nothing.
test('a move whose programs are all refused is no landing in the ledger', async (t) => {
  const { session, held, hold, refuse } = await levelThree(t)
  const { rt } = session
  hold()
  Object.assign(rt.context, MOVED)
  const causes = heard(session)
  const device = rt.gpu.device!
  // The image that asks the move: a program it lists that is compiled already is no compile.
  await heldImages(session, held, 1)
  assert.equal(swapsLanded(device), undefined, 'the move asked: nothing of it landed')
  // Their end told after the refusal, not a landing heard before it.
  const asked = causes.length
  const told = () => causes.indexOf(CAUSE.programLanded, asked) !== -1
  refuse()
  await stepUntil(told, 200, turn)
  assert.equal(told(), true, 'their end told')
  assert.equal(swapsLanded(device), undefined, 'refused: no image owed to a page’s read')
})
