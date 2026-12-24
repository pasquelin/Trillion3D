// What an image encodes with a water out of view, whole: command for command that of the scene without water, whoever's the pass is —
// the transparents' order, their mark, the translucent light volume and its probe cache —, and that of a pane alone where a pane stands
// beside it. The volume starts again before the water shows, or whole in the image a faster turn shows it in.
import test from 'node:test'
import assert from 'node:assert/strict'
import { servedFamily, servedRun } from '../../frame/slots/passSlot.fixture.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { itemNode } from '../../blend/items.ts'
import { camera, flushedImage } from '../../frame/backend/testScenes.fixture.ts'
import { gridModuleSession } from '../../frame/restGridModuleSession.fixture.ts'
import { MEMBERS, SUN } from '../../frame/restGridScenes.fixture.ts'
import {
  BLEND_ORDER_PASS,
  BOUNCE_PASS,
  TRANSLUCENT_BOUNCE_PASS,
  WATER_PASS,
} from '../../diagnostic/time/stage/passLabels.ts'
import { addWebgpuView, renderWebgpuView } from '../../frame/backend/state/persistentView.ts'
import { unsettledMask } from '../../frame/loop/unsettled.ts'
import { translucentBounceSettings, wanted } from '../../lighting/translucentBounce/settings.ts'
import { volumeRests } from '../bounce/kit.fixture.ts'
import { loadWaterCode } from './kit.fixture.ts'

type Session = ReturnType<typeof gridModuleSession>
const { water, pane, floor, caster } = MEMBERS

/** The front camera turned by `turn` radians. */
function eye(turn: number) {
  const seen = camera()
  seen.rotation.y = turn
  seen.updateMatrixWorld()
  return seen
}
/** The water in the image; past its edge, and within the cells the volume starts again in; behind the camera. */
const FRONT = 0,
  ASIDE = Math.PI / 2,
  AWAY = Math.PI

/** The commands one image under a camera turned by `turn` encodes, in order. */
async function commandsUnder({ backend, gpu }: Session, turn: number) {
  const from = gpu.commands.length
  await flushedImage(backend, eye(turn))
  return gpu.commands.slice(from)
}
/** Whether the volume is worked this image: wanted, and not at rest. */
const worksVolume = (rt: Session['rt']) => {
  const settings = translucentBounceSettings(rt)
  return wanted(rt, settings) && !volumeRests(rt, settings)
}
const times = (commands: readonly string[], label: string) =>
  commands.filter((command) => command.endsWith(` ${label}`)).length

/** The maps under which the volumetric translucent shadows are cast. */
const CLASSIC = { shadowVirtualEnable: false, translucentObjectShadows: true }

/** Whether a command is a pass of the water, of the transparents or of their light: the opaque ones follow the camera's jump. */
const OF_LAYERS = (command: string) => /water|transparent|transluc|blend|bounce/.test(command)

/** Runs `use` over the grid's floor and caster with `members`, the bounce on, drawn under `turn` until all it asks has landed. */
async function over(
  members: readonly (typeof water | typeof pane)[],
  turn: number,
  use: (session: Session) => Promise<void>,
  context: Parameters<typeof gridModuleSession>[2] = {},
) {
  const served = servedFamily('water', loadWaterCode)
  served.open()
  const session = gridModuleSession(
    [floor(), caster(), ...members.map((member) => member())],
    {},
    { bounce: true, ...context },
  )
  Object.assign(session.gpu.device.limits, {
    maxStorageBufferBindingSize: 1 << 30,
    maxBufferSize: 1 << 30,
  })
  await servedRun(served, session, async () => {
    await session.backend.prepare()
    for (let k = 0; k < 30; k++) await commandsUnder(session, turn)
    await use(session)
  })
}
/** The commands of an image of `members`, the camera turned away since the start. */
async function awayFrom(members: Parameters<typeof over>[0]) {
  let commands: string[] = []
  await over(members, AWAY, async (session) => void (commands = await commandsUnder(session, AWAY)))
  return commands
}

test('behind the camera, the water has the image encode what it does without water, command for command', async () => {
  const without = await awayFrom([])
  assert.equal(times(without, BOUNCE_PASS), 1, 'the bounce lights the scene')
  assert.equal(times(without, TRANSLUCENT_BOUNCE_PASS), 0)
  assert.deepEqual(await awayFrom([water]), without)
})

test('a pane beside the water out of view keeps every pass of its own', async () => {
  const alone = await awayFrom([pane])
  assert.equal(times(alone, TRANSLUCENT_BOUNCE_PASS), 1)
  assert.equal(times(alone, BLEND_ORDER_PASS), 1)
  assert.ok(times(alone, BOUNCE_PASS) > 1, 'the volume’s own probe cache')
  assert.deepEqual(await awayFrom([water, pane]), alone)
})

