// The history's validity read back by one bilinear tap (`validityRead`, `view.reads.x`, the setting
// `temporalHistoryValidityBilinear`) where the colour keeps its five Catmull-Rom taps: four texture
// reads fewer a moving display pixel. Off, the update is the five taps' to the bit; on, the validity
// read differs from theirs by `VALIDITY_TAP_BOUND` of the step it meets at most, by none at a texel's
// centre, and the colour stays held to the kernel's box: a moving edge leaves no ghost.
// The shipped texts (`taaResolveShader`), the fixture's textures (`stillView.fixture.ts`).
// Mutants, each red here, in `historyWgsl.ts`: `s/if(view.reads.x!=0.0)/if(true)/` (always one
// tap), `s/if(view.reads.x!=0.0)/if(false)/` (never),
// `s/tag=validityRead\${S}(validityResurrected,/tag=validityRead${S}(validityHistory,/` (a resurrected
// pixel's validity of the last frame).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { VALIDITY_TAP_BOUND } from './historyWgsl.ts'
import { taaResolveShader } from './resolveWgsl.ts'
import { runImages, texture, type StillRun, type Texel } from './stillView.fixture.ts'

const SHIPPED = taaResolveShader()
const WIDTH = 16,
  HEIGHT = 8

type Taps = { uv: number[][]; weight: number[] }
type Past = { color: Texel; tag: Texel }
type Reads = {
  catmullRomTaps: (uv: number[], size: number[], inv: number[]) => Taps
  historyRead: (uv: number[], resurrected: boolean) => Past
}

/** The weight each texel takes in bilinear reads of `taps` (coordinates and weights). */
function texelWeights(taps: { uv: number[][]; weight: number[] }) {
  const weights = new Map<string, number>()
  taps.uv.forEach((uv, k) => {
    const x = uv[0] * WIDTH - 0.5,
      y = uv[1] * HEIGHT - 0.5
    const x0 = Math.floor(x),
      y0 = Math.floor(y)
    for (const [dx, wx] of [
      [0, 1 - (x - x0)],
      [1, x - x0],
    ])
      for (const [dy, wy] of [
        [0, 1 - (y - y0)],
        [1, y - y0],
      ]) {
        const key = `${x0 + dx} ${y0 + dy}`
        weights.set(key, (weights.get(key) ?? 0) + taps.weight[k] * wx * wy)
      }
  })
  return weights
}

/** The most the two reads differ by over every field of values in [0, 1]: the weight one gives
 *  the texels beyond the other's, both summing to one. */
function widestDifference(a: Map<string, number>, b: Map<string, number>) {
  let beyond = 0
  for (const key of new Set([...a.keys(), ...b.keys()]))
    beyond += Math.max(0, (a.get(key) ?? 0) - (b.get(key) ?? 0))
  return beyond
}

test("the one tap differs from the five by VALIDITY_TAP_BOUND of a step at most, met at a texel's corner, none at its centre", () => {
  const { catmullRomTaps } = shaderRun<Reads>(SHIPPED, ['catmullRomTaps'], {})
  const size = [WIDTH, HEIGHT],
    inv = [1 / WIDTH, 1 / HEIGHT]
  let widest = 0
  const steps = 64
  for (let i = 0; i <= steps; i++)
    for (let j = 0; j <= steps; j++) {
      const point = [8 + i / steps, 4 + j / steps]
      const uv = [point[0] / WIDTH, point[1] / HEIGHT]
      const five = texelWeights(catmullRomTaps(uv, size, inv))
      const one = texelWeights({ uv: [uv], weight: [1] })
      const difference = widestDifference(five, one)
      widest = Math.max(widest, difference)
      if (i === steps / 2 && j === steps / 2) assert.ok(difference < 1e-12, 'at the centre')
    }
  assert.ok(Math.abs(widest - VALIDITY_TAP_BOUND) < 1e-9, `${widest}`)
})

/** The history's reads of `validity` (one value a texel) at the setting `reads`, through a
 *  filtering sampler. */
