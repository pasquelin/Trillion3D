// What a mirrored view's surfaces reflect without a ray (`environmentWgsl.ts`), run in JavaScript by `shaderRun` (#1740): a smooth
// metal under a sky holds the sky's light, under a cube capture the capture's, then the sky's in the share it leaves; a rough one is left
// to the rough light; a coat is answered whole; in a closed room, the probes’ light takes the sky’s place. And in a session: the pass is encoded once
// for the mirrored view, before its image is lit, never for the main view, and none by a scene without a mirror. Mutants, each
// red: the target left as made (a black metal), the captures not read, the sky added over a capture that covers, the sky not dimmed, its place left black.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { REFLECTION_VIEW_AT } from '../../lighting/rays/view/viewLayout.ts'
import { replayIntoCopies } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { draw, servedFamily, servedRun } from '../../frame/slots/passSlot.fixture.ts'
import { preparedOnArrival } from '../../frame/slots/slotArrival.fixture.ts'
import { PLANAR_ENVIRONMENT_CODE, PLANAR_ENVIRONMENT_ENTRY } from './environmentWgsl.ts'
import { loadPlanarReflectionsCode } from './kit.fixture.ts'
import { planarSession } from './planarSession.fixture.ts'

const SKY = [0.4, 0.6, 1]
const near = (a: number[], b: number[], what: string) =>
  a.forEach((c, i) => assert.ok(Math.abs(c - b[i]!) < 1e-6, `${what} ${i}: ${a} against ${b}`))

/** What the probes hold a ray to, by default. */
const MAX_RAY = 10
const bitsOf = (value: number) => new Uint32Array(new Float32Array([value]).buffer)[0]!
/** A sky's luminance along a direction. */
type Sky = (d: number[]) => number
const EVEN: Sky = () => 1

/** What a pixel reflects, its two texels' numbers: its roughness, whether it wears a coat, the captures' light with the share they leave, and the
 *  irradiance the probes gathered (none: they gathered none) under `sky`. */
function answered({
  rough = 0,
  coated = false,
  captured = [0, 0, 0, 1],
  gathered,
  sky = EVEN,
}: {
  rough?: number
  coated?: boolean
  captured?: number[]
  gathered?: number
  sky?: Sky
}) {
  const layers: number[][] = []
  const run = shaderRun<Record<typeof PLANAR_ENVIRONMENT_ENTRY, (id: number[]) => void>>(
    PLANAR_ENVIRONMENT_CODE,
    [PLANAR_ENVIRONMENT_ENTRY],
    {
      view: { preExposure: [1, 0, 0, 0], viewProbes: [0, 0, 0, gathered === undefined ? 1 : 0] },
      reflectionView: {
        lobe: [0.4, 0.1, 0, 0],
        reach: [0, 0, 0.4, 0],
        light: [40, 0, 0, 0],
        taps: [0, 0, 0, bitsOf(MAX_RAY)],
      },
      indirectWords: { load: () => [1, 0, 0, 1] },
      unpackLight: () => [gathered, gathered, gathered],
      skyLit: () => true,
      skyLightReflection: (d: number[]) => [sky(d), sky(d), sky(d)],
      reflectionMiss: () => SKY,
      reflectionViewport: () => [1, 1],
      surfaceFlagsAt: () => 0,
      surfaceReflects: () => true,
      surfaceDepthAt: () => 1,
      surfaceCoatedAt: () => coated,
      surfaceTopAt: () => [0, 1, 0, rough],
      surfaceNormalAt: () => [0, 1, 0, rough],
      surfacePointAt: () => [0, 0, 0],
      viewToEye: () => [0, 1, 0],
      cubeCapturesAt: () => ({ specular: captured }),
      planarOut: 0,
      textureStore: (_: number, __: number[], layer: number, texel: number[]) => {
        layers[layer] = [...texel]
      },
    },
  )
  run[PLANAR_ENVIRONMENT_ENTRY]([0, 0, 0])
  return { texel: layers[0]!, coatLeft: layers[1]![3]! }
}
const reflected = (surface: Parameters<typeof answered>[0]) => answered(surface).texel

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

// The words hold the base's rough light, or a diffuse mean where another gather wrote them: the rule reads neither, the irradiance alone.
test('outdoors a metal and a smooth coat over a rough base hold the whole sky, over an open ground too', () => {
  for (const gathered of [Math.PI, Math.PI / 2]) {
    near(reflected({ gathered }), [...SKY, 1], 'metal')
    const { texel, coatLeft } = answered({ coated: true, gathered })
    near([...texel, coatLeft], [...SKY, -1, 0], 'coat')
  }
})

