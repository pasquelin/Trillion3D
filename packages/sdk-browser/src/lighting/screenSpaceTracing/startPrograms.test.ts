// The screen reflections' programs are started by each frame entry (`startScreenReflectionPrograms`,
// #1677): once started for the settings the view holds, a frame entry asks them no more — no reading
// of the settings, no plan made, no program looked up — until a setting is written.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { gatedDevice, tellingGate } from '../deferred/gatedDevice.fixture.ts'
import { settingsWritten, trackSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { startScreenReflectionPrograms } from './stage.ts'

test('frame entries with unchanged settings start the screen reflections’ programs once, and again once a setting is written', () => {
  installGpuGlobals()
  const { device } = gatedDevice()
  const context: Record<string, unknown> = trackSettings({})
  const gate = tellingGate()
  // Each ask of the programs reads the gate their landing tells (`screenReflectionProgramsStarted`).
  let asks = 0
  const rt = {
    gpu: { device, reflection: {} },
    lights: { store: { unlit: false } },
    run: {
      diagnostic: 'beauty',
      get gate() {
        asks++
        return gate
      },
    },
    views: { main: { overrides: { lighting: true, reflections: true, specular: [1, 1, 1] } } },
    context,
  } as unknown as WebgpuPagesRuntime
  for (let frame = 0; frame < 8; frame++) startScreenReflectionPrograms(rt)
  assert.equal(asks, 1, 'asked at the first entry alone')
  context.screenReflectionTiles = true
  settingsWritten(context)
  startScreenReflectionPrograms(rt)
  startScreenReflectionPrograms(rt)
  assert.equal(asks, 2, 'asked again once, for the settings written')
})

test('a camera’s context, read over the session’s and sharing its revision, starts the programs of its own settings', () => {
  installGpuGlobals()
  const { device } = gatedDevice()
  const base = trackSettings({})
  // A camera's post-process over the session's settings (`cameraPost.ts`): one revision for both.
  const camera = trackSettings({ screenReflectionTiles: true }, base)
  let asks = 0
  const gate = tellingGate()
  const rt = {
    gpu: { device, reflection: {} },
    lights: { store: { unlit: false } },
    run: {
      diagnostic: 'beauty',
      get gate() {
        asks++
        return gate
      },
    },
    views: { main: { overrides: { lighting: true, reflections: true, specular: [1, 1, 1] } } },
    context: base,
  } as unknown as WebgpuPagesRuntime
  startScreenReflectionPrograms(rt)
  rt.context = camera as WebgpuPagesRuntime['context']
  startScreenReflectionPrograms(rt)
  assert.equal(asks, 2, 'the camera’s settings asked, the revision unchanged')
})
