// The sampled lighting is a module, off by default, its setting `sampledLights` the page's word on
// it: a world that says nothing fetches nothing and draws as it always did, its lights walked;
// switched on, the next image wants its code, the family is asked, its passes are drawn and the lit
// pass leaves its local lights to it; switched off, the session gives back all it held of it — no
// resource of it left alive once the image that may name them is submitted — and the lights are
// walked again; an editor's word holds over the page's. Its life is a slot module's
// (`createSlotLife`), its turns told as a world tells its open session (`worldSlotLivesOf`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { SAMPLED_LIGHTS_MODULE } from '../../../../sdk-core/src/modules/sampledLights/descriptor.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createWorldSettings } from '../../session/world/settings.ts'
import { heldDirectLightResources } from '../../frame/prepare/contractLight.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { draw, litSession, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { loadSampledLightsCode } from './kit.fixture.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { followSettingWord } from '../../session/world/settingWord.ts'
import { createSampledLightsGate } from './world/engine.ts'
import { settingsWritten } from '../../../../sdk-core/src/contracts/settingRules.ts'

/** Whether a resource the device made is the sampled lighting's, by its label. */
const sampledLabel = (label: string | undefined) =>
  !!label && (label.includes('sampled') || label.includes('previous light ranks'))

/** A world's modules and settings over one lit session, its gate on it, the family served by the test
 *  behind its gate: the session's give-back as the module's stop hands it, and what is held. */
function sampledWorld(t: TestContext) {
  const served = servedFamily('sampledLights', loadSampledLightsCode)
  const gate = createSampledLightsGate()
  const session = litSession({ sampledLightsDirectional: true, sampledLightsGate: gate })
  const released: boolean[] = []
  // As the world tells its open session a turn (`worldSlotLivesOf`): on, its views drawn again; off,
  // what the session holds given back.
  const life = createSlotLife(gate, (on) => {
    if (on) session.backend.passSlotStarted()
    else released.push(session.backend.releasePassSlot('sampledLights'))
  })
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { sampledLights: life },
  })
  const settings = createWorldSettings()
  followSettingWord(settings, modules.page, 'sampledLights')
  t.after(() => {
    modules.dispose()
    session.close()
    served.restore()
  })
  const { gpu } = session
  return {
    served,
    gate,
    session,
    released,
    modules,
    settings,
    passes: () => gpu.commands.filter((command) => command.includes('Trillion3D sampled')).length,
    /** The sampled lighting's buffers and textures made and not destroyed. */
    alive: () =>
      [...gpu.buffers, ...gpu.textures].filter(
        (made) => sampledLabel(made.label) && !gpu.destroyed.includes(made),
      ).length,
    draw: (count: number) => draw(session.backend, count),
  }
}

test('the sampled lights module is off by default and has no parts', () => {
  assert.deepEqual(
    [SAMPLED_LIGHTS_MODULE.name, SAMPLED_LIGHTS_MODULE.enabledByDefault],
    ['sampledLights', false],
  )
  assert.deepEqual([SAMPLED_LIGHTS_MODULE.requires, SAMPLED_LIGHTS_MODULE.parts], [[], []])
})

test('no word: nothing fetched, nothing drawn, the lights walked', async (t) => {
  const world = sampledWorld(t)
  const { enabled, by } = world.modules.page.state('sampledLights')
  assert.deepEqual([enabled, by, world.gate.drawn], [false, 'default', false])
  world.served.open()
  await world.session.backend.prepare()
  await world.draw(3)
  assert.equal(world.served.tries(), 0, 'its family never asked')
  assert.deepEqual([world.passes(), world.alive()], [0, 0])
  assert.equal(heldDirectLightResources().sampled, false)
})

test('on: its family asked, its passes drawn, the local lights left to it; off: all given back, the lights walked', async (t) => {
  const world = sampledWorld(t)
  world.served.open()
  await world.session.backend.prepare()
  world.settings.set('sampledLights', true, 'page')
  assert.deepEqual(
    [world.modules.page.state('sampledLights').by, world.gate.drawn],
    ['page', true],
    "the setting is the page's word",
  )
  await world.draw(4)
  assert.ok(world.served.tries() > 0, 'its family asked')
  assert.ok(world.passes() > 0, 'its passes drawn')
  assert.ok(world.alive() > 0, 'its targets and histories held')
  assert.equal(heldDirectLightResources().sampled, true, "the lit pass's cut on")
  world.modules.page.set('sampledLights', false)
  assert.deepEqual(world.released, [true], 'given back once, through the open session')
  destroyRetired(world.session.gpu.device)
  const passes = world.passes()
  await world.draw(2)
  assert.equal(world.alive(), 0, 'nothing of it left alive')
  assert.equal(world.passes(), passes, 'nothing drawn')
  assert.equal(heldDirectLightResources().sampled, false, "the lit pass's cut off")
})

test("an editor's off holds over the page's setting; cleared, the page's word holds again", async (t) => {
  const world = sampledWorld(t)
  world.settings.set('sampledLights', true, 'page')
  world.modules.page.editor.set('sampledLights', false)
  assert.deepEqual(
    [world.modules.page.state('sampledLights').by, world.gate.drawn],
    ['editor', false],
  )
  world.modules.page.editor.clear('sampledLights')
  assert.deepEqual([world.modules.page.state('sampledLights').by, world.gate.drawn], ['page', true])
})

test('the lights off (`directLights`): none of its passes drawn while it runs; on again, drawn', async (t) => {
  const world = sampledWorld(t)
  world.served.open()
  await world.session.backend.prepare()
  world.settings.set('sampledLights', true, 'page')
  await world.draw(4)
  assert.ok(world.passes() > 0, 'its passes drawn')
  const context = world.session.rt.context as { directLights?: boolean }
  // Written as a session's writer writes it (`settingsWritten`): a rest read again.
  context.directLights = false
  settingsWritten(context)
  await world.draw(1)
  const off = world.passes()
  await world.draw(3)
  assert.equal(world.passes(), off, 'the lights off: nothing drawn')
  context.directLights = true
  settingsWritten(context)
  await world.draw(3)
  assert.ok(world.passes() > off, 'on again: drawn')
})

test("the lights turned: the image of the turn measures the lights' power as all its readers see them", async (t) => {
  const world = sampledWorld(t)
  world.served.open()
  await world.session.backend.prepare()
  world.settings.set('sampledLights', true, 'page')
  await world.draw(4)
  const { gpu } = world.session
  const measured = () =>
    gpu.commands.filter((command) => command === 'compute Trillion3D sampled light power').length
  assert.ok(measured() > 0, 'measured while on')
  const context = world.session.rt.context as { directLights?: boolean }
  const turn = async (on: boolean) => {
    context.directLights = on
    settingsWritten(context)
    const before = measured()
    await world.draw(1)
    return measured() - before
  }
  assert.equal(await turn(false), 0, 'turned off: the image measures none')
  await world.draw(2)
  assert.equal(await turn(true), 1, 'turned on: the image measures them, before its lights sample')
})
