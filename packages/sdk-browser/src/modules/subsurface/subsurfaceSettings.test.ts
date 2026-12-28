// The subsurface scattering's settings as an image reads them: ONE value for the lit program's
// switches, the transmittance distance and the passes. A view's first reading is the session's
// settings, never the defaults (a view made under settings that turn the scattering off draws its
// first image without it); and the settings are read again at the head of the lit image, ahead of
// every reader of them, so the image after a change lights the model and draws the passes by the
// same value — the sheet never lit without its albedo, nor with it twice.
import test from 'node:test'
import assert from 'node:assert/strict'
import { settingsWritten } from '../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { draw, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { subsurfaceTransmittanceDistance } from '../../lighting/subsurfaceProfile/viewProfiles.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { NO_GATE, pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { MODEL_SWITCH } from '../../materials/surface/pixelModel.ts'
import { subsurfaceSwitches } from './frame.ts'
import { loadSubsurfaceCode } from './kit.fixture.ts'
import { scatteredUntilDrawn, scatterings, sheetSession } from './subsurfaceSession.fixture.ts'

installGpuGlobals()
const { device } = fakeDevice()

/** A view no image read yet, whose surfaces carry the model, under the session's settings `context`. */
const freshView = (context: object) =>
  ({
    context,
    gpu: { surfaces: { hasSubsurface: true }, device, allocatedSize: [32, 32] },
    run: { gate: NO_GATE },
  }) as unknown as WebgpuPagesRuntime

test("a view's first reading is the session's settings, never the defaults", async () => {
  // The programs of the two shapes read below, compiled first: none is switched on before.
  for (const context of [{}, { subsurfaceCheckerboard: 1 }]) subsurfaceSwitches(freshView(context))
  await pipelinesSettled(device)
  assert.equal(subsurfaceSwitches(freshView({ subsurfaceScattering: false })), 0, 'off at once')
  assert.equal(
    subsurfaceSwitches(freshView({ subsurfaceCheckerboard: 1 })),
    MODEL_SWITCH.subsurfaceScattering | MODEL_SWITCH.subsurfaceCheckerboard,
    'its checkerboard at once',
  )
  assert.equal(
    subsurfaceSwitches(freshView({})),
    MODEL_SWITCH.subsurfaceScattering,
    'the defaults where the session holds none',
  )
  const distance = subsurfaceTransmittanceDistance(
    freshView({ subsurfaceColorTransmittanceDistance: 0.5 }),
  )
  assert.equal(distance, 0.5, 'its distance at once')
})

test('the image after a change of the settings reads it in its switches and its passes alike', async () => {
  const served = servedFamily('subsurface', loadSubsurfaceCode)
  served.open()
  const session = sheetSession()
  const context = session.rt.context as unknown as Record<string, unknown>
  try {
    await session.backend.prepare()
    assert.ok(await scatteredUntilDrawn(session), 'scattered')
    // The lit program's switches each image writes (`setModelSwitches`), -1 an image wrote none.
    const deferred = session.rt.gpu.deferred!
    const write = deferred.setModelSwitches
    let switches = -1
    deferred.setModelSwitches = (bits: number) => write((switches = bits))
    context.subsurfaceScattering = false
    settingsWritten(context)
    const scattered = scatterings(session)
    switches = -1
    await draw(session.backend, 1)
    assert.notEqual(switches, -1, 'the image lit the surfaces')
    assert.equal(switches & MODEL_SWITCH.subsurfaceScattering, 0, 'the sheet lit as a plain one')
    assert.equal(scatterings(session), scattered, 'by the image that draws no pass')
    context.subsurfaceScattering = true
    context.subsurfaceCheckerboard = 1
    settingsWritten(context)
    // Each image until the passes are drawn again: one that draws them has their switches on.
    const both = MODEL_SWITCH.subsurfaceScattering | MODEL_SWITCH.subsurfaceCheckerboard
    let unswitched = 0
    const image = async () => {
      const before = scatterings(session)
      switches = -1
      await draw(session.backend, 1)
      if (scatterings(session) > before && (switches & both) !== both) unswitched++
    }
    assert.ok(await scatteredUntilDrawn(session, image), 'drawn again')
    assert.equal(unswitched, 0, 'no image drew the passes over a sheet lit without them')
  } finally {
    session.close()
    served.restore()
  }
})