test('seen first after a rest, the water finds the volume: its probes marked and traced all, its light made in that image', async () => {
  await over([water], AWAY, async (session) => {
    const { rt } = session,
      volume = rt.gpu.translucentBounce!,
      cache = rt.bounce.translucency!
    assert.ok(volume.resources && cache.probes, 'made while the water was never seen')
    assert.equal(volume.published.volume, undefined)
    const given = givenBack(session)
    const first = await commandsUnder(session, FRONT)
    assert.equal(times(first, WATER_PASS), 1)
    assert.equal(times(first, TRANSLUCENT_BOUNCE_PASS), 1)
    assert.ok(volume.published.volume, 'read by the water')
    assert.equal(given.times, 1, 'each taken anew')
    assert.equal(volume.frames, 1)
    for (let k = 0; k < 10; k++) await commandsUnder(session, FRONT)
    const after = await commandsUnder(session, FRONT)
    assert.deepEqual(
      first.filter(OF_LAYERS),
      after.filter(OF_LAYERS),
      'every pass of the images after',
    )
    await commandsUnder(session, AWAY)
    await commandsUnder(session, FRONT)
    assert.equal(given.times, 1, 'a rest of an image keeps its probes')
  })
})

test('past the edge of the image and near it, the volume is made ahead of the water', async () => {
  await over([water], AWAY, async (session) => {
    const aside = await commandsUnder(session, ASIDE)
    assert.equal(times(aside, WATER_PASS), 0, 'out of view')
    assert.equal(times(aside, BLEND_ORDER_PASS), 0)
    assert.equal(times(aside, TRANSLUCENT_BOUNCE_PASS), 1)
  })
})

test('what else reads the volume keeps it made, the water behind the camera: the fog, a density volume', async () => {
  await over([water], AWAY, async (session) => {
    const { rt } = session,
      made = () => worksVolume(rt)
    assert.equal(made(), false)
    Object.assign(rt.context, { sceneDensityVolumes: { count: 1 } })
    assert.equal(made(), true, 'a density volume')
    Object.assign(rt.context, { sceneDensityVolumes: { count: 0 } })
    Object.defineProperty(rt.lights.store, 'environment', {
      configurable: true,
      value: { fog: { volumetric: {} } },
    })
    assert.equal(made(), true, 'the fog')
    Reflect.deleteProperty(rt.lights.store, 'environment')
  })
})

test('a still view of a resting volume waits for no probe of it', async () => {
  await over([water], AWAY, async ({ rt }) => {
    const { probes } = rt.bounce.translucency!,
      at = rt.run.frame,
      still = unsettledMask(rt, at)
    Object.defineProperty(probes, 'working', { get: () => true })
    assert.equal(unsettledMask(rt, at), still)
    rt.gpu.translucentBounce!.rest.images = 0
    assert.notEqual(unsettledMask(rt, at), still, 'worked, it does')
  })
})

test('behind the camera, the water casts its shadow on: its clusters drawn from the sun, the shadow read back, and no other pass', async () => {
  const sceneLights = createSceneLightStore()
  sceneLights.add({ ...SUN, castTranslucentShadows: true })
  await over(
    [water],
    AWAY,
    async (session) => {
      const { rt, gpu } = session,
        bare = await commandsUnder(session, AWAY)
      assert.equal(times(bare, BLEND_ORDER_PASS), 0, 'it casts none yet')
      const node = itemNode(rt.blendState.blendGpu[0]!) as Object3D,
        from = gpu.commands.length
      node.castVolumetricTranslucentShadow = true
      for (let k = 0; k < 4; k++) await commandsUnder(session, AWAY)
      assert.equal(times(gpu.commands.slice(from), 'Trillion3D translucent object shadow depth'), 1)
      const casting = await commandsUnder(session, AWAY)
      assert.equal(times(casting, 'Trillion3D translucent object shadow sun'), 1)
      assert.equal(times(casting, WATER_PASS), 0)
      assert.equal(times(casting, TRANSLUCENT_BOUNCE_PASS), 0)
      assert.equal(times(casting, 'Trillion3D transparents'), 0)
    },
    // The classic maps, and an image wide enough for the shadow not to fade.
    { ...CLASSIC, sceneLights, viewport: [512, 512] },
  )
})

/** How many times the volume's own probes are given back whole from now on, whatever the budget they are traced again at. */
function givenBack({ rt }: Session) {
  const probes = rt.bounce.translucency!.probes! as unknown as Record<string, () => void>
  const count = { times: 0 }
  for (const name of ['discard', 'renew']) {
    const give = probes[name]
    if (give) probes[name] = () => (count.times++, give())
  }
  return count
}

test('a view turned from the water rests alone: the one beside it that shows the water waits for its probes, and keeps them', async () => {
  await over([water], FRONT, async (session) => {
    const { rt } = session,
      settled = unsettledMask(rt, rt.run.frame),
      given = givenBack(session)
    // More views at rest between two images of this one than the images a probe nothing reads is kept.
    const sides = []
    for (let k = 0; k < 9; k++)
      sides.push((await addWebgpuView(rt, { rect: { x: 0, y: 0, width: 16, height: 8 } })).view)
    const around = () => sides.forEach((side) => renderWebgpuView(rt, side, eye(AWAY), 0))
    for (let k = 0; k < 3; k++) {
      around()
      await commandsUnder(session, FRONT)
    }
    assert.equal(given.times, 0, 'worked by this view, they are given back by none')
    around()
    Object.defineProperty(rt.bounce.translucency!.probes, 'working', { get: () => true })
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