function reads(validity: (x: number, y: number) => number, reads: number) {
  const color = texture(WIDTH, HEIGHT, () => [0.5, 0.5, 0.5, 1])
  const tags = texture(WIDTH, HEIGHT, (x, y) => [validity(x, y), 0, 0, 0])
  const other = texture(WIDTH, HEIGHT, () => [0, 0, 0, 0])
  return shaderRun<Reads>(SHIPPED, ['historyRead'], {
    view: {
      viewport: [WIDTH, HEIGHT, 1 / WIDTH, 1 / HEIGHT],
      preExposure: [1, 1, 0, 0],
      resurrection: [0, 1, 0, 0],
      reads: [reads, 0, 0, 0],
    },
    history: color,
    validityHistory: tags,
    historyResurrected: color,
    validityResurrected: other,
    historySampler: {},
    textureSampleLevel: (t: ReturnType<typeof texture>, _s: unknown, uv: number[]) =>
      t.bilinear(uv),
  }).historyRead
}

test('the validity read by one tap stays within the bound of the five, equal at the centres, of the frame read', () => {
  const step = (x: number, y: number) => (x + y >= 12 ? 1 : 0.2)
  const five = reads(step, 0),
    one = reads(step, 1)
  for (let y = 1; y < 2 * HEIGHT - 1; y++)
    for (let x = 1; x < 2 * WIDTH - 1; x++) {
      const uv = [(x + 0.5) / (2 * WIDTH), (y + 0.5) / (2 * HEIGHT)]
      const a = five(uv, false).tag[0],
        b = one(uv, false).tag[0]
      assert.ok(Math.abs(a - b) <= VALIDITY_TAP_BOUND * 0.8 + 1e-6, `(${x}, ${y}): ${a} ${b}`)
      // A resurrected pixel reads the frame it is resurrected from: none here.
      assert.equal(one(uv, true).tag[0], 0)
    }
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      const centre = [(x + 0.5) / WIDTH, (y + 0.5) / HEIGHT]
      assert.equal(one(centre, false).tag[0], five(centre, false).tag[0], `(${x}, ${y})`)
    }
})

/** A moving run over a lit wall with a dark line, its history of a colour the scene never shows
 *  (`ghost`), whole on one side of a diagonal and nearly empty on the other, read through a
 *  filtering sampler, the setting `reads`. */
function movingRun(program: string, reads: number) {
  const ghost = [2, 0.1, 0.1, 1]
  const run: StillRun = {
    history: [WIDTH, HEIGHT],
    render: [WIDTH / 2, HEIGHT / 2],
    scene: (x) => [x >= 3.6 && x < 4.4 ? 0.03 : 0.6, 0.6, 0.6, 1],
    words: [1, 0, 0, 0],
    // Three tenths of a history pixel an image across, a sixth down.
    vector: [0.6 / WIDTH, 0.3 / HEIGHT],
    colour: ghost,
    validity: 1,
    from: {
      color: texture(WIDTH, HEIGHT, () => ghost),
      validity: texture(WIDTH, HEIGHT, (x, y) => [x + 2 * y >= 14 ? 1 : 0.1, 0, 0, 0]),
    },
    pixels: Array.from({ length: WIDTH * HEIGHT }, (_, i) => [i % WIDTH, i >> 4] as const),
    images: 6,
    reads: [reads, 0, 0, 0],
    bilinear: true,
  }
  return runImages(run, program)
}

test('off, the update is the five taps’ to the bit', () => {
  const branch = /if\(view\.reads\.x!=0\.0\)\{return [^}]*\}/
  assert.match(SHIPPED, branch, 'the branch the run removes')
  const before = SHIPPED.replace(branch, '')
  const off = movingRun(SHIPPED, 0),
    today = movingRun(before, 0)
  assert.deepEqual(off.colours, today.colours)
  assert.deepEqual(off.validities, today.validities)
})

test('on, a moving history stays held to the kernel’s box: no ghost, its validity near the five taps’', () => {
  const off = movingRun(SHIPPED, 0),
    on = movingRun(SHIPPED, 1)
  let differs = false
  on.colours.forEach((image, n) =>
    image.forEach((colour, p) => {
      // The ghost's red, which the scene never shows, never passes the box of the image's samples.
      for (let c = 0; c < 3; c++)
        assert.ok(colour[c] <= 0.6 + 2 ** -9 && colour[c] >= 0.03 - 2 ** -9, `${n} ${p} ${colour}`)
      differs ||= on.validities[n][p] !== off.validities[n][p]
    }),
  )
  assert.ok(differs, 'the one tap read the validity')
  // The first image reads the same history both ways: its validity apart by the read's bound of the
  // history's step (0.9) and the store's rounding up.
  on.validities[0].forEach((v, p) =>
    assert.ok(Math.abs(v - off.validities[0][p]) <= VALIDITY_TAP_BOUND * 0.9 + 1 / 255, `${p}`),
  )
})
