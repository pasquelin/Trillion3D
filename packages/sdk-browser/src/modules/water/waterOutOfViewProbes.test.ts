// The probes of the translucent light volume while its water is out of view, view by view: kept while a view that shows it stands on them,
// given back once none does or the light moved greatly, and taken anew within the budget of an image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MEMBERS, SUN } from '../../frame/restGridScenes.fixture.ts'
import { BOUNCE_PASS, TRANSLUCENT_BOUNCE_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { addWebgpuView, renderWebgpuView } from '../../frame/backend/state/persistentView.ts'
import { releaseWebgpuView } from '../../frame/backend/state/viewSwitch.ts'
import { unsettledMask } from '../../frame/loop/unsettled.ts'
import { POOL_COST } from '../../lighting/bounce/pool/poolLayout.ts'
import { translucentBounceSettings } from '../../lighting/translucentBounce/settings.ts'
import {
  AWAY,
  FRONT,
  commandsUnder,
  eye,
  giveBackRooms,
  givenBack,
  over,
  write,
  type Session,
} from './waterOutOfView.fixture.ts'

const { water } = MEMBERS
/** A small view beside the main one. */
const beside = async ({ rt }: Session) =>
  (await addWebgpuView(rt, { rect: { x: 0, y: 0, width: 16, height: 8 } })).view
/** More images than a probe nothing reads is kept. */
const LONG = 12

test('a view turned from the water rests alone: the one beside it that shows the water waits for its probes, and keeps them', async () => {
  await over([water], FRONT, async (session) => {
    const { rt } = session,
      settled = unsettledMask(rt, rt.run.frame),
      given = givenBack(session)
    // More views at rest between two images of this one than the images a probe nothing reads is kept.
    const sides: Awaited<ReturnType<typeof beside>>[] = []
    for (let k = 0; k < 9; k++) sides.push(await beside(session))
    const around = () => sides.forEach((side) => renderWebgpuView(rt, side, eye(AWAY), 0))
    for (let k = 0; k < 3; k++) {
      around()
      await commandsUnder(session, FRONT)
    }
    assert.equal(given.times, 0, 'worked by this view, they are given back by none')
    around()
    rt.bounce.translucency!.probes!.workingFor = () => true
    assert.notEqual(unsettledMask(rt, rt.run.frame), settled, 'its series is waited for')
  })
})

test('a great change of the light while the volume rests is not lost: its probes are given back, however short the rest', async () => {
  await over([water], FRONT, async (session) => {
    const { rt } = session,
      given = givenBack(session)
    await commandsUnder(session, AWAY)
    await commandsUnder(session, FRONT)
    assert.equal(given.times, 0, 'a rest of an image gives none back')
    await commandsUnder(session, AWAY)
    rt.lights.store.set(SUN.id, { intensity: 100 })
    await commandsUnder(session, AWAY)
    await commandsUnder(session, FRONT)
    assert.equal(given.times, 1)
  })
})

test('sharing the world’s probes, the volume marks its own in the very image it starts again in', async () => {
  await over(
    [water],
    AWAY,
    async (session) => {
      const held = session.rt.gpu.translucentBounce!,
        [marker] = held.markers,
        { mark } = marker!
      let marked = 0
      Object.assign(marker!, {
        mark: (...pass: Parameters<typeof mark>) => (marked++, mark(...pass)),
      })
      assert.equal(session.rt.bounce.translucency?.probes, undefined, 'none of its own')
      await commandsUnder(session, AWAY)
      assert.equal(marked, 0, 'at rest')
      const first = await commandsUnder(session, FRONT)
      assert.equal(marked, 1)
      assert.ok(held.published.volume, 'and is made of them')
      const at = (label: string) => first.findIndex((command) => command.endsWith(` ${label}`))
      assert.ok(at(BOUNCE_PASS) >= 0 && at(BOUNCE_PASS) < at(TRANSLUCENT_BOUNCE_PASS), 'after them')
    },
    { translucentBounceShareProbeCacheWithOpaque: true },
  )
})

/** A second view drawn over the water while the first looks away, and the count of what is given back. */
async function besideOverWater(session: Session) {
  const side = await beside(session)
  for (let k = 0; k < 3; k++) {
    renderWebgpuView(session.rt, side, eye(FRONT), 0)
    await commandsUnder(session, AWAY)
  }
  return { side, given: givenBack(session) }
}

test('a view that stands over the water keeps its probes, however long another looks elsewhere, until it is let go', async () => {
  await over([water], AWAY, async (session) => {
    const { rt } = session,
      { side, given } = await besideOverWater(session)
    for (let k = 0; k < LONG; k++) await commandsUnder(session, AWAY)
    await commandsUnder(session, FRONT)
    assert.equal(given.times, 0, 'it stood on them')
    renderWebgpuView(rt, side, eye(FRONT), 0)
    rt.views.persistent.splice(rt.views.persistent.indexOf(side), 1)
    releaseWebgpuView(rt, side)
    for (let k = 0; k < LONG; k++) await commandsUnder(session, AWAY)
    await commandsUnder(session, FRONT)
    assert.equal(given.times, 1)
  })
})

test('a view drawn once stands on its probes until the light moves, by however small a step', async () => {
  await over([water], AWAY, async (session) => {
    const { rt } = session,
      { given } = await besideOverWater(session)
    for (let k = 1; k <= LONG; k++) {
      rt.lights.store.set(SUN.id, { intensity: SUN.intensity! * 1.2 ** k })
      await commandsUnder(session, AWAY)
    }
    await commandsUnder(session, FRONT)
    assert.equal(given.times, 1)
  })
})

/** The cost an image of the volume's own probes may spend. */
const budgetOf = ({ rt }: Session) =>
  translucentBounceSettings(rt).translucentBounceProbeCacheNumProbesToTraceBudget * POOL_COST.normal
/** The budgets of the passes that give every probe back, in the image `turn` shows. */
async function roomsUnder(session: Session, turn: number) {
  const rooms = giveBackRooms(session),
    from = rooms.length
  await commandsUnder(session, turn)
  return rooms.slice(from)
}

test('the first look at a water never shown takes its probes within the budget', async () => {
  await over([water], AWAY, async (session) => {
    const made = !!session.rt.bounce.translucency!.probes!.cache.views
    assert.deepEqual(await roomsUnder(session, FRONT), [budgetOf(session)])
    assert.ok(made, 'its maps made ahead')
    assert.deepEqual(await roomsUnder(session, FRONT), [])
  })
})

test('the exposure the light is kept under moved during a rest: the return makes the maps again within the budget, long or short', async () => {
  await over([water], FRONT, async (session) => {
    for (const [images, exposure] of [
      [2, 0.25],
      [LONG, 0.5],
    ] as const) {
      await commandsUnder(session, AWAY)
      write(session, { storedLightExposure: exposure })
      for (let k = 1; k < images; k++) await commandsUnder(session, AWAY)
      assert.deepEqual(await roomsUnder(session, FRONT), [budgetOf(session)], `${images} images`)
      // The parameters are written where they move: an image that gives none back stands between two returns.
      assert.deepEqual(await roomsUnder(session, FRONT), [])
    }
  })
})

test('a full update forced every image is one in the image of a return too', async () => {
  await over([water], FRONT, async (session) => {
    await commandsUnder(session, AWAY)
    write(session, { viewProbeCacheForceFullUpdate: true })
    await commandsUnder(session, AWAY)
    // The world's pool, told the view turned, and the volume's.
    assert.deepEqual(await roomsUnder(session, FRONT), [0xffffffff, 0xffffffff])
  })
})

test('a world opened over the water traces its first probes at no budget', async () => {
  await over([water], FRONT, async (session) => {
    const rooms = giveBackRooms(session)
    assert.ok(rooms.length > 0)
    assert.ok(rooms.every((room) => room === 0xffffffff))
  })
})

test('a great change of the light in an image that does not want the volume is not lost', async () => {
  await over([water], FRONT, async (session) => {
    const { rt } = session
    write(session, { translucentBounce: false })
    rt.lights.store.set(SUN.id, { intensity: 100 })
    await commandsUnder(session, FRONT)
    write(session, { translucentBounce: true })
    assert.deepEqual(await roomsUnder(session, FRONT), [0xffffffff], 'a full update')
  })
})
