// What a mirrored view's surfaces reflect without a ray (`environmentWgsl.ts`), run in JavaScript by `shaderRun` (#1740): a smooth
// metal under a sky holds the sky's light, under a cube capture the capture's, then the sky's in the share it leaves; a rough one is left
// to the rough light; a coat is answered whole; in a room the probes found dark, the sky is dimmed. And in a session: the pass is encoded once
// for the mirrored view, before its image is lit, never for the main view, and none by a scene without a mirror. Mutants, each
// red: the target left as made (a black metal), the captures not read, the sky added over a capture that covers, the sky not dimmed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { draw, servedFamily, servedRun } from '../../frame/slots/passSlot.fixture.ts'
import { preparedOnArrival } from '../../frame/slots/slotArrival.fixture.ts'
import { PLANAR_ENVIRONMENT_CODE } from './environmentWgsl.ts'
import { loadPlanarReflectionsCode } from './kit.fixture.ts'
import { planarSession } from './planarSession.fixture.ts'

const SKY = [0.4, 0.6, 1]
const near = (a: number[], b: number[], what: string) =>
  a.forEach((c, i) => assert.ok(Math.abs(c - b[i]!) < 1e-6, `${what} ${i}: ${a} against ${b}`))

/** What a pixel reflects: its roughness, whether it wears a coat, the captures' light with the share they leave, and what the probes gathered of the
 *  irradiance of a white sky (none: they gathered none). */
function reflected({
  rough = 0,
  coated = false,
  captured = [0, 0, 0, 1],
  gathered,
}: {
  rough?: number
  coated?: boolean
  captured?: number[]
  gathered?: number
}) {
  const run = shaderRun<{ planarEnvironmentAt: (coord: number[], flags: number) => number[] }>(
    PLANAR_ENVIRONMENT_CODE,
    ['planarEnvironmentAt'],
    {
      view: { viewProbes: [0, 0, 0, gathered === undefined ? 1 : 0] },
      reflectionView: { lobe: [0.4, 0.1, 0, 0], reach: [0, 0, 0.4, 0], light: [40, 0, 0, 0] },
      indirectWords: { load: () => [1, 0, 0, 1] },
      unpackLight: () => [gathered, gathered, gathered],
      skyLit: () => true,
      skyLightIrradiance: () => [1, 1, 1],
      reflectionMiss: () => SKY,
      surfaceCoatedAt: () => coated,
      surfaceTopAt: () => [0, 1, 0, rough],
      surfaceNormalAt: () => [0, 1, 0, rough],
      surfacePointAt: () => [0, 0, 0],
      viewToEye: () => [0, 1, 0],
      cubeCapturesAt: () => ({ specular: captured }),
    },
  )
  return run.planarEnvironmentAt([0, 0], 0)
}

test('a smooth metal of a mirrored view reflects the sky light, whole', () => {
  near(reflected({}), [...SKY, 1], 'the sky')
})

test('the cube captures come first, the sky in the share they leave', () => {
  near(reflected({ captured: [0.2, 0.1, 0, 0] }), [0.2, 0.1, 0, 1], 'covered')
  near(reflected({ captured: [0.2, 0.1, 0, 0.5] }), [0.4, 0.4, 0.5, 1], 'half covered')
})

test('a rough surface is left to the rough light, one between the two takes its share', () => {
  near(reflected({ rough: 0.8 }), [0, 0, 0, -1], 'rough')
  near(reflected({ rough: 0.35 }), [...SKY.map((c) => c / 2), 0.5], 'between')
})

test('a clear coat is answered whole, the base lobe under it left to the rough light', () => {
  near(reflected({ coated: true }), [...SKY, -1], 'coat')
})

test('the sky is dimmed where the probes found a room dark, whole over an open ground', () => {
  near(reflected({ gathered: 0.05 }), [...SKY.map((c) => c * 0.1), 1], 'closed room')
  near(reflected({ gathered: 0.5 }), [...SKY, 1], 'open ground')
})

test('the pass is encoded for the mirrored view alone, once an image; a scene without a mirror encodes none', async () => {
  const served = servedFamily('planarReflections', loadPlanarReflectionsCode)
  const session = planarSession()
  await servedRun(served, session, async () => {
    await preparedOnArrival(session, served, 'planarReflections code')
    await draw(session.backend, 4)
    const environments = session.passes('planar reflection environment')
    assert.ok(environments > 0, 'the mirrored view says what its surfaces reflect')
    assert.equal(environments, session.prefiltered(), 'once an image it draws')
  })
  const bare = planarSession(false)
  await servedRun(served, bare, async () => {
    await bare.backend.prepare()
    await draw(bare.backend, 2)
    assert.equal(bare.passes('planar reflection environment'), 0)
  })
})
