// What an image encodes with a water out of view, whole: command for command that of the scene without water, whoever's the pass is —
// the transparents' order, their mark, the translucent light volume and its probe cache —, and that of a pane alone where a pane stands
// beside it. The volume starts again before the water shows, or whole in the image a faster turn shows it in.
import test from 'node:test'
import assert from 'node:assert/strict'
import { servedFamily, servedRun } from '../../frame/slots/passSlot.fixture.ts'
import { camera, flushedImage } from '../../frame/backend/testScenes.fixture.ts'
import { gridModuleSession } from '../../frame/restGridModuleSession.fixture.ts'
import { MEMBERS } from '../../frame/restGridScenes.fixture.ts'
import {
  BLEND_ORDER_PASS,
  BOUNCE_PASS,
  TRANSLUCENT_BOUNCE_PASS,
  WATER_PASS,
} from '../../diagnostic/time/stage/passLabels.ts'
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

/** Whether a command is a pass of the water, of the transparents or of their light: the opaque ones follow the camera's jump. */
const OF_LAYERS = (command: string) => /water|transparent|transluc|blend|bounce/.test(command)

/** Runs `use` over the grid's floor and caster with `members`, the bounce on, drawn under `turn` until all it asks has landed. */
async function over(
  members: readonly (typeof water | typeof pane)[],
  turn: number,
  use: (session: Session) => Promise<void>,
) {
  const served = servedFamily('water', loadWaterCode)
  served.open()
  const session = gridModuleSession(
    [floor(), caster(), ...members.map((member) => member())],
    {},
    { bounce: true },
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
    let discards = 0
    const { discard } = cache.probes
    cache.probes.discard = () => (discards++, discard())
    const first = await commandsUnder(session, FRONT)
    assert.equal(times(first, WATER_PASS), 1)
    assert.equal(times(first, TRANSLUCENT_BOUNCE_PASS), 1)
    assert.ok(volume.published.volume, 'read by the water')
    assert.equal(discards, 1, 'a full update')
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
    assert.equal(discards, 1, 'a rest of an image keeps its probes')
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
    rt.bounce.translucency!.rest = 0
    assert.notEqual(unsettledMask(rt, at), still, 'worked, it does')
  })
})
