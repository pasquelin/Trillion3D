// The scene stage through the scene's triangles (`reflectionSceneTrace`, `sceneTraceHardware.ts`), the shipped WGSL run as JavaScript
// (`shaderRun`) with the scene trace and the imprints' read standing in as each test says: what the ray asks of the trace, and what it
// answers where it hits, where it leaves the scene, where a bound stopped the trace, and what light the lit image gives a hit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { reflectionTraceShader } from './trace/trace.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import type { Vec3 } from '../../../../math/src/vector/vectorTuple.ts'
import { MISS } from '../../lighting/rays/sceneTrace/sceneTraceHit.fixture.ts'
import { reflectionHitWords } from '../../lighting/reflections/grids.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import { reflectionSceneTraceHardwareWgsl } from './sceneTraceHardware.ts'
import { ALBEDO, HIT, UNCARDED, stage, type Sun } from './sceneTraceHardware.fixture.ts'

test('the ray goes in the eye’s frame, off the surface by the normal bias as far as it leans on it, passing the translucent but the panes the imprints hold, culling the back faces, meeting the first-person stand-ins and what the image’s culling left out', () => {
  const walk = stage({ trace: HIT })
  walk()
  const traced = walk.asked.ray as Record<string, unknown>
  // The ray along +x leans not at all on a normal along +y: the origin is the surface point, less the eye [10, 0, 0].
  assert.deepEqual(
    [traced.origin, traced.direction, traced.flags],
    [[1, 2, 3], [1, 0, 0], 16 | 8 | 64 | 16384 | 65536],
  )
  // Along the normal it leans fully: 1 mm off the surface.
  walk(0, 0.05, [1, 0, 0])
  const leaning = walk.asked.ray as { origin: Vec3 }
  assert.ok(Math.abs(leaning.origin[0] - 1.001) < 1e-6, `${leaning.origin}`)
  assert.deepEqual(leaning.origin.slice(1), [2, 3])
})

test('a ray meets the stand-ins of first-person objects unless it is cast from a first-person pixel', () => {
  const MEET_WORLD_SPACE = 64
  const other = stage({ trace: HIT })
  other()
  // The translucent passed (16) but the panes the imprints hold (65536), the back faces culled (8), the stand-ins met (64), the culled placements met
  // (16384); the walk whole, no other stage answering the ray.
  assert.equal(other.asked.ray!.flags, 16 | 8 | MEET_WORLD_SPACE | 16384 | 65536)
  const first = stage({ trace: HIT })
  first(0, 0.05, [0, 1, 0], true)
  assert.equal(first.asked.ray!.flags, 16 | 8 | 16384 | 65536)
})

test('the ray goes from where the screen stopped knowing it less the pullback, never before its bias, to the longest ray', () => {
  const near = stage({ trace: HIT })
  near(0)
  assert.deepEqual(
    [near.asked.ray!.tMin, near.asked.ray!.tMax],
    [0.001, 200],
    'from the surface: the bias',
  )
  const far = stage({ trace: HIT })
  far(3)
  assert.ok(Math.abs((far.asked.ray!.tMin as number) - (3 - 0.08)) < 1e-6)
  // Nearer than the pullback, the bias holds it.
  const close = stage({ trace: HIT })
  close(0.05)
  assert.equal(close.asked.ray!.tMin, 0.001)
  // To the longest ray, wherever the screen stopped knowing it.
  const longest = stage({ trace: HIT })
  longest(4)
  assert.equal(longest.asked.ray!.tMax, 200)
})

test('a hit answers the light of the imprints of its object at its point, over the ray’s cone at its distance, with the sampling depth bias', () => {
  const walk = stage({ trace: HIT })
  const found = walk(0, 0.02)
  assert.equal(found.fate, 'hit')
  assert.deepEqual([found.answer.hit, found.open, found.work], [true, false, 9])
  assert.deepEqual(found.answer.color, [1, 2, 3])
  assert.ok(Math.abs(found.answer.distance - 2.5) < 1e-5, `${found.answer.distance}`)
  const [imprints, at, normal, radius, bias, hiRes, coord] = walk.asked.imprints as [
    number,
    Vec3,
    Vec3,
    number,
    number,
    boolean,
    number[],
  ]
  // The object the trace named, the table of instances and the cache's placement in turn.
  assert.equal(imprints, 1109)
  // Centimetres: the point 2.5 m along the ray from [11, 2, 3] (the normal bias along y being nothing for this ray), the cone 0.02 of it.
  assert.deepEqual(at, [1350, 200, 300])
  assert.deepEqual(normal, [0, 1, 0])
  assert.ok(Math.abs(radius - 0.02 * 250) < 1e-3, `${radius}`)
  assert.deepEqual([bias, hiRes, coord], [10, true, [5, 6]])
})

