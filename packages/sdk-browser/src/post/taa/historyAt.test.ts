// A pixel that slides none reads its own texel of the last image's frame (`historyAt`, the history
// update's past): one load of colour and one of validity where the Catmull-Rom took ten filtered taps
// (#1598). At a texel's centre the Catmull-Rom's other taps weigh none and its centre tap falls on the
// texel, so the read is the same, bit for bit, where the centre's coordinate is exact; the update
// takes it where the pixel slides under `OWN_TEXEL_SLIDE` — a still vector decodes to some 1e-14 of
// the screen, never to zero — and is not resurrected, the Catmull-Rom elsewhere.
// The shipped texts (`taaResolveShader`), the fixture's textures (`stillView.fixture.ts`).
// Mutants, each red here, in `resolveWgsl.ts`:
// `s/let ownTexel=\(slid<\$\{wgslF32\(2 \* OWN_TEXEL_SLIDE\)\}\)&&!resurrected;/let ownTexel=false;/`
// (never its own), `s/OWN_TEXEL_SLIDE\)\}\)&&!resurrected;/OWN_TEXEL_SLIDE)});/` (a resurrected
// pixel's own texel of the last frame); in `historyWgsl.ts` `s/^export const OWN_TEXEL_SLIDE = 2 \*\* -21$/export const OWN_TEXEL_SLIDE = 2 ** -3/`
// (a slide followed no longer), `s/color\.rgb\*\$\{F\}\(view\.preExposure\.x\),color\.a/color.rgb,color.a/`
// (the light not brought to this image's), `s/\$\{V4\}\(textureLoad\(validityHistory,hp,0\)\)\)/${V4}(1.0))/`
// (no validity).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { REJECTION_BITS } from './rejectionBits.ts'
import { taaResolveShader } from './resolveWgsl.ts'
import { runImages, texture, type StillRun, type Texel } from './stillView.fixture.ts'

const SHIPPED = taaResolveShader()
/** The history's size, a power of two each way: every texel's centre is exact. */
const WIDTH = 16,
  HEIGHT = 8

type Past = { color: Texel; tag: Texel }
type Reads = {
  catmullRomTaps: (
    uv: number[],
    size: number[],
    inv: number[],
  ) => { uv: number[][]; weight: number[] }
  historyAt: (hp: number[]) => Past
  historyRead: (uv: number[], resurrected: boolean) => Past
}

test("the Catmull-Rom at a texel's centre weighs its texel alone, its centre tap on it", () => {
  const { catmullRomTaps } = shaderRun<Reads>(SHIPPED, ['catmullRomTaps'], {})
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      const centre = [(x + 0.5) / WIDTH, (y + 0.5) / HEIGHT]
      const taps = catmullRomTaps(centre, [WIDTH, HEIGHT], [1 / WIDTH, 1 / HEIGHT])
      assert.ok(
        taps.weight.every((w, k) => w === [0, 0, 1, 0, 0][k]),
        `(${x}, ${y}): ${taps.weight}`,
      )
      assert.deepEqual(taps.uv[2], centre)
    }
})

test("a still pixel's own texel is the Catmull-Rom's read at its centre, the light brought to this image's, bit for bit", () => {
  const color = texture(WIDTH, HEIGHT, (x, y) => [
    0.1 + 0.03 * x,
    0.2 + 0.05 * y,
    0.7 - 0.02 * x,
    1,
  ])
  const validity = texture(WIDTH, HEIGHT, (x, y) => [0.3 + 0.04 * x + 0.01 * y, 0, 0, 0])
  const { historyAt, historyRead } = shaderRun<Reads>(SHIPPED, ['historyAt', 'historyRead'], {
    view: {
      viewport: [WIDTH, HEIGHT, 1 / WIDTH, 1 / HEIGHT],
      preExposure: [1.75, 1, 0, 0],
      resurrection: [0, 0.5, 0, 0],
      // The validity read by the five taps, as the colour (`validityRead`).
      reads: [0, 0, 0, 0],
    },
    history: color,
    validityHistory: validity,
    historyResurrected: color,
    validityResurrected: validity,
    historySampler: {},
    textureSampleLevel: (t: ReturnType<typeof texture>, _s: unknown, uv: number[]) => t.sample(uv),
  })
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      const centre = [(x + 0.5) / WIDTH, (y + 0.5) / HEIGHT]
      assert.deepEqual(historyAt([x, y]), historyRead(centre, false), `(${x}, ${y})`)
    }
})

/** The update over a still wall (`runImages`): a whole history, the analysis's words `words`, the
 *  vector `vector`, the functions `stubs` stand in for. */
const still = (stubs: Record<string, unknown>, more: Partial<StillRun> = {}) =>
  runImages(
    {
      history: [WIDTH, HEIGHT],
      render: [WIDTH / 2, HEIGHT / 2],
      scene: (x) => [x < 4 ? 0.05 : 0.6, 0.6, 0.6, 1],
      words: [1, 1, 0, 0],
      colour: [0.6, 0.6, 0.6, 1],
      validity: 1,
      pixels: Array.from({ length: WIDTH }, (_, x) => [x, 3] as const),
      images: 3,
      stubs,
      ...more,
    },
    SHIPPED,
  )
const refused = (name: string) => () => {
  throw new Error(`${name} read`)
}

test('the update reads a still pixel at its own texel, a sliding or resurrected one by the Catmull-Rom', () => {
  assert.doesNotThrow(() => still({ historyRead: refused('the Catmull-Rom') }), 'still')
  assert.doesNotThrow(
    // A sixtieth of a history pixel an image.
    () => still({ historyAt: refused('its own texel') }, { vector: [1e-3, 0] }),
    'sliding',
  )
  assert.doesNotThrow(
    () =>
      still(
        { historyAt: refused('its own texel') },
        { words: [1, 1, 0, REJECTION_BITS.resurrected / 255] },
      ),
    'resurrected',
  )
})

test("a still view updated by its own texels stores what the Catmull-Rom at each pixel's centre stores, bit for bit", () => {
  // The update that reads every pixel by the Catmull-Rom at its own centre.
  const filtered = SHIPPED.replace(
    /let ownTexel=\(slid<[^)]*\)&&!resurrected;/,
    'let ownTexel=false;',
  ).replace('historyRead(prevUv,resurrected)', 'historyRead(uv,resurrected)')
  assert.ok(filtered.includes('let ownTexel=false;'), 'the choice the run replaces')
  assert.ok(filtered.includes('historyRead(uv,resurrected)'), 'the read the run replaces')
  const run = (program: string) =>
    runImages(
      {
        history: [WIDTH, HEIGHT],
        render: [WIDTH / 2, HEIGHT / 2],
        scene: (x) => [x >= 3.6 && x < 3.9 ? 0.03 : 0.6, 0.6, 0.6, 1],
        words: [1, 1, 0, 0],
        colour: [0.6, 0.6, 0.6, 1],
        validity: 1,
        fresh: true,
        pixels: Array.from({ length: WIDTH }, (_, x) => [x, 3] as const),
        images: 12,
      },
      program,
    )
  const own = run(SHIPPED),
    taps = run(filtered)
  assert.deepEqual(own.colours, taps.colours)
  assert.deepEqual(own.validities, taps.validities)
})
