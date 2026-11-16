// The automatic exposure is a module, on by default, a switch over the scene's exposure and the
// `exposureMethod` setting: a world that says nothing measures its image and adapts its exposure as
// it always did, and a number or the manual method still hold the exposure while the module runs.
// Off, nothing is measured whatever they say: an automatic exposure is held as the manual method
// holds it, to the word, the row wants no image so its code is never asked, and no view holds a
// measure; the stop gives back what the session's views hold of it, through the retire list,
// destroyed at once outside a frame, the meter keeping the exposure buffer a held exposure writes;
// the start measures again. A session opened while the module is off is told so and measures none;
// one whose exposure the settings later ask measured fetches the code with no frame held.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { AUTO_EXPOSURE_MODULE } from '../../../../sdk-core/src/modules/autoExposure/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import { settingsWritten } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import {
  draw,
  litSession,
  preparationWaiting,
  servedFamily,
  turn,
} from '../../frame/slots/passSlot.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { EXPOSURE_AT } from '../../post/exposure/frame.ts'
import { EXPOSURE_BYTES, METER_LABEL } from '../../post/exposure/meterLayout.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { image, metersOf, readyDevice, viewOf } from '../../post/exposure/exposureFrame.fixture.ts'
import { AUTO_EXPOSURE_SLOT } from './engine.ts'
import { loadAutoExposureCode } from './kit.fixture.ts'
import { createAutoExposureGate } from './world/engine.ts'

type Session = ReturnType<typeof litSession>
/** A buffer or a texture the device made, as its label and size tell it. */
type Made = { label?: string; size?: unknown }

/** Whether a resource the device made is one a view's measure holds, by its label: the measure's
 *  buffers and the readback's staging buffers (`Trillion3D exposure …`), the basic method's image
 *  and the mask's texture (`Trillion3D exposure`); not the meter's exposure buffer, which a held
 *  exposure writes and the composition copies from. */
const measureHeld = ({ label, size }: Made) =>
  !!label?.startsWith('Trillion3D exposure') && !(label === METER_LABEL && size === EXPOSURE_BYTES)

/** The resources of `gpu`, made and not destroyed, that `kept` says. */
const aliveOf = (
  gpu: { buffers: readonly Made[]; textures: readonly Made[]; destroyed: readonly object[] },
  kept: (made: Made) => boolean,
) => [...gpu.buffers, ...gpu.textures].filter((made) => kept(made) && !gpu.destroyed.includes(made))

/** The measure's resources `session`'s device holds. */
const alive = ({ gpu }: Session) => aliveOf(gpu, measureHeld).length

/** The meter's exposure buffers `session`'s device holds. */
const exposureBuffers = ({ gpu }: Session) =>
  aliveOf(gpu, ({ label, size }) => label === METER_LABEL && size === EXPOSURE_BYTES).length

/** The measure's compute passes `session` recorded: one a measured image. */
const measures = ({ gpu }: Session) =>
  gpu.commands.filter((command) => command === 'compute Trillion3D exposure').length

/** The lit quad opened with `context` under a world's gate on its exposure, its modules over the
 *  automatic exposure's life (`createSlotLife`) told as a world tells its open session — on, its
 *  views drawn again; off, what it holds given back —, the family served by the test, its gate
 *  open unless `closed`. */
function exposureWorld(t: TestContext, context: Partial<EngineContext> = {}, closed = false) {
  const served = servedFamily('autoExposure', loadAutoExposureCode)
  if (!closed) served.open()
  const gate = createAutoExposureGate()
  const released: boolean[] = []
  let session: Session | undefined
  const life = createSlotLife(gate, (on) => {
    if (on) session?.backend.passSlotStarted()
    else if (session) released.push(session.backend.releasePassSlot('autoExposure'))
  })
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { autoExposure: life },
  })
  t.after(async () => {
    modules.dispose()
    await session?.close()
    served.restore()
  })
  /** The session the world opens now, told it opened (`WorldModules.opened`). */
  const open = () => {
    const opened = (session = litSession({ ...context, autoExposureGate: gate }))
    modules.opened()
    return opened
  }
  return { served, gate, released, modules, open }
}

