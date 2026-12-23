// What the caustics' programs do of the sun's light (`causticsWgsl.ts`), the shipped text run in JavaScript: a flat surface
// leaves it even, waves move it without losing any, and the sun's pass reads 1 wherever there is nothing to change.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { wordsOf } from '../../../gpu/core/wordViews.ts'
import { planCaustics } from './causticPlan.ts'
import { waterLevelShader } from '../levels.ts'
import { causticDrawShader, causticReachShader } from './causticsWgsl.ts'
import {
  CAUSTIC_MAP_AT as M,
  CAUSTIC_QUADS,
  CAUSTIC_REACH_AT as R,
  CAUSTIC_REACH_KEPT,
  CAUSTIC_REACH_STEP,
  CAUSTIC_REACH_WORDS,
  CAUSTIC_VIEW_AT as V,
  CAUSTIC_FEET,
  CAUSTIC_WINDOWS,
} from './layout.ts'
import { causticsReadWgsl } from './causticsReadWgsl.ts'
import { emptyPlan, lookDown, sheet, wavesAt } from './plan.fixture.ts'

/** The read the sun's pass holds, alone. */
const readShader = () =>
  wgslModule(causticsReadWgsl({ map: 0, view: 1, texture: 2, sampler: 3, reach: 4 }))

type V2 = [number, number]
type V4 = [number, number, number, number]
const POOL = [-6, 0, -6, 6, 0, 6]

/** The plan of a pool under `amplitude` metres of waves, and the uniform its programs read. */
function planned(amplitude = 0.05, items = [sheet(POOL, wavesAt(0, amplitude))]) {
  const plan = emptyPlan()
  planCaustics(plan, lookDown(items))
  const { map, view } = plan
  const vec = (from: Float32Array, at: number, n: number) => [...from.subarray(at, at + n)]
  const causticMap = {
    slices: vec(map, M.slices, 4),
    windows: Array.from({ length: CAUSTIC_WINDOWS }, (_, k) => vec(map, M.windows + 4 * k, 4)),
    sun: vec(map, M.sun, 4),
    shear: vec(map, M.shear, 2),
    waves: wordsOf(map)[M.waves]!,
  }
  const causticView = {
    foot: vec(view, V.foot, 4),
    feet: Array.from({ length: CAUSTIC_FEET }, (_, k) => vec(view, V.feet + 4 * k, 4)),
    eye: vec(view, V.eye, 2),
    pixel: vec(view, V.pixel, 2),
    level: view[V.level]!,
    fade: view[V.fade]!,
  }
  return { plan, causticMap, causticView }
}

/** Where the light that meets a rest point falls, and the rest point it would have crossed (`causticLanding`). */
function landingOf({ plan, causticMap }: ReturnType<typeof planned>, waves = causticMap.waves) {
  const { causticLanding } = shaderRun<{
    causticLanding(layer: number, at: V2, depth: number): V4
  }>(causticDrawShader(), ['causticLanding'], {
    causticMap: { ...causticMap, waves },
    positions: plan.waves,
  })
  // Through the near window's waves.
  return (at: V2, depth: number) => causticLanding(0, at, depth)
}

const area = (a: V4, b: V4, c: V4, at: number) =>
  ((b[at] - a[at]) * (c[at + 1] - a[at + 1]) - (b[at + 1] - a[at + 1]) * (c[at] - a[at])) / 2

test('under a flat surface the light falls where it would have, at every depth', () => {
  const landing = landingOf(planned(), 0)
  for (const depth of [0, 0.5, 3, 12])
    for (const at of [
      [0, 0],
      [1.25, -2.5],
    ] as V2[]) {
      const [x, z, sx, sz] = landing(at, depth)
      assert.ok(Math.hypot(x - at[0], z - at[1]) < 1e-5 && sx === at[0] && sz === at[1], `${depth}`)
    }
})

test('the light is what the drawn surface catches: its point carried back along the sun', () => {
  const water = planned()
  const landing = landingOf(water),
    { waveModel } = wavesAt(0),
    [sunX, sunY, sunZ] = water.causticMap.sun as V4,
    { origin } = water.plan
  const moved = [0, 0, 0]
  for (const at of [
    [0.3, 0.2],
    [1.1, -0.7],
    [-2, 1.9],
  ] as V2[]) {
    // The wave the physics and the drawn mesh read, at the same point of the world.
    waveModel.offset(at[0] + origin[0]!, at[1] + origin[1]!, moved)
    const [, , x, z] = landing(at, 2)
    const back = moved[1]! / sunY
    assert.ok(Math.abs(x - (at[0] + moved[0]! - sunX * back)) < 1e-5, `x at ${at.join()}`)
    assert.ok(Math.abs(z - (at[1] + moved[2]! - sunZ * back)) < 1e-5, `z at ${at.join()}`)
  }
})