test('the record the trace keeps of a hit is four words, five where the hit shading runs (the last the key of its material), and its normal comes back from two 16-bit octahedral coordinates, a slanted one as well', () => {
  assert.equal(reflectionHitWords(false), 4)
  assert.equal(reflectionHitWords(true), 5)
  const slant: Vec3 = [0.6, 0.64, -0.48]
  const walk = stage({ trace: { ...HIT, normal: slant } })
  walk(0, 0.02)
  const [, , normal] = walk.asked.imprints as [number, Vec3, Vec3]
  slant.forEach((c, k) => assert.ok(Math.abs(normal[k]! - c) < 1e-3, `${k}: ${normal[k]}`))
})

test('the lit image a hit may take is read once, for the mark of the hits to light again and for what the hit shows', () => {
  const text = wgslModule(
    reflectionSceneTraceHardwareWgsl(WORD_LIGHT_FORMAT, undefined, undefined, true),
  )
  const hit = text.slice(
    text.indexOf('fn reflectionHardwareHit'),
    text.indexOf('struct ReflectionSceneRay'),
  )
  assert.equal(hit.split('reflectionLitHolds(').length - 1, 1)
  assert.equal(hit.split('reflectionEdgeNoise(').length - 1, 1)
  // Lit again where the lit image does not answer it whole, the two blended by the lit image's weight: no coin toss.
  assert.match(hit, /!light\.valid&&held\.w<1\.0/)
  assert.match(hit, /reflectionSeenFrom\(given,held,at,hit\.normal\)/)
})

test('a hit no imprint lights is lit all the same, never black, a hit; a trace a bound stopped answers what it found: the imprints’ light of a hit it held, the scene left where it held none (kills: reflectionHardwareHit answering the imprints’ black)', () => {
  const dark = stage({ trace: HIT, light: null })(0)
  assert.deepEqual([dark.fate, dark.answer.hit, dark.answer.color], ['hit', true, UNCARDED])
  const stopped = stage({ trace: HIT, complete: false })(0)
  assert.deepEqual(
    [stopped.fate, stopped.answer.hit, stopped.answer.color, stopped.open],
    ['hit', true, [1, 2, 3], false],
    'a stopped trace that held a hit brings the imprints’ light',
  )
  assert.ok(Math.abs(stopped.answer.distance - 2.5) < 1e-5, `${stopped.answer.distance}`)
  const nothing = stage({ trace: MISS, complete: false })(0)
  assert.deepEqual(
    [nothing.fate, nothing.answer.hit, nothing.answer.color, nothing.open],
    ['open', false, [0, 0, 0], true],
    'the ray leaves the scene',
  )
  // No other stage answers a ray the triangles take: their kernel writes every texel it is given.
  assert.doesNotMatch(
    reflectionTraceShader(false, true, 'none', WORD_LIGHT_FORMAT),
    /reflectionWalkStopped/,
  )
})

// Mutants: the size test removed or the screen's (such a hit then casts a shadow ray); the sun added whatever its shadow ray meets, or beside an imprint's light.
/** A grid texel whose hit casts its own ray to the sun: one in sixteen. */
const CASTS = [4, 4] as const

