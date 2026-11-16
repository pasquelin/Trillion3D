// The shadows module's word (`shadowsRun`, folded into `shadowsWanted` and the frame's one gate
// `shadowsOn`): off, no light takes a shadow and the row wants nothing — the image of
// `shadowQuality: 0`; before the first image the word alone decides, as the preparation waits for
// the code; after it, the shadows swap in only once the code is held and the maps' programs landed,
// and a stop forgets them; the code's ask lands them at once before the first image, the
// preparation having made them.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { noteFirstImage } from '../../lighting/deferred/compileLedger.ts'
import {
  landShadows,
  shadowsAsked,
  shadowsLanded,
  shadowsOn,
  shadowsWanted,
  unlandShadows,
} from '../../lighting/shadows/vsm/frame/vsmGates.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { SHADOWS_SLOT } from './engine.ts'
import { createShadowsGate } from './world/engine.ts'
import { askShadowPrograms } from './life.ts'

/** A session as the gate reads it: its world's word, its shadow quality, its view's mode, its
 *  lights' state and its own handle of the device. */
function runtimeOf(drawn = true, shadowQuality = 3) {
  const shadowsGate = createShadowsGate()
  shadowsGate.drawn = drawn
  const device = {} as GPUDevice
  return {
    context: { shadowQuality, shadowsGate },
    run: { diagnostic: 'beauty' },
    lights: {},
    gpu: { device },
  } as unknown as WebgpuPagesRuntime
}

test('the module off: no light takes a shadow and the row wants no image, whatever the quality', () => {
  const off = runtimeOf(false)
  assert.equal(shadowsWanted(off), false)
  assert.equal(shadowsAsked(off), false)
  assert.equal(shadowsOn(off), false)
  assert.equal(SHADOWS_SLOT.wanted(off), false)
  const on = runtimeOf(true)
  assert.equal(shadowsOn(on), true, 'the module on: the quality decides')
  assert.equal(SHADOWS_SLOT.wanted(on), true)
  assert.equal(shadowsOn(runtimeOf(true, 0)), false, 'shadowQuality 0')
})

test('before the first image the word alone decides; after it, the code held and the programs landed', async () => {
  const served = servedFamily('shadows', async () => ({ passSlot: {} }))
  const rt = runtimeOf()
  try {
    assert.equal(shadowsOn(rt), true, 'the preparation: the word, the code absent')
    noteFirstImage(rt.gpu.device!)
    assert.equal(shadowsOn(rt), false, 'after the first image: no code held')
    served.open()
    await served.demand.get()
    assert.equal(shadowsOn(rt), false, 'the code held, its programs not landed')
    landShadows(rt.lights)
    assert.equal(shadowsOn(rt), true, 'swapped in once they landed')
    unlandShadows(rt.lights)
    assert.equal(shadowsOn(rt), false, 'a stop forgets them')
  } finally {
    served.restore()
  }
})

test("the code's ask before the first image lands the programs the preparation makes, and none where the view draws no shadow", () => {
  const raw = runtimeOf()
  ;(raw.run as { diagnostic: string }).diagnostic = 'clusters'
  askShadowPrograms(raw, raw.gpu.device!)
  assert.equal(shadowsLanded(raw.lights), false, 'a raw view asks none')
  const off = runtimeOf(false)
  askShadowPrograms(off, off.gpu.device!)
  assert.equal(shadowsLanded(off.lights), false, 'the module off asks none')
  const rt = runtimeOf()
  askShadowPrograms(rt, rt.gpu.device!)
  assert.equal(shadowsLanded(rt.lights), true)
})