test('the automatic exposure module is on by default, with no part; the exposure settings are no module’s', () => {
  const { name, enabledByDefault, requires, parts } = AUTO_EXPOSURE_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['autoExposure', true, [], []])
  assert.equal(MODULE_SETTING_FAMILIES.exposure, undefined)
})

test('its word turns its world’s gate and tells the world; a session opened while off is told too', (t) => {
  const gate = createAutoExposureGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { autoExposure: life },
  })
  t.after(() => modules.dispose())
  const { enabled, by } = modules.page.state('autoExposure')
  assert.deepEqual([enabled, by, gate.drawn, told], [true, 'default', true, []])
  modules.opened()
  modules.page.set('autoExposure', false)
  modules.opened()
  assert.deepEqual([gate.drawn, told], [false, [false, false]])
  modules.page.set('autoExposure', true)
  assert.deepEqual([gate.drawn, told], [true, [false, false, true]])
})

test('off, an automatic exposure is held as the manual method holds it, to the word, and nothing is measured', async () => {
  const gate = createAutoExposureGate()
  const turned = await readyDevice()
  const off = viewOf(turned.device, { settings: { autoExposureGate: gate } })
  assert.equal(AUTO_EXPOSURE_SLOT.wanted(off), true, 'on: the row wants the measure')
  gate.drawn = false
  assert.equal(AUTO_EXPOSURE_SLOT.wanted(off), false, 'off: the row wants no image')
  const manual = await readyDevice()
  const held = viewOf(manual.device, { settings: { exposureMethod: 'manual' } })
  assert.equal(AUTO_EXPOSURE_SLOT.wanted(held), false, 'the manual method: none either')
  // What an image fixed, read as it was drawn: the held exposure is one record, rewritten by each.
  const shownBy = (pre: ReturnType<typeof image>) => [
    !!pre.held,
    pre.exposure,
    pre.now,
    pre.shown,
    pre.held?.grey,
  ]
  const offShown = shownBy(image(off, turned.device, 0))
  assert.equal(offShown[0], true, 'off: the exposure held')
  assert.deepEqual(
    offShown,
    shownBy(image(held, manual.device, 0)),
    'the manual method’s exposure, pre-exposure, scale and grey',
  )
  assert.deepEqual(
    [...metersOf(turned.buffers).exposure()],
    [...metersOf(manual.buffers).exposure()],
    'the exposure buffer holds the same words',
  )
  const scaleOf = ({ buffers }: { buffers: { size: number; data: Uint8Array }[] }) => {
    const view = buffers.find(({ size }) => size === 1024)!
    return new Float32Array(view.data.buffer, view.data.byteOffset + EXPOSURE_AT, 1)[0]
  }
  assert.equal(scaleOf(turned), scaleOf(manual), 'the composition shows the same scale')
  assert.equal(aliveOf(turned, measureHeld).length, 0, 'no measure made')
})

test('the row wants the measure of a view that may meter it: none of a raw view, nor of the unlit view a host asks', async () => {
  const { device } = await readyDevice()
  const rt = viewOf(device)
  assert.equal(AUTO_EXPOSURE_SLOT.wanted(rt), true, 'a lit view')
  Object.assign(rt.run, { diagnostic: 'clusters' })
  assert.equal(AUTO_EXPOSURE_SLOT.wanted(rt), false, 'a raw view: never metered')
  Object.assign(rt.run, { diagnostic: 'beauty' })
  Object.assign(rt.lights.store, { unlitAsked: true })
  assert.equal(AUTO_EXPOSURE_SLOT.wanted(rt), false, 'the unlit view the host asked')
  Object.assign(rt.lights.store, { unlitAsked: false })
  assert.equal(AUTO_EXPOSURE_SLOT.wanted(rt), true, 'the same view lit again')
})

