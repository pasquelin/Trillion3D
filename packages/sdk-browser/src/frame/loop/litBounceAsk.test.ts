// The bounce's lit program compiles beside the probes' rigging: asked from what the bounce wants, before the grid it reads exists.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDeferredLighting } from '../../lighting/deferred/deferred.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { deferredLightingHarness } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

installGpuGlobals()

async function recordingLighting() {
  const h = deferredLightingHarness()
  const started: string[] = []
  const compile = h.device.createRenderPipelineAsync.bind(h.device)
  h.device.createRenderPipelineAsync = (descriptor) => (
    started.push(descriptor.fragment?.module.label ?? ''),
    compile(descriptor)
  )
  const lighting = await createDeferredLighting(h.device, () => {})
  return { h, started, lighting }
}

test('asking the bounce program starts its compile with no probe grid, and the program a grid asks later is that one', async () => {
  const { h, started, lighting } = await recordingLighting()
  const direct = { lights: {} as GPUBuffer }
  const before = started.filter((label) => label.startsWith('BOUNCE')).length
  lighting.askBounce(direct)
  // The program is built off the frame: its pipeline is asked a few tasks later.
  await turns(1)
  assert.ok(
    started.filter((label) => label.startsWith('BOUNCE')).length > before,
    'the bounce variant compiles at once, with no grid',
  )
  const bounces = () => started.filter((label) => label.startsWith('BOUNCE')).length
  const asked = bounces()
  // The frame a grid names waits for the program without the bounce, no image waiting for the bounce's (#1677).
  const pending = lighting.awaited({ ...direct, bounceGrid: {} as GPUBuffer })
  await turns(1)
  assert.equal(bounces(), asked, 'a grid asking the same program starts no second compile')
  h.finishCompilation()
  await pending
})

test('asking the bounce program warms the one with no toon data too, where the decision says toon', async () => {
  const { h, started, lighting } = await recordingLighting()
  lighting.askBounce({ lights: {} as GPUBuffer, toonUnified: true })
  await turns(1)
  const bounce = started.filter((label) => label.startsWith('BOUNCE'))
  assert.ok(
    bounce.some((label) => !label.includes('TOON')),
    'the program bounceReady reads',
  )
  assert.ok(
    bounce.some((label) => label.includes('TOON')),
    'and the toon table’s',
  )
  h.finishCompilation()
})