test('a sun in the sky’s picture, in one of the directions read or between two, takes nothing of the sky the probes met', () => {
  const lean = Math.sin(Math.PI / 3)
  for (const sun of [
    [0, 1, 0],
    [lean, 0.5, 0],
    [0, 0.5, -lean],
    [lean / 2, 0.86, 0],
  ]) {
    // As the sharp image spreads it: some twenty degrees round.
    const sky: Sky = (d) => 1 + (d.reduce((sum, c, i) => sum + c * sun[i]!, 0) > 0.94 ? 5000 : 0)
    near(reflected({ gathered: Math.PI, sky }), [...SKY, 1], `sun ${sun}`)
  }
})

test('outdoors in real lux, sky and lights as strong as they are, a metal holds the whole sky', () => {
  for (const strength of [1, 100, 10_000])
    for (const half of [1, 2]) {
      // The probes' rays, each held to their bound: over a wall, half of them meet the ground.
      const gathered = (Math.PI * Math.min(strength, MAX_RAY)) / half
      near(reflected({ gathered, sky: () => strength }), [...SKY, 1], `${strength}, 1 of ${half}`)
    }
})

test('in a closed room the lobe is left to the probes’ rough light, the base’s and the coat’s, in the share the sky loses', () => {
  const seen = 0.1
  const gathered = (seen * Math.PI) / 2
  near(reflected({ gathered }), [...SKY.map((c) => c * seen), seen], 'metal')
  near(reflected({ gathered: 0 }), [0, 0, 0, -1], 'dark: the whole lobe left')
  const { texel, coatLeft } = answered({ coated: true, gathered })
  near([...texel, coatLeft], [...SKY.map((c) => c * seen), -1, 1 - seen], 'coat')
})

test('the captures of a dark room are never dimmed, in their fade neither; under a thousandth left no sky shows', () => {
  const gathered = 0.05 * Math.PI
  near(reflected({ captured: [0.2, 0.1, 0, 0], gathered }), [0.2, 0.1, 0, 1], 'covered')
  near(
    reflected({ captured: [0.2, 0.1, 0, 0.5], gathered }),
    [0.2 + 0.02, 0.1 + 0.03, 0.05, 1 - 0.5 * 0.9],
    'half covered: the sky’s half alone is dimmed',
  )
  near(
    reflected({ captured: [0.2, 0.1, 0, 0.0009] }),
    [0.2, 0.1, 0, 1],
    'a rest that counts as none',
  )
})

/** The intensity each view's block says the probes hold a ray to (`ReflectionView.taps.w`), the views that say none left out. */
function maxRaysSaid({ gpu }: ReturnType<typeof planarSession>) {
  const blocks = new Map<GPUBuffer, ArrayBuffer>()
  const label = 'Trillion3D reflection view'
  replayIntoCopies(
    blocks,
    gpu.writes.filter(({ buffer }) => buffer.label === label),
  )
  const said = [...blocks.values()].map((b) => new Float32Array(b)[REFLECTION_VIEW_AT.taps + 3]!)
  assert.ok(said.length > 1, 'the mirrored view and the main one')
  return said.filter((most) => most)
}

test('the pass is encoded for the mirrored view alone, once an image; a scene without a mirror encodes none', async () => {
  const served = servedFamily('planarReflections', loadPlanarReflectionsCode)
  const session = planarSession()
  await servedRun(served, session, async () => {
    await preparedOnArrival(session, served, 'planarReflections code')
    await draw(session.backend, 4)
    const environments = session.passes('planar reflection environment')
    assert.ok(environments > 0, 'the mirrored view says what its surfaces reflect')
    assert.equal(environments, session.prefiltered(), 'once an image it draws')
    assert.deepEqual(
      maxRaysSaid(session),
      [MAX_RAY],
      'the probes’ bound, to the mirrored view alone',
    )
    Object.assign(session.rt.context, { viewProbeMaxRayIntensity: 25 })
    await draw(session.backend, 2)
    assert.deepEqual(maxRaysSaid(session), [25], 'the bound changed live')
  })
  const bare = planarSession(false)
  await servedRun(served, bare, async () => {
    await bare.backend.prepare()
    await draw(bare.backend, 2)
    assert.equal(bare.passes('planar reflection environment'), 0)
  })
})
