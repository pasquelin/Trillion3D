// A move of the settings after the first image that makes the shadows' set again (`heldVsm`): where
// the next set's programs are not compiled — here the occlusion culling turned off with the quality
// raised from 3 to 5 —, the set held stays, planned with the settings of its last plan, every image
// shadowed and none held, while they compile off the frame (`setMoveHeld`); their landing swaps the
// next set in, told once. A quality level moved alone (its pool) asks no program: made again at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { draw, settleImages, turn } from '../../frame/slots/passSlot.fixture.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { vsmAsked } from '../../lighting/shadows/vsm/frame/vsmLightMaps.ts'
import {
  compilesHeld,
  heard,
  shadowed,
  shadowedWorld,
  shadowsHeld,
  type Session,
} from './shadowedWorld.fixture.ts'

/** The balanced level's quality and pool, the occlusion culling on. */
const LEVEL_3 = { shadowQuality: 3, shadowMaxPhysicalPages: 512, shadowOcclusionCulling: true }
/** The fine level's quality and a larger pool, the occlusion culling off: a set of other programs. */
const MOVED = { shadowQuality: 5, shadowMaxPhysicalPages: 1024, shadowOcclusionCulling: false }

/** The lit quad's session at `LEVEL_3`, prepared under its world, its images settled and its
 *  asynchronous compiles held from `hold` until `land` (`compilesHeld`). */
async function levelThree(t: Parameters<typeof shadowedWorld>[0]) {
  const world = shadowedWorld(t, LEVEL_3)
  const session = world.open()
  const compiles = compilesHeld(session)
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 2)
  await settleImages(session)
  const held = session.rt.lights.vsm
  assert.ok(held && shadowed(session), 'quality 3: the sun casts')
  return { session, held, ...compiles }
}

/** `count` images of `session` while the set `held` stays: each drawn at once, none held on the
 *  programs, shadowed, from `held` planned with the settings of quality 3. */
async function heldImages(session: Session, held: object, count: number) {
  const { rt } = session
  for (let image = 0; image < count; image++) {
    const drawn = session.drawnImages()
    session.backend.render(cameraAt(0.12 + image * 0.02, 5))
    await turn()
    assert.equal(session.drawnImages(), drawn + 1, 'drawn, never held on the programs')
    assert.equal(rt.lights.vsm, held, 'the set held stays')
    assert.equal(shadowed(session), true, 'every image shadowed')
    assert.equal(rt.lights.vsm?.state.maps.shadows.shadowQuality, 3, 'planned as its last plan')
  }
  assert.equal(session.waitedFor().includes('shadows set programs'), false, 'no frame waits')
}

/** The programs held landed (`land`) and told (`causes`), then two images of `session` drawn. */
async function landed(session: Session, land: () => void, causes: number[]) {
  land()
  for (let waited = 0; waited < 200 && !causes.includes(CAUSE.programLanded); waited++) await turn()
  await draw(session.backend, 2)
}

test("a set made again with programs not compiled stays until they land: every image shadowed by the set held, then swapped once, told once", async (t) => {
  const { session, held, hold, land } = await levelThree(t)
  const { rt } = session
  hold()
  Object.assign(rt.context, MOVED)
  const causes = heard(session)
  await heldImages(session, held, 3)
  await landed(session, land, causes)
  const made = rt.lights.vsm
  assert.ok(made && made !== held, 'the set made again')
  assert.equal(made.res.layout.occlusion, false, 'as the settings ask')
  assert.equal(made.state.maps.shadows.shadowQuality, 5, 'planned with the settings asked')
  assert.equal(shadowed(session), true)
  const told = causes.filter((cause) => cause === CAUSE.programLanded).length
  assert.equal(told, 1, 'told once, however many images asked')
})

test("a second move during the first's compile ends on the last asked, the first's landing forgotten; nothing leaked", async (t) => {
  const { session, held, hold, land } = await levelThree(t)
  const { rt } = session
  const alive = shadowsHeld(session).maps
  hold()
  Object.assign(rt.context, MOVED)
  const causes = heard(session)
  await heldImages(session, held, 2)
  const first = vsmAsked(rt).poolPages
  rt.context.shadowMaxPhysicalPages = 2048
  const last = vsmAsked(rt).poolPages
  assert.notEqual(last, first, 'another pool asked')
  await heldImages(session, held, 2)
  assert.equal(shadowsHeld(session).maps, alive, 'no set made while the set held stays')
  await landed(session, land, causes)
  const made = rt.lights.vsm
  assert.ok(made && made !== held, 'the set made again')
  assert.equal(made.poolAsked, last, 'for the last pool asked')
  assert.equal(made.res.layout.occlusion, false)
  assert.equal(shadowed(session), true)
  const told = causes.filter((cause) => cause === CAUSE.programLanded).length
  assert.equal(told, 1, "the first move's landing tells nothing")
  // Back to quality 3, whose programs are compiled: as many held as before the moves.
  Object.assign(rt.context, LEVEL_3)
  await settleImages(session)
  assert.equal(rt.lights.vsm?.res.layout.occlusion, true)
  assert.equal(shadowed(session), true)
  assert.equal(shadowsHeld(session).maps, alive, 'nothing leaked')
})

test('a quality level moved alone (3 to 5, its pool with it) asks no program: the set is made again at once, shadowed', async (t) => {
  const { session, held, hold } = await levelThree(t)
  const { rt } = session
  hold()
  Object.assign(rt.context, { shadowQuality: 5, shadowMaxPhysicalPages: 1024 })
  const causes = heard(session)
  session.backend.render(cameraAt(0.12, 5))
  await turn()
  const made = rt.lights.vsm
  assert.ok(made && made !== held, 'made again at once')
  assert.equal(made.poolAsked, vsmAsked(rt).poolPages)
  assert.equal(shadowed(session), true, 'the image shadowed')
  assert.equal(causes.includes(CAUSE.programLanded), false, 'nothing to land')
})

test('maps switched to classic are made again at once, the set held not kept for them', async (t) => {
  const { session, held, hold } = await levelThree(t)
  const { rt } = session
  hold()
  rt.context.shadowVirtualEnable = false
  session.backend.render(cameraAt(0.12, 5))
  await turn()
  assert.notEqual(rt.lights.vsm, held, 'the virtual set not kept')
  assert.equal(rt.lights.vsm?.res.layout.classic, true, 'a classic set made')
})
