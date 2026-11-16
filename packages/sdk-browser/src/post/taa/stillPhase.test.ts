// A still quad's shading rejection measures the image against the colour history at the points
// its texels sampled (`phaseColorAt`, #1598). The shading history is the image's mean over the
// jitter's cycle on the analysis grid: under it, detail finer than a render texel — a façade's
// mullions at half the display's side — comes and goes with the phase and reads as a change,
// wholly where it shifts the whole 3×3 alike, so the update clamped the history it gathered at the
// display's resolution to one phase's samples and grew it back, image after image: the shimmer of
// a still view the native resolution does not show. The colour history where the samples fell
// holds those places at every phase. Which quads stand still (`standsStill`): the history
// describes something, nothing restarts nor animates, the vector slides it under `STILL_SLIDE`, no
// layer's motion is apart from it, and a layer over it stands with it. Run in JavaScript from the
// shipped text: the read, the verdict, and the entry's own text from the histories to the measure
// over a tile of a façade's quads, all alike.
// Mutants, each red here:
// - `phaseColorAt`: the jitter's x not taken away (`vec2f(0.0,-view.jitter.y)`), its y's sign
//   kept (`vec2f(view.jitter.x,view.jitter.y)`), `floor` → `round`, the quad's first texel alone
//   (`k<1`), the odd edge not held (`min(…,last)` dropped), the light not brought
//   (`view.preExposure.x` → `1.0`): the history is read at other places, or in another light;
// - `standsStill`: each of its terms dropped — the history's cut (`view.params.x`), the restart,
//   the pixel animation, the layers' motion apart (`followed.astray`), the slide, the cover (a
//   covered quad taken as bare), the still image (`view.layers.z==0.0`), the layers' motion drawn
//   (`view.layers.x!=0.0`) or standing where the layer covers the quad (`layersStandOver(q)`) —: a quad's verdict flips;
// - `layersStandOver`: one texel of the quad read (`k<1`), a texel of no known motion taken as moving (`continue` →
//   `return false`), the slide not asked of a known one, a quad with none known taken as standing (`return known` →
//   `return true`).
// - the histories' branch not taken (`if(phased[r])` → `if(false)`), or the still quad's history
//   the shading history's (`phaseColorAt(pixel[r])` → `guide[r].rgb`): the façade is rejected;
// - the load not asking the verdict (`phased[r]=standsStill(…)` taken out).
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { LARGEST_SCENE_COLOR } from './colorSpaceWgsl.ts'
import { STILL_SLIDE } from './historyWgsl.ts'
import { taaJitter, upscalePhases } from './jitter.ts'
import { hashOf } from './rejectionField.fixture.ts'
import { onUniformTile } from './rejectionNetwork.fixture.ts'
import { LANE_ROWS_GUARANTEED as ROWS } from './rejectionNetworkWgsl.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'
import { REPROJECT_BITS } from './reprojectWgsl.ts'
import { texture, type Texel } from './stillView.fixture.ts'

const PROGRAM = wgslSource(rejectShadingShader('rgba8unorm'))
type Size = readonly [number, number]
type Pixel = (i: number, j: number) => Texel

/**
 * Image `index` of a still view drawn at `render` under a history of `history` pixels that holds
 * the scene exactly, `pixel(i, j)` at each of its pixels, in the last image's light (this one's
 * over `light`): the jitter of that image among the phases of its render grid, and each render
 * texel the colour of the history pixel its sample falls in. The jitter moves the image by
 * `(jx, −jy)` render pixels, `y` down (`jitterViewProjection`), so texel `t` samples the point
 * `t + ½ − (jx, −jy)` — computed as the shader computes it, so a point on a pixel's edge falls alike.
 */
function imageAt(render: Size, history: Size, pixel: Pixel, index: number, light = 1) {
  const [w, h] = render,
    [W, H] = history
  const [jx, jy] = taaJitter(index, new Float64Array(2), upscalePhases(w, W))
  const fallsIn = (x: number, y: number) =>
    pixel(Math.floor((x + 0.5 - jx) * (1 / w) * W), Math.floor((y + 0.5 - -jy) * (1 / h) * H))
  return {
    view: {
      render: [w, h, 1 / w, 1 / h],
      viewport: [W, H, 1 / W, 1 / H],
      jitter: [jx, jy, index, index % 8],
      preExposure: [light, 1, 0, 0],
    },
    current: texture(w, h, fallsIn),
    colorHistory: texture(W, H, (i, j) => pixel(i, j).map((v) => v / light)),
  }
}
type Image = ReturnType<typeof imageAt>

