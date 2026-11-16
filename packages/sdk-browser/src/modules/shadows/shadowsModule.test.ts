// The shadows module's word (`shadowsRun`, folded into `shadowsWanted` and the frame's one gate
// `shadowsOn`): off, no light takes a shadow and the row wants nothing — the image of
// `shadowQuality: 0`; before the first image the word alone decides, as the preparation waits for
// the code; after it, the shadows swap in only once the code landed the maps' programs, and a stop
// forgets them; the code's ask lands them at once before the first image, the preparation having
// made them.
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
import { SHADOWS_SLOT } from './engine.ts'
import { createShadowsGate } from './world/engine.ts'
import { askShadowPrograms } from './life.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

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

test("before the first image the word alone decides; after it, the maps' programs landed by the code", () => {
  const rt = runtimeOf()
  assert.equal(shadowsOn(rt), true, 'the preparation: the word, nothing landed')
  noteFirstImage(rt.gpu.device!)
  assert.equal(shadowsOn(rt), false, 'after the first image: nothing landed')
  landShadows(rt.lights)
  assert.equal(shadowsOn(rt), true, 'swapped in once they landed')
  assert.equal(shadowsOn(runtimeOf(false)), false, 'the module off')
  unlandShadows(rt.lights)
  assert.equal(shadowsOn(rt), false, 'a stop forgets them')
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

test("an ask after the first image whose programs cannot be listed lands all the same, off the frame, told once: the frames ask them where they are first used", async () => {
  const rt = runtimeOf()
  const told: number[] = []
  Object.assign(rt.run, { gate: { resourcesChanged: (cause: number) => told.push(cause) } })
  noteFirstImage(rt.gpu.device!)
  // A lights' state with no store: the list of the maps' programs throws, as a device without compute pipelines does.
  askShadowPrograms(rt, rt.gpu.device!)
  assert.equal(shadowsLanded(rt.lights), false, 'off the frame')
  await new Promise((done) => setImmediate(done))
  assert.equal(shadowsLanded(rt.lights), true)
  assert.deepEqual(told, [CAUSE.programLanded])
})
