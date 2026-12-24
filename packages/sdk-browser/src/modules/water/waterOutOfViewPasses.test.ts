// What an image encodes with a water out of view, whole: command for command that of the scene without water, whoever's the pass is —
// the transparents' order, their mark, the translucent light volume and its probe cache —, and that of a pane alone where a pane stands
// beside it. The volume starts again before the water shows, or whole in the image a faster turn shows it in.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { itemNode } from '../../blend/items.ts'
import { MEMBERS, SUN } from '../../frame/restGridScenes.fixture.ts'
import {
  BLEND_ORDER_PASS,
  BOUNCE_PASS,
  TRANSLUCENT_BOUNCE_PASS,
  WATER_PASS,
} from '../../diagnostic/time/stage/passLabels.ts'
import { unsettledMask } from '../../frame/loop/unsettled.ts'
import { translucentBounceSettings, wanted } from '../../lighting/translucentBounce/settings.ts'
import { volumeRests } from '../bounce/kit.fixture.ts'
import {
  AWAY,
  FRONT,
  ASIDE,
  commandsUnder,
  givenBack,
  over,
  times,
  type Session,
} from './waterOutOfView.fixture.ts'

const { water, pane } = MEMBERS

/** Whether the volume is worked this image: wanted, and not at rest. */
const worksVolume = (rt: Session['rt']) => {
  const settings = translucentBounceSettings(rt)
  return wanted(rt, settings) && !volumeRests(rt, settings)
}

/** The maps under which the volumetric translucent shadows are cast. */
const CLASSIC = { shadowVirtualEnable: false, translucentObjectShadows: true }

/** Whether a command is a pass of the water, of the transparents or of their light: the opaque ones follow the camera's jump. */
const OF_LAYERS = (command: string) => /water|transparent|transluc|blend|bounce/.test(command)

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
