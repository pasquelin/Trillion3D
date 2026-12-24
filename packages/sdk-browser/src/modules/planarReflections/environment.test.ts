// What a mirrored view's surfaces reflect without a ray (`environmentWgsl.ts`), run in JavaScript by `shaderRun` (#1740): a smooth
// metal under a sky holds the sky's light, under a cube capture the capture's, then the sky's in the share it leaves; a rough one is left
// to the rough light; a coat is answered whole; in a closed room, the probes’ light takes the sky’s place, their weights summing to one. And in a session: the pass is encoded once
// for the mirrored view, before its image is lit, never for the main view, and none by a scene without a mirror. Mutants, each
// red: the target left as made (a black metal), the captures not read, the sky added over a capture that covers, the sky not dimmed, its place left black.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { REFLECTION_VIEW_AT } from '../../lighting/rays/view/viewLayout.ts'
import { replayIntoCopies, writtenBytes } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { draw, servedFamily, servedRun } from '../../frame/slots/passSlot.fixture.ts'
import { preparedOnArrival } from '../../frame/slots/slotArrival.fixture.ts'
import { PLANAR_ENVIRONMENT_CODE, PLANAR_ENVIRONMENT_ENTRY } from './environmentWgsl.ts'
import { loadPlanarReflectionsCode } from './kit.fixture.ts'
import { planarSession } from './planarSession.fixture.ts'

const SKY = [0.4, 0.6, 1]
const near = (a: number[], b: number[], what: string, most = 1e-6) =>
  a.forEach((c, i) => assert.ok(Math.abs(c - b[i]!) < most, `${what} ${i}: ${a} against ${b}`))

/** What the probes hold a ray to, by default. */
const MAX_RAY = 10
const bitsOf = (value: number) => new Uint32Array(new Float32Array([value]).buffer)[0]!
/** A sky's luminance along a direction. */
type Sky = (d: number[]) => number
const EVEN: Sky = () => 1

/** What a pixel reflects, its two texels' numbers: its roughness, whether it wears a coat, the captures' light with the share they leave, and the
 *  irradiance the probes gathered (none: they gathered none) under `sky`, their rough light `probes` and the sky's `background`. */
