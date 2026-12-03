// The sampled lighting's read side, always loaded: the module's word folded into its settings — the
// world's gate where one opened the session, else the setting —, and the lit contract's cuts, on only
// once its code lit a pass with the sampled light, off again once its stop forgot it.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  drawsFrontBeforeSampledMarking,
  followSampledLights,
  lightsFrontLayer,
  sampledLightsKey,
  unlitSampledCutsOff,
} from './sampledRead.ts'
import { forgetSampled, holdLit } from './sampledOutputs.ts'
import { sampledLightsWanted } from './wanted.ts'
import type { SlotGate } from '../../session/world/worldModules.ts'
import { createSampledLightsGate } from './world/engine.ts'

/** A runtime as the read side reads it: its settings' context alone, with the world's gate where one
 *  opened its session. */
const runtimeOf = (context: Record<string, unknown>, gate?: SlotGate) =>
  ({ context: { ...context, sampledLightsGate: gate } }) as unknown as WebgpuPagesRuntime

/** The sampled cuts the read side writes into a key of the opaque passes of `rt`. */
function keyOf(rt: WebgpuPagesRuntime) {
  const key: { sampled?: boolean; sampledSun?: boolean } = {}
  sampledLightsKey(rt, true, key)
  return key
}

test('a session no world opened reads the setting as the word', () => {
  assert.equal(followSampledLights(runtimeOf({})).sampledLights, false, 'off by default')
  assert.equal(followSampledLights(runtimeOf({ sampledLights: true })).sampledLights, true)
  assert.equal(sampledLightsWanted(runtimeOf({ sampledLights: true })), true)
})

test("a world's gate is the word, whatever its session's setting says", () => {
  const gate = createSampledLightsGate()
  const on = runtimeOf({ sampledLights: true }, gate)
  const off = runtimeOf({}, gate)
  assert.deepEqual([sampledLightsWanted(on), sampledLightsWanted(off)], [false, false])
  gate.drawn = true
  assert.deepEqual([sampledLightsWanted(on), sampledLightsWanted(off)], [true, true])
  assert.equal(followSampledLights(off).sampledLights, true, 'read live')
  gate.drawn = false
  assert.equal(followSampledLights(on).sampledLights, false)
})

test('the layer and the marking follow the word: a gate shut takes them off', () => {
  const gate = createSampledLightsGate()
  const rt = runtimeOf(
    {
      sampledLightsFrontLayer: true,
      sampledLightsShadowMethod: 'pagedShadowMap',
      sampledLightsPagedShadowMarkPages: true,
    },
    gate,
  )
  assert.deepEqual([lightsFrontLayer(rt), drawsFrontBeforeSampledMarking(rt)], [false, false])
  gate.drawn = true
  assert.deepEqual([lightsFrontLayer(rt), drawsFrontBeforeSampledMarking(rt)], [true, true])
})

test('the cuts stay off until the code lit a pass, and its stop takes them off again', () => {
  const gate = createSampledLightsGate()
  gate.drawn = true
  const rt = runtimeOf({ sampledLightsDirectional: true }, gate)
  assert.deepEqual(keyOf(rt), { sampled: false, sampledSun: false }, 'its code absent: walked')
  holdLit(rt, false)
  assert.deepEqual(keyOf(rt), { sampled: false, sampledSun: false }, 'a pass it could not light')
  holdLit(rt, true)
  assert.deepEqual(keyOf(rt), { sampled: true, sampledSun: true })
  assert.equal(forgetSampled(rt), true, 'its last lit pass ran it')
  assert.deepEqual(keyOf(rt), { sampled: false, sampledSun: false }, 'stopped: walked again')
  assert.equal(forgetSampled(rt), false, 'nothing left to forget')
})

test('a gate shut takes the cuts off at once, before the code says anything', () => {
  const gate = createSampledLightsGate()
  gate.drawn = true
  const rt = runtimeOf({}, gate)
  holdLit(rt, true)
  gate.drawn = false
  assert.deepEqual(keyOf(rt), { sampled: false, sampledSun: false })
  const translucent: { sampled?: boolean } = {}
  gate.drawn = true
  sampledLightsKey(rt, false, translucent)
  assert.equal(translucent.sampled, false, 'the translucent passes walk their lights')
})

test('the lit pass turns the cuts off where its image could not light, and never on', () => {
  const gate = createSampledLightsGate()
  gate.drawn = true
  const rt = runtimeOf({ sampledLightsDirectional: true }, gate)
  holdLit(rt, true)
  const key = keyOf(rt)
  assert.deepEqual(key, { sampled: true, sampledSun: true }, 'resolved from the last image')
  assert.equal(unlitSampledCutsOff(rt, key), false, 'this image lit too: kept')
  holdLit(rt, false)
  // Was: the cut kept, the local lights' pass adding the black stand-in of a light never left.
  assert.equal(unlitSampledCutsOff(rt, key), true)
  assert.deepEqual(key, { sampled: false, sampledSun: false }, 'its lights walked')
  holdLit(rt, true)
  const walked = { sampled: false, sampledSun: false }
  assert.equal(unlitSampledCutsOff(rt, walked), false)
  assert.deepEqual(walked, { sampled: false, sampledSun: false }, 'the program it was asked for')
})