test('a hit on an object too small to hold an imprint, which the screen does not show, takes the sun’s light beside the sky’s where a ray reaches the sun; the other hits seek no sun', () => {
  const lit = (
    sun: Sun | undefined,
    light: Vec3 | null = null,
    normal: Vec3 = [0, 1, 0],
    screen = false,
  ) => {
    const ray = stage({ trace: { ...HIT, normal }, light, sun, screen })
    const { answer, work } = ray(0, 0.05, [0, 1, 0], false, CASTS)
    return { color: answer.color, toSun: ray.asked.toSun, work }
  }
  const near = (color: Vec3, wanted: number[]) =>
    color.forEach((c, i) =>
      assert.ok(Math.abs(c - wanted[i]!) < 0.02 * wanted[i]! + 1e-5, `${color} for ${wanted}`),
    )
  const share = (4 * ALBEDO) / Math.PI
  const sunny = UNCARDED.map((c, i) => c + [1, 0.5, 0.25][i]! * share)
  const small = lit({ half: 0.01 })
  near(small.color, sunny)
  assert.deepEqual(small.toSun!.direction, [0, 1, 0])
  assert.notEqual(
    (small.toSun!.flags as number) & 16384,
    0,
    'it meets the culled, as the mirror’s ray',
  )
  assert.equal(small.toSun!.tMax, 300, 'the scene’s reach, past the longest ray’s')
  assert.equal(small.work, 9, 'the light of its own leaves the steps of the walk alone')
  near(lit({ half: 0.01, blocked: true }).color, UNCARDED)
  const bare = lit({ half: 0.01, blocked: true, casts: false })
  near(bare.color, sunny)
  assert.equal(bare.toSun, undefined, 'a sun that casts no shadow is sought by no ray')
  near(lit({ half: 0.01 }, [1, 2, 3]).color, [1, 2, 3])
  // Its own constant colour, black but for a full red, reflects both lights in place of the average albedo.
  near(lit({ half: 0.01, colour: [1, 0, 0] }).color, [sunny[0]! / ALBEDO, 0, 0])
  // The screen shows it: the lit image lights it, no ray is cast.
  assert.equal(lit({ half: 0.01, shown: true }, null, [0, 1, 0], true).toSun, undefined)
  for (const [sun, normal] of [
    [undefined, [0, 1, 0]],
    [{ half: 5 }, [0, 1, 0]],
    [{ half: 0 }, [0, 1, 0]],
    [{ half: 0.01 }, [0, -1, 0]],
  ] as [Sun | undefined, Vec3][]) {
    const dark = lit(sun, null, normal)
    near(dark.color, UNCARDED)
    assert.equal(dark.toSun, undefined)
  }
})

// Mutant: the imprints read before the lit image, as before (a hit the image shows whole then reads them all the same).
test('a hit the lit image shows whole takes its light and reads no imprint; one it shows in part blends the imprints’ light by its weight; with the screen not traced the imprints alone light it', () => {
  const shown = stage({ trace: HIT, screen: true, held: [4, 5, 6, 1] })
  shown(0, 0.02)
  assert.equal(shown.asked.imprints, undefined, 'no imprint read')
  assert.deepEqual(shown.asked.seen![1], [4, 5, 6, 1], 'the lit image’s light, whole')
  const part = stage({ trace: HIT, screen: true, held: [4, 5, 6, 0.5] })
  part(0, 0.02)
  assert.ok(part.asked.imprints, 'the imprints read')
  assert.deepEqual(
    part.asked.seen!.slice(0, 2),
    [
      [1, 2, 3],
      [4, 5, 6, 0.5],
    ],
    'blended by its weight',
  )
  const unseen = stage({ trace: HIT, held: [4, 5, 6, 1] })
  unseen(0, 0.02)
  assert.ok(unseen.asked.imprints, 'the screen not traced: the imprints')
  assert.equal((unseen.asked.seen![1] as number[])[3], 0, 'no weight of the lit image')
})

test('a ray that hits nothing leaves the scene', () => {
  const open = stage({ trace: MISS })(0)
  assert.equal(open.fate, 'open')
  assert.deepEqual([open.answer.hit, open.open, open.work], [false, true, 9])
  // A ray the screen stopped knowing at a distance goes on past it, to what it hits there.
  const past = stage({ trace: HIT })(4)
  assert.equal(past.fate, 'hit')
  assert.deepEqual([past.answer.hit, past.open], [true, false])
})

test('with the scene traces off nothing is traced: a ray goes whole to what lies past the scene; one past the longest ray too', () => {
  const off = stage({ trace: HIT, traces: false })
  const walked = off(0)
  assert.equal(walked.fate, 'open')
  assert.deepEqual([walked.answer.hit, walked.open, walked.work], [false, true, 0])
  assert.equal(off.asked.ray, undefined)
  const past = stage({ trace: HIT })
  const ended = past(300)
  assert.deepEqual([ended.open, ended.work, past.asked.ray], [true, 0, undefined])
})