test('waves gather the light on some of the floor and take it from the rest, none lost', () => {
  const landing = landingOf(planned())
  // A square both waves close over: what it catches of the sun is its own area, whatever they do.
  const side = 6,
    n = 48
  for (const depth of [1, 4]) {
    const points = Array.from({ length: (n + 1) ** 2 }, (_, k) =>
      landing([((k % (n + 1)) * side) / n, (Math.floor(k / (n + 1)) * side) / n], depth),
    )
    let light = 0,
      floor = 0,
      brightest = 0,
      darkest = Infinity
    for (let row = 0; row < n; row++)
      for (let column = 0; column < n; column++) {
        const k = row * (n + 1) + column
        for (const [a, b, c] of [
          [k, k + 1, k + n + 1],
          [k + 1, k + n + 2, k + n + 1],
        ]) {
          const caught = Math.abs(area(points[a!]!, points[b!]!, points[c!]!, 2)),
            lit = area(points[a!]!, points[b!]!, points[c!]!, 0)
          light += caught
          floor += lit
          brightest = Math.max(brightest, caught / Math.abs(lit))
          darkest = Math.min(darkest, caught / Math.abs(lit))
        }
      }
    assert.ok(Math.abs(light / side ** 2 - 1) < 1e-3, `depth ${depth}: ${light / side ** 2}`)
    assert.ok(Math.abs(floor / side ** 2 - 1) < 1e-3, 'spread over the same floor')
    assert.ok(brightest > 1.5 && darkest < 0.9, `depth ${depth}: ${darkest} to ${brightest}`)
  }
})

/** The share of the sun a point from the eye receives (`causticShare`), over a map that holds `held` everywhere. */
function shareOf(held: V4, water = planned(), used = 15) {
  const reads: { layer: number; level: number }[] = []
  const { causticShare } = shaderRun<{ causticShare(P: number[]): number }>(
    readShader(),
    ['causticShare'],
    {
      causticMap: water.causticMap,
      causticView: water.causticView,
      causticReach: Uint32Array.from({ length: CAUSTIC_REACH_WORDS }, (_, k) =>
        k < 16 ? 0 : used,
      ),
      causticTexture: 0,
      causticLinear: 0,
      textureSampleLevel: (_t: unknown, _s: unknown, _uv: V2, layer: number, level: number) => {
        reads.push({ layer, level })
        return held
      },
    },
  )
  return { share: causticShare, reads }
}

test('the pattern is read under the water alone, and fades out with the depth', () => {
  const { share } = shareOf([2, 2, 2, 2])
  // The eye is four metres over the water.
  assert.equal(share([0, -3.9, 0]), 1, 'above the water')
  assert.equal(share([7, -5, 0]), 1, 'beside it')
  assert.equal(share([0, -16.1, 0]), 1, 'past the depth it fades out at')
  assert.ok(share([0, -4.01, 0]) < 1.02, 'even at the surface')
  const shallow = share([0, -6, 0]),
    deep = share([0, -14, 0])
  assert.ok(shallow > 1.9 && deep > 1 && deep < shallow, `${shallow}, ${deep}`)
})

test('the dry ground between two basins of one level reads no pattern, each basin does', () => {
  const waves = wavesAt(0)
  const water = planned(0.05, [
    sheet([-6, 0, -6, -2, 0, 6], waves),
    sheet([2, 0, -6, 6, 0, 6], waves),
  ])
  const { share } = shareOf([2, 2, 2, 2], water)
  assert.equal(share([0, -6, 0]), 1, 'between them')
  for (const x of [-4, 4]) assert.ok(share([x, -6, 0]) > 1.5, `the basin at ${x}`)
})

test('a map of even light leaves the sun as it is at every depth', () => {
  const { share } = shareOf([1, 1, 1, 1])
  for (const y of [-4.2, -5, -9, -15]) assert.ok(Math.abs(share([0.3, y, 0.8]) - 1) < 1e-6)
})

test('a point farther from the camera or deeper reads a coarser level', () => {
  const water = planned()
  const levelAt = (P: number[], pixel = water.causticView.pixel) => {
    const { share, reads } = shareOf([2, 2, 2, 2], {
      ...water,
      causticView: { ...water.causticView, pixel },
    })
    share(P)
    return reads.at(-1)!.level
  }
  assert.ok(levelAt([0, -5, 0]) < levelAt([0, -14, 0]))
  assert.ok(levelAt([0, -5, 0]) < levelAt([0, -5, 0], [0.1, 0]))
})

