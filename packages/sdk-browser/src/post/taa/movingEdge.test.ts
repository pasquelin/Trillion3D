// A dark box moving over a light background keeps no light rim on its border (#1598): the history
// update's box holds, on a moving edge, the samples of the surface the pixel follows alone
// (`otherSurface`, `resolveWgsl.ts`), so the background's light history its border pixels read
// where the box's border was the image before — half box, half background — is clamped to the box.
// The background's pixels, a far texel's among them, keep the box they had: the edge's
// anti-aliasing. Where nothing moves apart — a still image, or every surface moving alike — the
// update is the one it was, bit for bit. The update runs in JavaScript from the shipped text.
// Mutants, each red here: the box of the five samples kept on a moving edge (`otherSurface`
// returning 0: the rim stays); a far texel taken for another surface whatever its vector
// (`otherSurface` returning `far`: the background next to it loses its box); one taken by its
// vector alone (`otherSurface` returning `differs`: the far texel's own pixels lose theirs).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { historySampleLaws } from './historyWgsl.ts'
import { taaResolveShader } from './resolveWgsl.ts'

/** The history's side and the render grid's: one workgroup of the plain program, ratio one. */
const SIDE = 8
type Texel = number[]

/** A texture of the grid whose texel at column `x` is `fill(x)`: a load, a store, and a sample at
 *  the texel a coordinate falls in — the history is read at texels' centres, where the
 *  Catmull-Rom's other taps weigh none. */
const texture = (fill: (x: number) => Texel) => {
  const texels = Array.from({ length: SIDE * SIDE }, (_, i) => [...fill(i % SIDE)])
  const at = (p: number[]) => {
    const [x, y] = p.map((v) => Math.min(Math.max(v, 0), SIDE - 1))
    return texels[y * SIDE + x]
  }
  return {
    texels,
    size: [SIDE, SIDE],
    load: (p: number[]) => at(p),
    sample: (uv: number[]) => at(uv.map((u) => Math.floor(u * SIDE))),
    store: (p: number[], value: Texel) => void (texels[p[1] * SIDE + p[0]] = [...value]),
  }
}
type Texture = ReturnType<typeof texture>

/** The background, the box, and the far texel beside the box, its anti-aliased edge. */
const LIGHT = [0.5, 0.5, 0.5, 1]
const DARK = [0.05, 0.05, 0.05, 1]
const grey = (share: number) => [0, 1, 2].map((c) => LIGHT[c] * share + DARK[c] * (1 - share))
const EDGE = [...grey(0.7), 1]
/** The box covers the columns from 3 on; the far texel beside it is column 2. */
const BOX = 3,
  FAR = 2
const NOW = (x: number) => (x >= BOX ? DARK : x === FAR ? EDGE : LIGHT)
/** The history, the box one column further right: column 4 its border then, half box, half
 *  background — the Catmull-Rom read across the silhouette —, column 1 a background a touch darker
 *  than the image, which only the far texel's colour holds in the box. */
const PAST = (x: number) =>
  x >= BOX + 2 ? DARK : x === BOX + 1 ? [...grey(0.6), 1] : x === 1 ? [...grey(0.9), 1] : LIGHT

/** The box moving one render pixel left an image (device units), the background still. */
const LEFT = [-2 / SIDE, 0]
const STILL = [0, 0]
/** A reprojection word: its edge byte (`reprojectionEdge`), 255 where the texel took no other's
 *  motion. */
const word = (edge: number) => Math.round(edge * 255) << 8

/** What a scene gives the update at each column: the vector its texel follows and its word. */
type Motion = { vector: (x: number) => number[]; edge: (x: number) => number }
/** The box moving over the still background: the far texel took the box's motion, its own none. */
const MOVING: Motion = {
  vector: (x) => (x >= FAR ? LEFT : STILL),
  edge: (x) => (x === FAR ? 0 : 1),
}
/** Every surface moving alike (the camera's motion alone): nothing moves apart. */
const ALIKE: Motion = { vector: () => LEFT, edge: () => 1 }
/** Nothing moves. */
const NONE: Motion = { vector: () => STILL, edge: () => 1 }