type Reads = { phaseColorAt: (q: number[]) => number[]; quadColor: (q: number[]) => number[] }
const readsOf = (image: Image, step: 1 | 2) =>
  shaderRun<Reads>(PROGRAM, ['phaseColorAt', 'quadColor'], { STEP: step, ...image })

/** A history pixel's colour, a draw a channel: every pixel its own. */
const hashed: Pixel = (i, j) => [hashOf(i, j, 1), hashOf(i, j, 2), hashOf(i, j, 3), 1]

test('a still quad’s history is the colour history where its texels sampled: the image’s own pooled colour wherever the history holds the scene, at every phase, on both steps, past the odd edge, in the last image’s light', () => {
  // Near the page's half side (8 × 6 under 15 × 11), and an odd render grid under twice it.
  for (const { render, history } of [
    { render: [8, 6], history: [15, 11] },
    { render: [7, 5], history: [14, 10] },
  ] as const)
    for (const step of [2, 1] as const)
      for (const light of [1, 0.5])
        for (let index = 0; index < upscalePhases(render[0], history[0]); index++) {
          const reads = readsOf(imageAt(render, history, hashed, index, light), step)
          for (let qy = 0; qy * step < render[1]; qy++)
            for (let qx = 0; qx * step < render[0]; qx++)
              assert.deepEqual(
                reads.phaseColorAt([qx, qy]),
                reads.quadColor([qx, qy]),
                `${render} under ${history}, step ${step}, light ${light}, image ${index}: quad (${qx}, ${qy})`,
              )
        }
})

type Followed = { vector: number[]; seen: number[]; layered: boolean; astray: boolean }
type Verdict = {
  standsStill: (word: number, followed: Followed, closest: number[], layers: number[]) => boolean
}
/** The history's side, in its pixels. */
const SIDE = 100
/** The verdict under the uniform's `params` and layers' word `layers`, the layers' own motion known
 *  at every texel of the quad or none (`known`), or as `motion` gives it at a texel. */
const verdictOf = (
  params: number[],
  layers: number[],
  known: boolean,
  motion: (t: number[]) => number[] = () => [0, 0, known ? 1 : 0],
) =>
  shaderRun<Verdict>(PROGRAM, ['standsStill'], {
    view: {
      params,
      viewport: [SIDE, SIDE, 1 / SIDE, 1 / SIDE],
      layers,
      render: [64, 64, 1 / 64, 1 / 64],
    },
    layerMotionAt: motion,
  }).standsStill
/** The vector a history follows that slides it `px` of its pixels an image along `axis`. */
const sliding = (px: number, axis: number) => [0, 1].map((a) => (a === axis ? (2 * px) / SIDE : 0))
const followed = (vector = [0, 0], astray = false): Followed => ({
  vector,
  seen: [0, 0],
  layered: false,
  astray,
})