test('the preparation of a world whose exposure is measured waits for the code, and its first image measures', async (t) => {
  const world = exposureWorld(t, {}, true)
  const session = world.open()
  const { preparing } = await preparationWaiting(session, 'autoExposure code')
  world.served.open()
  await preparing
  // The first image alone, read as it is encoded: a flush after it may draw the view again as it
  // settles (`settlePose`), each of those images measured too.
  session.backend.render(cameraAt(0, 5))
  assert.equal(measures(session), 1, 'the first image measured')
  assert.equal(preExposureOf(session.rt).held, undefined, 'its exposure the measure’s')
  await session.backend.flush()
})

test('on: measured; off: all its views hold given back, none measured, the exposure held; on again: measured', async (t) => {
  const world = exposureWorld(t)
  const session = world.open()
  await session.backend.prepare()
  await draw(session.backend, 3)
  assert.ok(measures(session) > 0, 'measured')
  assert.ok(alive(session) > 0, 'its measure held')
  world.modules.page.set('autoExposure', false)
  assert.deepEqual(world.released, [true], 'given back once, through the open session')
  // Retired, and destroyed at once by the runner outside any frame (`releasePassSlot`).
  assert.equal(alive(session), 0, 'all given back')
  assert.equal(exposureBuffers(session), 1, 'the meter keeps its exposure buffer')
  const measured = measures(session)
  await draw(session.backend, 2)
  assert.equal(measures(session), measured, 'off: nothing measured')
  assert.equal(alive(session), 0, 'off: nothing made again')
  assert.ok(preExposureOf(session.rt).held, 'off: the exposure held')
  world.modules.page.set('autoExposure', true)
  await draw(session.backend, 3)
  assert.ok(measures(session) > measured, 'back on: measured again')
  assert.equal(preExposureOf(session.rt).held, undefined, 'back on: the measure’s')
})

test('a session opened after the stop is told so, asks no code and measures nothing from its first image', async (t) => {
  const world = exposureWorld(t)
  world.modules.page.set('autoExposure', false)
  const session = world.open()
  assert.deepEqual(world.released, [false], 'told as it opened, holding nothing yet')
  await session.backend.prepare()
  await draw(session.backend, 3)
  assert.equal(world.served.asked(), 0, 'its family never asked')
  assert.deepEqual([measures(session), alive(session)], [0, 0])
  assert.ok(preExposureOf(session.rt).held, 'its exposure held from the first image')
})

test('the module on, the manual method set: nothing asked nor measured; the setting turned back, measured with no frame held', async (t) => {
  // The session's settings are what the world's registry resolved from every layer.
  const world = exposureWorld(t, { exposureMethod: 'manual' } as Partial<EngineContext>)
  const session = world.open()
  assert.equal(world.gate.drawn, true, 'the module runs')
  await session.backend.prepare()
  await draw(session.backend, 3)
  assert.equal(world.served.asked(), 0, 'its family never asked')
  assert.deepEqual([measures(session), alive(session)], [0, 0])
  // The setting written back to the histogram, as the world's registry writes a session's context.
  Object.assign(session.rt.context, { exposureMethod: 'histogram' })
  settingsWritten(session.rt.context)
  // Images a turn apart, so the code the setting now asks lands and its programs compile: each
  // one drawn as it is rendered, at the exposure the CPU knows until the measure is ready — the
  // flush after it may draw the view again as the code and its programs land, which no frame
  // waited for.
  for (let image = 0; image < 50 && measures(session) === 0; image++) {
    const drawn = session.drawnImages()
    session.backend.render(cameraAt(image * 0.02, 5))
    assert.equal(session.drawnImages(), drawn + 1, 'no frame held for the code nor its programs')
    await session.backend.flush()
    await turn()
  }
  assert.ok(measures(session) > 0, 'the setting back: its code asked, the image measured')
})
