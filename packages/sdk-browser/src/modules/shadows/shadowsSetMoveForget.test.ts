// A move of the shadows' set held (`setMoveHeld`) forgotten where the set has no use for it — the
// module stopped, no light casting (`planNoShadows`) —: the next set's programs landing after it
// land nothing and tell nothing. And the set held for a move, short of the maps of a light added
// meanwhile, grown in place and still drawn.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { turn } from '../../frame/slots/passSlot.fixture.ts'
import { SUN } from '../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import type { SceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { setMoveOf } from '../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import { grantEnginePagedShadow } from './pagedShadow/frame/pagedShadowGrant.ts'
import { heard, shadowed, type Session } from './shadowedWorld.fixture.ts'
import { heldImages, landed, landings, levelThree, MOVED } from './shadowsSetMove.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** The scene's lights of `session`. */
const sceneLightsOf = ({ rt }: Session) => rt.context.sceneLights as SceneLightStore

/** A move of the set held over two images, then `forget`, what makes the set forget it: how many of
 *  the next set's programs, landed then and some turns given to their landing, tell the frame gate. */
async function landingsAfter(
  t: TestContext,
  forget: (three: Awaited<ReturnType<typeof levelThree>>) => void | Promise<void>,
) {
  const three = await levelThree(t)
  const { session, held, hold, land } = three
  hold()
  Object.assign(session.rt.context, MOVED)
  await heldImages(session, held, 2)
  await forget(three)
  const causes = heard(session)
  land()
  await turns(20)
  return landings(causes)
}

test("the module stopped during a move: the next set's programs land nothing after it", async (t) => {
  const told = await landingsAfter(t, ({ world, session }) => {
    world.modules.page.set('shadows', false)
    assert.equal(session.rt.lights.pagedShadow, undefined, 'the set given back')
  })
  assert.equal(told, 0, 'the forgotten move tells nothing')
})

test("no light casting during a move: it is forgotten, the next set's programs land nothing", async (t) => {
  const told = await landingsAfter(t, async ({ session }) => {
    sceneLightsOf(session).add({ ...SUN, id: 'moon', castsShadow: false })
    sceneLightsOf(session).remove('sun')
    session.backend.render(cameraAt(0.2, 5))
    await turn()
    assert.equal(shadowed(session), false, 'no light casts')
  })
  assert.equal(told, 0, 'the forgotten move tells nothing')
})

test('a light added during a move: the set held, short of its maps, is grown in place and still drawn', async (t) => {
  const { session, held, hold } = await levelThree(t)
  hold()
  Object.assign(session.rt.context, MOVED)
  await heldImages(session, held, 1)
  const sunMaps = held.sunMaps
  sceneLightsOf(session).add({ ...SUN, id: 'sun2', direction: [0.3, -1, 0] })
  session.backend.render(cameraAt(0.2, 5))
  await turn()
  assert.equal(session.rt.lights.pagedShadow, held, 'the set held stays')
  assert.ok(held.sunMaps > sunMaps, "grown to the second sun's maps")
  assert.equal(shadowed(session), true, 'and drawn')
})

test("a move whose settings take more of the sun's maps: the set held stays sized for the settings it is planned with", async (t) => {
  const { session, held, hold, land } = await levelThree(t)
  const { rt } = session
  const sunMaps = held.sunMaps,
    tables = held.res.layout.fullMapCapacity
  hold()
  // The sun's clipmap at levels 3 to 26: more maps than the set held was made for.
  Object.assign(rt.context, MOVED, { shadowClipmapLastLevel: 26 })
  const causes = heard(session)
  await heldImages(session, held, 2)
  assert.equal(held.sunMaps, sunMaps, "not grown for the new settings' maps")
  assert.equal(held.res.layout.fullMapCapacity, tables)
  await landed(session, land, causes)
  assert.equal(
    rt.lights.pagedShadowLights?.plan[0]?.sunLevels,
    24,
    "the next set takes the sun's 24 levels",
  )
  assert.equal(shadowed(session), true)
})

test('a set granted during a move (its maps past the tables) is asked what the held one was: the move holds it, every image shadowed', async (t) => {
  const { session, held, hold } = await levelThree(t)
  const { rt } = session
  hold()
  Object.assign(rt.context, MOVED)
  await heldImages(session, held, 1)
  // As an overflow of the frame's maps grants it (`handleMapOverflow`).
  const list = rt.lights.pagedShadowLights!.plan
  const granted = grantEnginePagedShadow(
    rt,
    rt.gpu.device!,
    list,
    2 * held.res.layout.fullMapCapacity,
  )
  assert.ok(granted && granted !== held, 'granted in its place')
  assert.equal(
    granted.res.layout.occlusion,
    true,
    "the held set's flags, whose programs are compiled",
  )
  assert.equal(granted.poolAsked, held.poolAsked, 'at the pool it asked')
  assert.equal(setMoveOf(rt.lights)?.from, granted, 'the move holds it')
  await heldImages(session, granted, 2)
})