test('a quad stands still where the history describes something, nothing restarts nor animates, its vector slides it under the still slide, no layer’s motion is apart, and a layer over it stands with it', () => {
  const STILL_IMAGE = [0, 0, 0, 0],
    DRAWN = [1, 0, 1, 0],
    UNDRAWN = [0, 0, 1, 0]
  const BARE = [0, 0, 0, 1],
    GLASS = [0.1, 0.1, 0.1, 0.5],
    LIGHT = [0.1, 0, 0, 1],
    SHADE = [0, 0, 0, 0.5]
  const { disoccluded, offScreen, restarts, animated, filled } = REPROJECT_BITS
  /** A bare quad of a still image, its history described, nothing moving: what a case changes. */
  const base = {
    params: [0, 0, 0, 0],
    layers: STILL_IMAGE,
    known: true,
    word: 0,
    along: followed(),
    cover: BARE,
  }
  const across = (px: number) => followed(sliding(px * STILL_SLIDE, 0))
  const cases: [string, Partial<typeof base>, boolean][] = [
    ['a bare still quad', {}, true],
    ['a hole-filled one', { word: filled }, true],
    ['on a cut', { params: [1, 0, 0, 0] }, false],
    ['disoccluded', { word: disoccluded }, false],
    ['off screen', { word: offScreen }, false],
    ['asking a restart', { word: restarts }, false],
    ['animated', { word: animated }, false],
    ['a layer astray', { layers: DRAWN, along: followed([0, 0], true) }, false],
    ['under the slide', { layers: DRAWN, along: across(0.9) }, true],
    ['past it across', { layers: DRAWN, along: across(1.1) }, false],
    ['past it down', { layers: DRAWN, along: followed(sliding(1.1 * STILL_SLIDE, 1)) }, false],
    ['glass on a still image', { known: false, cover: GLASS }, true],
    ['glass, its motion drawn and known', { layers: DRAWN, cover: GLASS }, true],
    ['glass, its motion not known', { layers: DRAWN, known: false, cover: GLASS }, false],
    ['glass, no motion drawn', { layers: UNDRAWN, cover: GLASS }, false],
    ['light alone, no motion drawn', { layers: UNDRAWN, cover: LIGHT }, false],
    ['shade alone, no motion drawn', { layers: UNDRAWN, cover: SHADE }, false],
    ['bare, no motion drawn', { layers: UNDRAWN, known: false }, true],
  ]
  for (const [what, changed, expected] of cases) {
    const { params, layers, known, word, along, cover } = { ...base, ...changed }
    assert.equal(verdictOf(params, layers, known)(word, along, [3, 4], cover), expected, what)
  }
  // The load asks it of every quad, along the vector its history follows.
  assert.match(PROGRAM, /phased\[r\]=standsStill\(word\[r\],followed,c,lay\);/)
})

test('a quad under a pane that covers one of its texels stands where the pane drew no motion of its own there, though the texel the depth’s closest is drew none: a mullion’s edge, under traffic (#1598)', () => {
  const DRAWN = [1, 0, 1, 0]
  const GLASS = [0.36, 0.39, 0.43, 1]
  // The quad (3, 4) on the grid of 2 × 2: its texels (6, 8) to (7, 9); the pane over (7, 9) alone, the mullion the rest.
  const at = (t: number[], drawn: number[]) =>
    t[0] === 7 && t[1] === 9 ? [...drawn, 1] : [0, 0, 0]
  const verdict = (drawn: number[]) =>
    verdictOf([0, 0, 0, 0], DRAWN, false, (t) => at(t, drawn))(0, followed(), [3, 4], GLASS)
  assert.equal(verdict([0, 0]), true, 'the pane stands')
  // Its own motion past the still slide, either way along either axis: it moves over a still scene.
  for (const drawn of [
    [sliding(1.1 * STILL_SLIDE, 0)[0], 0],
    [0, -sliding(1.1 * STILL_SLIDE, 1)[1]],
  ])
    assert.equal(verdict(drawn), false, `the pane drew ${drawn}`)
  assert.equal(verdict([sliding(0.9 * STILL_SLIDE, 0)[0], 0]), true, 'under the slide')
  // No texel drew a known motion: a layer of none known over the quad moves, as before.
  const none = verdictOf([0, 0, 0, 0], DRAWN, false)(0, followed(), [3, 4], GLASS)
  assert.equal(none, false, 'no known motion')
  // The texels read are the quad's: a pane drawn beside it tells nothing of it.
  const beside = verdictOf([0, 0, 0, 0], DRAWN, false, (t) =>
    t[0] === 8 && t[1] === 9 ? [0, 0, 1] : [0, 0, 0],
  )(0, followed(), [3, 4], GLASS)
  assert.equal(beside, false, 'a pane beside it')
})

/** The entry's own text from the histories to the measure (`historiesText`, `holdText`), a
 *  function of what the load hands it: no layer apart, no thin geometry, no flicker measure, no
 *  resurrection. */
const HOLD = /let resurrecting=RESURRECTION[\s\S]*?let measured=measureRejection\([^;]*\);/
  .exec(PROGRAM)![0]
  .replace(/\/\/[^\n]*/g, '')