test('two slices blended keep the contrast a single one shows; a slice not drawn reads even light', () => {
  const water = planned()
  // Between the first slice and the second, 1.5 and 3 m down under a pattern that fades out at 12 m.
  const P = [0, -6.25, 0]
  const fade = 1 - (2.25 / 12) ** 2
  const { share } = shareOf([1.5, 1.5, 1, 1], water)
  const boost = (share(P) - 1) / (0.5 * fade)
  assert.ok(boost > 1.1 && boost < 1.2, `${boost}`)
  assert.equal(shareOf([0, 0, 0, 0], water, 0).share(P), 1)
})

/** The images' search for the slices `point` shows, over one square of 8 by 8 pixels, and what it left (`reach`). */
function searchOf(water: ReturnType<typeof planned>, point: (pixel: number[]) => number[]) {
  const reach = new Uint32Array(CAUSTIC_REACH_WORDS)
  const run = shaderRun<{ csCausticMark(id: number[]): void; csCausticList(): void }>(
    causticReachShader(),
    ['csCausticMark', 'csCausticList'],
    {
      causticMap: water.causticMap,
      causticView: { ...water.causticView, rect: [0, 0, 8, 8], size: [8, 8], toScene: 0 },
      causticReach: reach,
      causticPoint: point,
      causticDepth: 0,
    },
  )
  const image = () => {
    reach.fill(0, R.used, R.used + CAUSTIC_WINDOWS)
    run.csCausticMark([0, 0, 0])
    run.csCausticList()
    return reach[R.used]!
  }
  return { reach, images: (count: number) => Array.from({ length: count }, image) }
}

test('an image draws the slices its floor lies between, in the window it reads, and no other', () => {
  const water = planned()
  const marked = (depth: number, x = 0) => {
    const { reach, images } = searchOf(water, () => [x, -4 - depth, 0, 1])
    images(1)
    return [0, 1].map((window) => {
      const count = reach[window * 4 + 1]! / CAUSTIC_QUADS
      return [...reach.subarray(8 + window * 4, 8 + window * 4 + count)]
    })
  }
  assert.deepEqual(marked(2), [[0, 1], []])
  assert.deepEqual(marked(8), [[2, 3], []])
  assert.deepEqual(marked(1), [[0], []], 'over the first slice, the surface is the other')
  assert.deepEqual(marked(-1), [[], []], 'out of the water')
  assert.deepEqual(marked(2, 5.9)[1], [0, 1], 'past the near window, the far one')
})

test('what one pixel of a square shows lights its slices within a round of images, and they do not blink', () => {
  let shows = true
  const { images } = searchOf(planned(), ([x, y]) =>
    shows && x === 5 && y === 2 ? [0, -6, 0, 1] : [0, 0, 0, 0],
  )
  images(CAUSTIC_REACH_STEP ** 2)
  assert.deepEqual(new Set(images(300)), new Set([3]))
  shows = false
  assert.equal(images(CAUSTIC_REACH_KEPT + 1).at(-1), 0, 'let go once nothing shows them')
})

test('no program mixes a shift with a bitwise operator without parentheses, which a device refuses', () => {
  const operand = String.raw`[\w.]+(?:\([^()]*\)|\[[^\]]*\])?`
  const mixed = new RegExp(
    `${operand}\\s*(?:<<|>>)\\s*${operand}\\s*[&|^](?![&|])|[^&|][&|^]\\s*${operand}\\s*(?:<<|>>)`,
  )
  assert.match('if((used>>slice&1u)==0u)', mixed)
  assert.match('a = b & c << 2u', mixed)
  assert.doesNotMatch('if(((used>>slice)&1u)==0u)', mixed)
  for (const shader of [causticDrawShader, causticReachShader, waterLevelShader, readShader])
    assert.doesNotMatch(shader(), mixed)
})

test('the sun the caustics are made for is multiplied by them, at a point of the world, and no other', () => {
  const water = planned(),
    camera = [100, 4, -30]
  const run = (causticView: object) =>
    shaderRun<{ causticSunShare(layer: number, P: number[]): number }>(
      readShader(),
      ['causticSunShare'],
      {
        causticMap: water.causticMap,
        causticView,
        causticReach: new Uint32Array(CAUSTIC_REACH_WORDS).fill(15),
        causticTexture: 0,
        causticLinear: 0,
        textureSampleLevel: () => [2, 2, 2, 2],
      },
    ).causticSunShare
  const share = run({ ...water.causticView, camera })
  assert.ok(share(0, [100, -2, -30]) > 1.9)
  assert.equal(share(1, [100, -2, -30]), 1)
  // The stand-in of an image that drew none: uniforms of zeros.
  const zero = [0, 0, 0, 0]
  const none = { foot: zero, eye: zero, pixel: zero, level: 0, fade: 0, camera: zero }
  for (const P of [
    [0, 0, 0],
    [0, -3, 0],
    [2, -5, 1],
  ])
    assert.equal(run(none)(0, P), 1)
})
