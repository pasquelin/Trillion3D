// A dark box moving over a light background keeps no light rim on its border (#1598): the history
// update's box holds, on a moving edge, the samples of the surface the pixel follows and as much of
// the far texel's as a straight edge between the two samples can leave the pixel (`otherSurface`,
// `boxedTowardCentre`, `resolveWgsl.ts`). At the ratio one, the far neighbour not moved, a border
// pixel `j` render pixels past its box sample away from the far texel can be the far surface's on
// `1/2 − j` of it at most — its half on the far texel's side of that sample, less `j` —, so the
// background's light history its border pixels read where the box's border was the image before —
// half box, half background — is held to that share, and a history within it is kept. The
// background's pixels, a far texel's among them, keep the box they had: the edge's anti-aliasing.
// Where nothing moves apart — a still image, or every surface moving alike — the update is the one it
// was, bit for bit. The update runs in JavaScript from the shipped text.
// Mutants, each red here: the box of the five samples kept on a moving edge (`otherSurface`
// returning 0, or the shares never worked out: `if(any(labels>vec4f(0.0)))` as `if(false)`): the rim
// stays and a history past the share is not held; the far texel boxed as the box's own whatever the
// pixel's place (`boxedTowardCentre` returning `labels`): the coverage within reach is lost; the far
// share's sign turned (`saturate(vec2f(0.5)-toward)` as `saturate(vec2f(0.5)+toward)`): the rim one
// reach deeper passes; a far texel taken for another surface whatever its vector (`otherSurface`
// returning `far`: the background next to it loses its box); one taken by its vector alone
// (`otherSurface` returning `differs`: the far texel's own pixels lose theirs).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { historySampleLaws } from './historyWgsl.ts'
import { taaResolveShader } from './resolveWgsl.ts'
import { SIDE, gridTexture } from './gridTexture.fixture.ts'

type Texel = number[]

/** A texture of the grid whose texel at column `x` is `fill(x)`. */
const texture = (fill: (x: number) => Texel) => gridTexture(fill)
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
/** The history, the box one column further right: column 4 its border then — half box, half
 *  background by default (`BORDER`), the Catmull-Rom read across the silhouette —, column 1 a
 *  background darker than the image, which only the far texel's colour holds in the box, more than
 *  half way to it. */
const BORDER = [...grey(0.6), 1]
const pastOf = (border: Texel) => (x: number) =>
  x >= BOX + 2 ? DARK : x === BOX + 1 ? border : x === 1 ? [...grey(0.8), 1] : LIGHT
/** The far texel's colour by `share`, the rest the box's. */
const towardEdge = (share: number) => [
  ...[0, 1, 2].map((c) => DARK[c] + share * (EDGE[c] - DARK[c])),
  1,
]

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

/** The pass's uniform: the grid's sizes, the history's laws, the shading grid of step 1, the jitter
 *  `jitter` across (render pixels the pixels lie past their texels' samples), whether surfaces may
 *  move apart (`layers.z`); every other field none. */
const viewOf = (apart: number, jitter: number) =>
  new Proxy<Record<string, number[]>>(
    {
      viewport: [SIDE, SIDE, 1 / SIDE, 1 / SIDE],
      render: [SIDE, SIDE, 1 / SIDE, 1 / SIDE],
      jitter: [jitter, 0, 0, 0],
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

/** One image of the update over the scene moving by `motion`, surfaces apart or not (`apart`), the
 *  pixels `jitter` past their samples (none by default), from a whole history whose border column
 *  holds `border` (`pastOf`), the clamp applied (no lift): the colours it wrote. */
function image(motion: Motion, apart: number, { jitter = 0, border = BORDER } = {}) {
  const past = { color: texture(pastOf(border)), validity: texture(() => [1, 0, 0, 0]) }
  const next = { color: texture(() => [0, 0, 0, 0]), validity: texture(() => [0, 0, 0, 0]) }
  const vectors: number[] = []
  const { resolve, encodeVector } = shaderRun<Update>(PROGRAM, ['resolve', 'encodeVector'], {
    ...FIELD_OFF,
    view: viewOf(apart, jitter),
    history: past.color,
    validityHistory: past.validity,
    historyResurrected: past.color,
    validityResurrected: past.validity,
    historySampler: {},
    historyOut: next.color,
    validityOut: next.validity,
    viewOut: texture(() => [0, 0, 0, 0]),
    sceneWordAt: (p: number[]) => word(motion.edge(Math.min(Math.max(p[0], 0), SIDE - 1))),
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

/** How far the border pixel lies past its box sample, away from the far texel (the jitter across):
 *  its half on the far texel's side of that sample reaches `1/2 − 7/16 = 1/16` past it. */
const DEEP = 7 / 16
/** Four steps of the stored half float at the border's value (2⁻¹⁴ from 1/16 up): its rounding. */
const ROUNDING = 2 ** -12

test('a dark box moving over a light background keeps no light rim on its border past what an edge can cover', () => {
  const before = row(image(MOVING, 0, { jitter: DEEP })),
    after = row(image(MOVING, 1, { jitter: DEEP }))
  // The five samples' box spans the far texel's light: the border's light history passes it.
  assert.ok(before[BOX][0] > 0.2, `the border without the rule: ${before[BOX][0]}`)
  // An edge between the border's sample and the far texel's, wherever it runs, leaves the far
  // surface `1/2 − 7/16 = 1/16` of the pixel at most: the light history is held to the far texel's
  // colour by 1/16, the image itself the box's but for its far sample's least weight.
  const most = DARK[0] + (0.5 - DEEP) * (EDGE[0] - DARK[0])
  assert.ok(after[BOX][0] <= most + ROUNDING, `the border: ${after[BOX][0]}, at most ${most}`)
  // The box's inside and the background, the far texel's pixels among them, are as they were.
  for (let x = 0; x < SIDE; x++) if (x !== BOX) assert.deepEqual(after[x], before[x], `column ${x}`)
})

test('a coverage an edge can give the border pixel is kept, a history past it held to it', () => {
  // On its sample (no jitter) the border pixel's half on the far texel's side can be the far
  // surface's: an edge between the two samples leaves it 1/2 of the pixel at most, the box holding
  // the far texel's colour by 1/2.
  const border = (history: Texel, apart: number) => row(image(MOVING, apart, { border: history }))
  // Within it the history is kept, as the plain five keep it, and every other column as it was.
  assert.deepEqual(border(towardEdge(0.45), 1), border(towardEdge(0.45), 0))
  // Past it any history is held to it — the far texel's colour by 0.55 or whole, the same image —,
  // where the plain five keep it.
  const held = border(towardEdge(0.55), 1)[BOX]
  assert.deepEqual(held, border(EDGE, 1)[BOX])
  assert.notDeepEqual(held, border(towardEdge(0.55), 0)[BOX])
})

test('where nothing moves apart the update is the one it was, bit for bit', () => {
  for (const motion of [ALIKE, NONE]) assert.deepEqual(image(motion, 1), image(motion, 0))
})