const of = (T: string) => `array<${T},${ROWS}>`
const MEASURED = `${PROGRAM}
fn stillMeasured(pixel:${of('vec2i')},word:${of('u32')},composed:${of('vec3f')},layers:${of('vec4f')},back:${of('vec2f')},phased:${of('bool')})->Measured{
 let scale=view.preExposure.y;let most=${wgslF32(LARGEST_SCENE_COLOR)}/scale;
 var closest=pixel;var opaque=composed;var astray:${of('f32')};var relax:${of('f32')};var cellError:${of('f32')};let relaxing=false;
 var settled:${of('bool')};
${HOLD}
 return measured;
}`
type Measured = { blend: number[]; clampBlend: number[] }
type Measure = {
  stillMeasured: (
    pixel: number[][],
    word: number[],
    composed: number[][],
    layers: number[][],
    back: number[][],
    phased: boolean[],
  ) => Measured
}

/** A façade at half the display's side: dark mullions one history pixel wide every four, the side
 *  of a quad, on bright glass — every quad alike, half a render texel of mullion at its left, which
 *  the jitter's phases sample or not. */
const MULLION = [0.05, 0.05, 0.05, 1],
  GLASS = [0.8, 0.8, 0.8, 1]
const facade: Pixel = (i) => (i % 4 === 0 ? MULLION : GLASS)
const RENDER = [64, 32] as const,
  HISTORY = [128, 64] as const
/** The quads of a lane's column, inside the image. */
const QUADS = Array.from({ length: ROWS }, (_, r) => [5, 5 + r])
type Spaces = {
  addPerception: (c: number[], offset: number) => number[]
  removePerception: (c: number[], offset: number) => number[]
  linearToPerceptual: (c: number[]) => number[]
}
const SPACES = shaderRun<Spaces>(
  PROGRAM,
  ['addPerception', 'removePerception', 'linearToPerceptual'],
  {},
)

test('a façade’s mullions under a render texel, at a still view: the shading history rejects them at every phase of the jitter, the colour history where the samples fell at none', () => {
  const cycle = upscalePhases(RENDER[0], HISTORY[0])
  const images = Array.from({ length: cycle }, (_, index) =>
    imageAt(RENDER, HISTORY, facade, index),
  )
  const pooled = images.map((image) => {
    const reads = readsOf(image, 2)
    return QUADS.map((q) => reads.quadColor(q))
  })
  // Where the shading history settles: the image's mean over the cycle in the space it blends in,
  // an offset of one, stored perceptual (`keptGuide`).
  const kept = pooled
    .map((columns) => SPACES.addPerception(columns[0], 1))
    .reduce((sum, v) => sum.map((s, k) => s + v[k] / cycle), [0, 0, 0])
  const guide = [...SPACES.linearToPerceptual(SPACES.removePerception(kept, 1)), 1]
  const levels = new Set(pooled.map((columns) => columns[0][0]))
  assert.equal(levels.size, 2, 'the mullions come and go with the phase')
  images.forEach((image, index) => {
    const { stillMeasured } = onUniformTile<Measure>(MEASURED, ['stillMeasured'], {
      ...image,
      view: {
        ...image.view,
        params: [0, 0, 0, 0],
        quality: [0, 0, 0, 0],
        layers: [0, 0, 0, 0],
        resurrection: [0, 0, 0, 0],
        rates: [0, 1 / 65, 0, 0],
      },
      guideAt: () => [...guide],
    })
    const measure = (phased: boolean) =>
      stillMeasured(
        QUADS,
        QUADS.map(() => 0),
        pooled[index],
        QUADS.map(() => [0, 0, 0, 1]),
        QUADS.map(() => [0, 0]),
        QUADS.map(() => phased),
      )
    const still = measure(true),
      moving = measure(false)
    for (let r = 0; r < ROWS; r++) {
      assert.equal(still.blend[r], 1, `image ${index}, quad ${r}: the still quad is rejected`)
      assert.equal(still.clampBlend[r], 1, `image ${index}, quad ${r}: its clamp is not lifted`)
      assert.ok(moving.blend[r] < 0.5, `image ${index}, quad ${r}: the shading history kept`)
    }
  })
})