const LAWS = historySampleLaws(1)
/** What the reprojection field reads, never called: the field is off (`view.fraction.w`). */
const FIELD_OFF = Object.fromEntries(
  [
    'decodeReprojectionOffset',
    'decodeReprojectionBoundary',
    'historyWithinBoundary',
    'decodeReprojectionJacobian',
    'reprojectionUpscale',
    'screenVelocity',
  ].map((name) => [
    name,
    () => {
      throw new Error(`${name}: the field is off`)
    },
  ]),
)

/** The pass's uniform: the grid's sizes, the history's laws, the shading grid of step 1, no jitter,
 *  whether surfaces may move apart (`layers.z`); every other field none. */
const viewOf = (apart: number) =>
  new Proxy<Record<string, number[]>>(
    {
      viewport: [SIDE, SIDE, 1 / SIDE, 1 / SIDE],
      render: [SIDE, SIDE, 1 / SIDE, 1 / SIDE],
      history: [LAWS.samples, LAWS.hysteresis, LAWS.rejectedDrop, LAWS.movingDrop],
      fraction: [LAWS.speedInverse, 1, 0, 0],
      shadingStep: [1, 1, SIDE, SIDE],
      preExposure: [1, 1, 0, 0],
      layers: [0, 0, apart, 0],
    },
    { get: (fields, name: string) => fields[name] ?? [0, 0, 0, 0] },
  )

type Update = {
  resolve: (wg: number[], lane: number) => void
  encodeVector: (v: number[]) => number
}

const PROGRAM = taaResolveShader()

/** One image of the update over the scene moving by `motion`, surfaces apart or not (`apart`), from
 *  a whole history of `PAST`, the clamp applied (no lift): the colours it wrote. */
function image(motion: Motion, apart: number) {
  const past = { color: texture(PAST), validity: texture(() => [1, 0, 0, 0]) }
  const next = { color: texture(() => [0, 0, 0, 0]), validity: texture(() => [0, 0, 0, 0]) }
  const vectors: number[] = []
  const { resolve, encodeVector } = shaderRun<Update>(PROGRAM, ['resolve', 'encodeVector'], {
    ...FIELD_OFF,
    view: viewOf(apart),
    history: past.color,
    validityHistory: past.validity,
    historyResurrected: past.color,
    validityResurrected: past.validity,
    historySampler: {},
    historyOut: next.color,
    validityOut: next.validity,
    viewOut: texture(() => [0, 0, 0, 0]),
    reprojected: texture((x) => [word(motion.edge(x)), 0, 0, 0]),
    vectors: { load: (p: number[]) => [vectors[Math.min(Math.max(p[0], 0), SIDE - 1)], 0, 0, 0] },
    sceneColorAt: (p: number[]) => [...NOW(Math.min(Math.max(p[0], 0), SIDE - 1))],
    analysisAt: () => [1, 0, 0, 0],
    textureSampleLevel: (t: Texture, _sampler: unknown, uv: number[]) => t.sample(uv),
    textureStore: (t: Texture, p: number[], value: Texel) => t.store(p, value),
  })
  for (let x = 0; x < SIDE; x++) vectors.push(encodeVector(motion.vector(x)))
  for (let lane = 0; lane < SIDE * SIDE; lane++) resolve([0, 0, 0], lane)
  return next.color.texels
}

/** The columns of row 4 in `texels`. */
const row = (texels: Texel[]) => texels.slice(4 * SIDE, 5 * SIDE)

test("a dark box moving over a light background keeps no light rim on its border: its pixels' box is its own", () => {
  const before = row(image(MOVING, 0)),
    after = row(image(MOVING, 1))
  const rim = DARK[0] + 0.1 * (LIGHT[0] - DARK[0])
  // The five samples' box spans the far texel's light: the border's light history passes it.
  assert.ok(before[BOX][0] > 0.2, `the border without the rule: ${before[BOX][0]}`)
  assert.ok(after[BOX][0] < rim, `the border: ${after[BOX][0]}, under ${rim}`)
  // The box's inside and the background, the far texel's pixels among them, are as they were.
  for (let x = 0; x < SIDE; x++)
    if (x !== BOX) assert.deepEqual(after[x], before[x], `column ${x}`)
})

test('where nothing moves apart the update is the one it was, bit for bit', () => {
  for (const motion of [ALIKE, NONE])
    assert.deepEqual(image(motion, 1), image(motion, 0))
})
