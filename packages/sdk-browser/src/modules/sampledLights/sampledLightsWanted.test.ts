// The sampled lighting's row of the pass slots wants every image its code would draw or write in
// (`SAMPLED_LIGHTS_SLOT.wanted`, `./wanted.ts`): over the combinations of what decides it — the
// world's gate, the setting where no world opened the session, the nearest translucent layer, the
// marking of the shadow maps' pages from the samples, the fog's volume and a debug view —, wherever
// today's code, arrived, records a pass of its own, the row wants the image; and where the row wants
// none, the code records none. So a frame drawn without the code, for want of it, never misses an
// image the code would draw, and a frame that wants none fetches nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { litSession, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { SAMPLED_LIGHTS_SLOT } from './engine.ts'
import { loadSampledLightsCode } from './kit.fixture.ts'
import { createSampledLightsGate } from './world/engine.ts'

/** The label the sampled lighting's passes carry. */
const SAMPLED = 'Trillion3D sampled'

/** The dimensions of a combination, each a setting written on the session's context, but `gate`: the
 *  world's gate on it, shut or open, or none (the setting `sampledLights` then the word). */
const DIMENSIONS = {
  gate: ['none', 'shut', 'open'],
  sampledLights: [false, true],
  sampledLightsFrontLayer: [false, true],
  sampledLightsShadowMethod: ['rayTracing', 'virtualShadowMap'],
  sampledLightsVolume: [false, true],
  sampledLightsVisualize: [0, 4],
} as const

type Dimension = keyof typeof DIMENSIONS
type Combination = { [D in Dimension]: (typeof DIMENSIONS)[D][number] }

/** Every combination of `DIMENSIONS`, in order. */
function combinations(): Combination[] {
  let all: Record<string, unknown>[] = [{}]
  for (const [dimension, values] of Object.entries(DIMENSIONS)) {
    const next: Record<string, unknown>[] = []
    for (const held of all) for (const value of values) next.push({ ...held, [dimension]: value })
    all = next
  }
  return all as Combination[]
}

test('the row wants every image the arrived code draws in', async () => {
  const served = servedFamily('sampledLights', loadSampledLightsCode)
  served.open()
  const gate = createSampledLightsGate()
  const session = litSession({ sampledLightsDirectional: true, sampledLightsVsmMarkPages: true })
  // The settings written by name, as the page writes them on the context: each combination's values
  // are its dimensions' own, which the context's typed fields do not all list.
  const context = session.rt.context as unknown as Record<string, unknown>
  try {
    // The code fetched once, the gate open: every combination below draws with it where it would.
    context.sampledLightsGate = gate
    gate.drawn = true
    await session.backend.prepare()
    let image = 0
    const missed: string[] = []
    const drew: string[] = []
    for (const combination of combinations()) {
      const { gate: word, ...settings } = combination
      Object.assign(context, settings)
      context.sampledLightsGate = word === 'none' ? undefined : gate
      gate.drawn = word === 'open'
      const before = session.passes(SAMPLED)
      for (let at = 0; at < 2; at++) {
        session.backend.render(cameraAt(image++ * 0.02, 5))
        await session.backend.flush()
      }
      const wanted = SAMPLED_LIGHTS_SLOT.wanted(session.rt)
      const name = JSON.stringify(combination)
      if (session.passes(SAMPLED) === before) continue
      drew.push(name)
      if (!wanted) missed.push(name)
    }
    assert.ok(drew.length > 0, 'the code draws in some combination')
    assert.deepEqual(missed, [], 'every combination the code draws in is wanted')
    assert.ok(
      drew.every((name) => !name.includes('"gate":"shut"')),
      'a shut gate draws nothing, whatever the setting says',
    )
  } finally {
    session.close()
    served.restore()
  }
})

test('a view that wants none never asks the family: the gate shut over a setting that asks it', async () => {
  const served = servedFamily('sampledLights', loadSampledLightsCode)
  served.open()
  const gate = createSampledLightsGate()
  const session = litSession({ sampledLights: true, sampledLightsGate: gate })
  try {
    await session.backend.prepare()
    for (let image = 0; image < 3; image++) {
      session.backend.render(cameraAt(image * 0.02, 5))
      await session.backend.flush()
    }
    assert.equal(SAMPLED_LIGHTS_SLOT.wanted(session.rt), false)
    assert.equal(served.tries(), 0, 'its family never loaded')
  } finally {
    session.close()
    served.restore()
  }
})