test('the far trace of a ray that left the scene begins where it leaves the sphere of the culling radius about the eye, 32/31 of it less 1/31 of the trace', () => {
  const { run } = stage()
  // The eye at [10, 0, 0], a ray from it along +x: it leaves the sphere of 300 m at 300.
  const start = run.reflectionDistantStart([10, 0, 0], [1, 0, 0], 2000)
  assert.ok(Math.abs(start - ((32 / 31) * 300 - 2000 / 31)) < 1e-3, `${start}`)
  // A trace shorter than the 1/31 it is pulled back by leaves no start before the surface.
  assert.equal(run.reflectionDistantStart([10, 0, 0], [1, 0, 0], 10000), 0)
  // A surface outside the sphere starts at itself.
  assert.equal(run.reflectionDistantStart([1000, 0, 0], [1, 0, 0], 2000), 0)
})

test('one texel in sixteen seeks the sun, the ones around take what its ray said', () => {
  type Texel = readonly [number, number]
  // The rays of `before`, the sun then blocked or not as `sun` says at each, one image before where `old`; then the ray of `own`.
  const colourAt = (sun: Sun, before: readonly Texel[], own: Texel = [5, 6], old = false) => {
    const ray = stage({ trace: HIT, light: null, sun })
    const at = (texel: Texel) => ray(0, 0.05, [0, 1, 0], false, texel)
    for (const texel of before) at(texel)
    const cast = !!ray.asked.toSun
    ray.asked.toSun = undefined
    if (old) ray.atImage(1)
    const { answer } = at(own)
    return { cast, own: !!ray.asked.toSun, red: answer.color[0]! }
  }
  const lit = colourAt({ half: 0.01 }, [CASTS])
  assert.deepEqual([lit.cast, lit.own], [true, false], 'it casts none itself')
  assert.ok(lit.red > UNCARDED[0]! + 0.2)
  const dark = { cast: true, own: false, red: UNCARDED[0] }
  assert.deepEqual(colourAt({ half: 0.01, blocked: true }, [CASTS]), dark)
  // None cast around it: nothing is known to hide the sun; neither does a ray of an older image say it.
  const alone = { cast: false, own: false, red: lit.red }
  assert.deepEqual(colourAt({ half: 0.01, blocked: true }, [[5, 5]]), alone)
  // The casts farther away answer where the nearest did not.
  const far = colourAt({ half: 0.01, blocked: true }, [[0, 0]])
  assert.equal(far.red, UNCARDED[0], 'six texels away')
  const old = colourAt({ half: 0.01, blocked: true }, [CASTS], [5, 6], true)
  assert.equal(old.red, lit.red, 'an old answer')
  // A texel that casts keeps its own answer, whatever its neighbours'.
  const sun: Sun = { half: 0.01, blocked: false }
  const ray = stage({ trace: HIT, light: null, sun })
  for (const x of [0, 4]) ray(0, 0.05, [0, 1, 0], false, [x, 0])
  sun.blocked = true
  assert.equal(ray(0, 0.05, [0, 1, 0], false, CASTS).answer.color[0], UNCARDED[0], 'its own')
  // A hit far behind this one says nothing of it.
  const behind: Sun = { half: 0.01, blocked: true, far: 60 }
  const deep = stage({ trace: HIT, light: null, sun: behind })
  deep(0, 0.05, [0, 1, 0], false, CASTS)
  behind.far = undefined
  assert.ok(deep(0, 0.05, [0, 1, 0], false, [5, 6]).answer.color[0]! > UNCARDED[0]! + 0.2)
  // A small thing alone, on ground that casts none: its texel in four casts, and its others take that answer.
  const pebble = colourAt({ half: 0.01, blocked: true }, [[6, 6]], [7, 7])
  assert.deepEqual(pebble, dark, 'in the shadow it stands in')
  assert.equal(colourAt({ half: 0.01, blocked: true }, [CASTS], [6, 6]).own, false, 'not alone')
  // An own ray's round, no pass to the sun after it, writes over a record of this image: its answer stays, but at another depth.
  const round: Sun = { half: 0.01, blocked: true }
  const outline = stage({ trace: HIT, light: null, sun: round })
  const seen = (farther?: number) => {
    outline(0, 0.05, [0, 1, 0], false, CASTS)
    round.far = farther
    outline.run.reflectionSceneHitStore([11, 2, 3], [0, 1, 0], [1, 0, 0], 0, [...CASTS], false)
    round.far = undefined
    return outline.share(CASTS)
  }
  assert.equal(seen(), 0, 'kept')
  assert.equal(seen(60), 1, 'another depth')
  // Every texel says it itself under a sun that casts no shadow.
  assert.equal(colourAt({ half: 0.01, casts: false }, []).red, lit.red)
})