function answered({
  rough = 0,
  coated = false,
  captured = [0, 0, 0, 1],
  gathered,
  sky = EVEN,
  normal = [0, 1, 0],
  probes = [0.03, 0.02, 0.01],
  background = SKY,
}: {
  rough?: number
  coated?: boolean
  captured?: number[]
  gathered?: number
  sky?: Sky
  normal?: number[]
  probes?: number[]
  background?: number[]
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
      indirectWords: { load: () => [1, 2, 0, 1] },
      unpackLight: (word: number) => (word === 2 ? probes : [gathered, gathered, gathered]),
      screenSpecularOcclusionOf: () => 1,
      skyLit: () => true,
      skyLightReflection: (d: number[]) => [sky(d), sky(d), sky(d)],
      reflectionMiss: () => background,
      reflectionViewport: () => [1, 1],
      surfaceFlagsAt: () => 0,
      surfaceReflects: () => true,
      surfaceDepthAt: () => 1,
      surfaceCoatedAt: () => coated,
      surfaceTopAt: () => [...normal, rough],
      surfaceNormalAt: () => [...normal, rough],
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

const PROBES = [0.03, 0.02, 0.01]
/** The sky's light in the share `seen` of it, the probes' in the rest. */
const between = (seen: number) => SKY.map((c, k) => c * seen + PROBES[k]! * (1 - seen))

test('in a closed room the probes’ rough light takes what the sky loses, in a metal and in a coat', () => {
  // Lit by its lamps up to a fifth of what the open sky would give, no sky; half way to two fifths, half of it.
  near(reflected({ gathered: 0.2 * Math.PI }), [...PROBES, 1], 'its lamps’ light alone')
  const seen = 0.5
  const gathered = 0.3 * Math.PI
  near(reflected({ gathered }), [...between(seen), 1], 'metal')
  near(reflected({ gathered: 0 }), [...PROBES, 1], 'dark: the probes’ alone')
  const { texel, coatLeft } = answered({ coated: true, gathered })
  near([...texel, coatLeft], [...between(seen), -1, 0], 'coat')
})

test('the captures of a dark room are never dimmed, in their fade neither; under a thousandth left no sky shows', () => {
  const gathered = 0.05 * Math.PI
  near(reflected({ captured: [0.2, 0.1, 0, 0], gathered }), [0.2, 0.1, 0, 1], 'covered')
  near(reflected({ captured: [0.2, 0.1, 0, 0.0009] }), [0.2, 0.1, 0, 1], 'a rest that is none')
})

// The skies an outdoor scene and a closed room are told apart under, by a direction's share, up the second number.
const LIT_FROM_ONE_SIDE: Sky = (d) => (d[1]! > 0 && d[0]! > 0 ? 1 : 0)
const SKIES: Record<string, Sky> = {
  even: EVEN,
  'bright zenith': (d) => (d[1]! > 0 ? (1 + 2 * d[1]!) / 3 : 0.05),
  'bright horizon': (d) => (d[1]! > 0 ? 1 - 0.7 * Math.sqrt(d[1]!) : 0.05),
  'black under the horizon': (d) => (d[1]! > 0 ? 1 : 0),
  'lit from one side': LIT_FROM_ONE_SIDE,
}
/** The irradiance about `normal` of the sky above the horizon, over a ground that gives back a fifth of its light. */
function skyOver(sky: Sky, normal: number[]) {
  const count = 20_000
  let sum = 0,
    ground = 0
  for (let i = 0; i < count; i++) {
    const y = 1 - (i + 0.5) / count
    const [across, turn] = [Math.sqrt(1 - y * y), i * Math.PI * (1 + Math.sqrt(5))]
    const d = [across * Math.cos(turn), y, across * Math.sin(turn)]
    ground += sky(d) * y
    sum += sky(d) * Math.max(0, d[0]! * normal[0]! + y * normal[1]! + d[2]! * normal[2]!)
  }
  // The ground's radiance, over the part of it the normal faces.
  const faced = (1 - normal[1]!) / 2
  return ((sum + 0.2 * ground * faced) * 2 * Math.PI) / count
}

for (const [name, sky] of Object.entries(SKIES))
  test(`under a sky ${name} a metal holds the whole sky outdoors and little of it in a closed room, turned a little under the horizon too`, () => {
    for (const lean of [90, 45, 0, -5, -10]) {
      const angle = (lean * Math.PI) / 180
      const normal = [Math.cos(angle), Math.sin(angle), 0]
      const over = skyOver(sky, normal)
      near(reflected({ gathered: over, sky, normal }), [...SKY, 1], `${lean} degrees, outdoors`)
      const [, , blue] = reflected({ gathered: 0.05 * Math.PI, sky, normal })
      assert.ok(blue! < 0.7, `${lean} degrees, in the room: ${blue}`)
    }
  })

test('a normal no lit part of the sky faces gives its lobe to the probes', () => {
  const dark = { sky: SKIES['black under the horizon']!, normal: [0, -1, 0] }
  near(reflected({ gathered: 0.05 * Math.PI, ...dark }), [...PROBES, 1], 'facing down')
  near(
    reflected({ gathered: 0.05 * Math.PI, sky: LIT_FROM_ONE_SIDE, normal: [-1, 0, 0] }),
    [...PROBES, 1],
    'turned from the lit side',
  )
})

/** What the lighting shows of a lobe: the texel, then, in the share it leaves, the rough light — the captures under the material's
 *  occlusion `occluded`, laid over the probes' (`resolvedIndirect`). */
function shown(surface: Parameters<typeof answered>[0], occluded = 1) {
  const { texel, coatLeft } = answered(surface)
  const left = surface.coated ? coatLeft : texel[3] === -1 ? 1 : 1 - texel[3]!
  const [r, g, b, open] = surface.captured!
  return [r!, g!, b!].map(
    (c, k) => texel[k]! + left * (c * occluded + open! * (surface.probes ?? PROBES)[k]!),
  )
}

test('the weights of the captures, the sky and the probes sum to one, in a metal and in a coat', () => {
  const one = [1, 1, 1]
  for (const coated of [false, true])
    for (const rough of coated ? [0] : [0, 0.35])
      for (const open of [0, 0.001, 0.25, 0.5, 0.75, 1])
        // From no sky to a whole one, and three shares between the two.
        for (const share of [0, 0.25, 0.3, 0.35, 0.5]) {
          const captured = [1 - open, 1 - open, 1 - open, open]
          const gathered = share * Math.PI
          near(
            shown({ captured, rough, coated, gathered, probes: one, background: one }),
            one,
            `coat ${coated}, rough ${rough}, ${open} open, ${share} of the sky's light`,
          )
        }
})

test('no step where the captures begin to fade, an occlusion over them and their light past the rays’ bound', () => {
  for (const coated of [false, true]) {
    const at = (open: number) =>
      shown({ captured: [100, 60, 20, open], coated, gathered: 0.05 * Math.PI }, 0.5)
    near(at(0.00101), at(0.00099), `coat ${coated}`, 0.1)
  }
})

/** The byte of `ReflectionView.taps.w`. */
const MAX_RAY_AT = 4 * (REFLECTION_VIEW_AT.taps + 3)
/** The intensity each view's block says the probes hold a ray to (`ReflectionView.taps.w`), the views that say none left out. */
function maxRaysSaid({ gpu }: ReturnType<typeof planarSession>) {
  const blocks = new Map<GPUBuffer, ArrayBuffer>()
  const label = 'Trillion3D reflection view'
  replayIntoCopies(
    blocks,
    gpu.writes.filter(({ buffer }) => buffer.label === label),
  )
  const said = [...blocks.values()].map((b) => new Float32Array(b)[MAX_RAY_AT / 4]!)
  assert.ok(said.length > 1, 'the mirrored view and the main one')
  return said.filter((most) => most)
}

/** How many of the queue's writes laid another value there than its block held. */
function maxRayWrites({ gpu }: ReturnType<typeof planarSession>) {
  const held = new Map<GPUBuffer, number>()
  let changed = 0
  for (const write of gpu.writes) {
    if (write.buffer.label !== 'Trillion3D reflection view') continue
    const bytes = writtenBytes(write).slice()
    const at = MAX_RAY_AT - write.offset
    if (at < 0 || at >= bytes.length) continue
    const value = new DataView(bytes.buffer).getFloat32(at, true)
    if (value !== (held.get(write.buffer) ?? 0)) changed++
    held.set(write.buffer, value)
  }
  return changed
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
    assert.equal(maxRayWrites(session), 1, 'sent once, whatever images follow')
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
