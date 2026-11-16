// The march of a contact shadow's ray (`contactMarchWgsl.ts`), the shipped program run over stand-in scenes: an orthographic view
// of 100 by 100 pixels, a ground at depth 0.5 under the pixel the ray leaves, a light along +x, a ray of 40 pixels (0.8 of the
// view), whose margin is 0.4 of the device depth (four steps' depth). Its answer is the geometry's alone: the same at every pixel of
// a zone, wherever in its pixel a ray starts and in every image (the view's phase, `jitter.w`), never a pattern of where its reads fall.
//
//   node --test packages/sdk-browser/src/lighting/contactShadow/contactMarch.test.ts
//
// Mutants (not run), each red here (`packages/sdk-browser/src/lighting/contactShadow/contactMarchWgsl.ts`):
//   no halving:        sed -E -i '' 's/let halvings=u32\(min\(/let halvings=0u*u32(min(/' <file>
//   no fade:           sed -E -i '' 's/return saturate\(\(\$\{wgslF32\(CONTACT_REACH\)\}-t\)\*\$\{wgslF32\(CONTACT_FADE_RATE\)\}\);/return 1.0;/' <file>
//   no hold:           sed -E -i '' 's/gap<thickness&&contactSampleAt\(along,into\+stride,hairNoShadow\)\.gap>0\.0/gap<thickness/' <file>
//   hold short:        sed -E -i '' 's/into\+stride,hairNoShadow/into+0.8*stride,hairNoShadow/' <file>
//   hold long:         sed -E -i '' 's/into\+stride,hairNoShadow/into+1.2*stride,hairNoShadow/' <file>
//   no margin:         sed -E -i '' 's/if\(gap<thickness&&/if(true\&\&/' <file>
//   every crossing:    sed -E -i '' 's/if\(behind\)\{continue;\}//' <file>
//   margin past edge:  sed -E -i '' 's/let gap=select\(first\.gap,first\.depth-\(contactOrigin\.z\+along\.z\*entry\),edge\);/let gap=first.gap;/' <file>
//   entry in bracket:  sed -E -i '' 's/let entry=select\(mix\(a,b,gapA\/\(gapA-first\.gap\)\),into,edge\);/let entry=mix(a,b,gapA\/(gapA-first.gap));/' <file>
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { LIGHT_SHADOWED } from '../../../../sdk-core/src/scene/light/contracts.ts'
import { contactShadowWgsl } from './contactShadowWgsl.ts'

/** The march's reads as `contactMarchWgsl.ts` ships them: eight steps, six halvings and two crossings weighed at most. */
const STEPS = 8
const MOST_HALVINGS = 6
const MOST_CROSSINGS = 2
const GROUND = 0.5
/** The light a ray that meets a caster leaves: 0.7 of it taken. */
const CASTS = 1 - 0.7
/** The depth of the scene by its pixel's column. */
type Scene = (x: number) => number
/** The program of the lit passes' rays, and the function the tests run of it. */
const PROGRAM = wgslModule(contactShadowWgsl('lights'))
type Run = { contactShadow: (light: object, P: number[], L: number[], bits: number) => number }

/** The share of the light the ray from the centre of pixel `px` (from `x` pixels across the view where given) lets through over `scene`
 *  at the image of phase `frame`, the light along +x rising `rise` of the device depth a unit of x, and the depth and flag reads it
 *  made. */
function march(scene: Scene, px: number, frame = 0, rise = 0, x = px + 0.5) {
  let depths = 0
  let flags = 0
  const scope = {
    view: {
      viewProjection: new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
      viewport: [100, 100, 0, 0],
      jitter: [0, 0, 0, frame],
      contact: [0, 0, -1, 1],
      camera: [0, 0, 0, 0],
    },
    pixelModel: 0,
    contactSceneDepth: (pixel: number[]) => {
      depths++
      return scene(pixel[0]!)
    },
    contactSceneFlags: () => {
      flags++
      return 0
    },
    contactAsked: false,
    contactAttenuation: (occlusion: number) => occlusion,
    contactPoint: [0, 0, 0],
    contactStart: [0, 0, 0, 0],
    contactOrigin: [0, 0, 0],
    contactOwn: [0, 0],
    contactDepth: 0,
    contactScale: 0,
    contactAskedTolerance: 0,
  }
  const { contactShadow } = shaderRun<Run>(PROGRAM, ['contactShadow'], scope)
  const light = contactShadow(
    { contactGi: [0.8, 0.7, 0.2, 1] },
    [x / 50 - 1, 0, GROUND],
    [1, 0, rise],
    LIGHT_SHADOWED.dynamic,
  )
  return { light, depths, flags }
}

/** Every answer of the rays from `pixels` over `scene`, at the eight phases of the image. */
function answers(scene: Scene, pixels: number[]) {
  return pixels.flatMap((px) => Array.from({ length: 8 }, (_, f) => march(scene, px, f).light))
}
/** The columns from `a` to `b`. */
const span = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, k) => a + k)

/** A thick block from column `edge` on: its face 0.02 in front of the ray at its edge, and nearer by 0.15 a pixel past it, so that a
 *  ray going behind it is within the margin for less than a step — the ground behind a block's silhouette, within the ray's reach. */
function block(edge: number): Scene {
  return (x) => (x < edge ? GROUND : Math.min(GROUND + 0.02 + 0.15 * (x - edge), 0.95))
}

test('the ground behind a thick block within reach answers its shadow at every pixel and in every image', () => {
  const zone = answers(block(80), span(44, 78))
  assert.deepEqual(new Set(zone), new Set([CASTS]), 'one answer: the shadow')
})

test('the far end of the ray fades the shadow by where it meets the block, as the mean of a dithered last step', () => {
  // The block's edge at column 90: the ray from pixel px meets it at (89.5 - px) / 40 of its length.
  const scene = block(90)
  const at = (px: number) => (89.5 - px) / 40
  assert.equal(march(scene, 54).light, CASTS, 'met before fifteen sixteenths: the whole shadow')
  assert.equal(march(scene, 46).light, 1, 'past the reach: none')
  const ramp = span(47, 51).map((px) => march(scene, px).light)
  for (let k = 0; k < ramp.length; k++) {
    const mean = 1 - 0.7 * Math.min(Math.max((17 / 16 - at(47 + k)) * 8, 0), 1)
    assert.ok(Math.abs(ramp[k]! - mean) <= 0.15, `pixel ${47 + k}: ${ramp[k]} near ${mean}`)
    if (k > 0) assert.ok(ramp[k]! <= ramp[k - 1]!, 'nearer, darker')
  }
  assert.ok(
    ramp.some((light) => light > CASTS && light < 1),
    'a fade, not a step',
  )
  for (const px of span(47, 51))
    assert.equal(new Set(answers(scene, [px])).size, 1, `pixel ${px}: the same in every image`)
})

test('a caster thinner along the ray than a step is never told; one a step wide always is', () => {
  const thin: Scene = (x) => (x === 80 ? 0.53 : GROUND)
  assert.deepEqual(
    new Set(answers(thin, span(44, 79))),
    new Set([1]),
    'a pixel wide: lit everywhere',
  )
  const wide: Scene = (x) => (x >= 80 && x < 87 ? 0.53 : GROUND)
  assert.deepEqual(
    new Set(answers(wide, span(44, 78))),
    new Set([CASTS]),
    'seven pixels: shadowed everywhere',
  )
})

test('a ray that passes far behind an object meets nothing', () => {
  const far: Scene = (x) => (x >= 80 ? 0.95 : GROUND)
  assert.deepEqual(new Set(answers(far, span(44, 79))), new Set([1]))
})

test('a ray that passes behind a caster’s edge is weighed where it comes onto it: one boundary along the pixels', () => {
  // A flat caster 0.45 in front of the ground from column 80 on, and rays rising `rise` · 0.8 of the depth over their 40 pixels: the
  // ray from x comes onto the caster's edge (80 − x) / 40 of its length on, behind it by 0.45 − rise · 0.8 · (80 − x) / 40 — met where
  // that is under the margin, wherever the halvings leave the point behind it.
  const caster: Scene = (x) => (x < 80 ? GROUND : 0.95)
  for (const rise of [0.1, 0.125, 0.15, 0.2]) {
    for (let n = 0; n < 128; n++) {
      const x = 44.1 + 0.25 * n
      const met = march(caster, 0, 0, rise, x).light < 1
      assert.equal(met, 0.45 - (rise * 0.8 * (80 - x)) / 40 < 0.4, `rise ${rise}, from ${x}`)
    }
  }
})

test('a caster the ray leaves about a step past its edge: one answer from every start, by what its pixels hold', () => {
  // A caster over columns 80 to 89, its face receding a column at a time behind the ray at the ground's depth: a step is 5.31 pixels.
  // Receding 0.0092 a column, its pixels 80 to 84 show the ray behind them and 85 (0.001 behind the ray) does not: five pixels, under a
  // step — the reads a step apart pass over them from about one start in seventeen (one read before 80 within 0.31 of it, the next past
  // 85), so the march tells it from none, though the face's plane still stands 0.0007 in front of the ray at 85.31.
  const starts = span(0, 127).map((n) => 44.1 + 0.25 * n)
  const short: Scene = (x) => (x >= 80 && x < 90 ? 0.545 - 0.0092 * (x - 80) : GROUND)
  assert.deepEqual(new Set(starts.map((x) => march(short, 0, 0, 0, x).light)), new Set([1]))
  // Receding 0.0082 a column, pixels 80 to 85 hold it (85 at 0.504): six pixels, more than a step, found from every start and met.
  const held: Scene = (x) => (x >= 80 && x < 90 ? 0.545 - 0.0082 * (x - 80) : GROUND)
  assert.deepEqual(new Set(starts.map((x) => march(held, 0, 0, 0, x).light)), new Set([CASTS]))
})

test('the reads: the ground alone takes the eight steps, a crossing its halvings and one read a step past it', () => {
  const ground = march(() => GROUND, 50)
  assert.deepEqual([ground.depths, ground.flags], [1 + STEPS, 0], 'the pixel and its eight steps')
  // From pixel 50 the sixth step lands past the edge at 80: three halvings bring its 5.3 pixels to under one; a step past the edge,
  // the pixel there.
  const met = march(block(80), 50)
  assert.deepEqual([met.depths, met.flags], [1 + 6 + 3 + 1, 1], 'the hit reads its flags')
  // Far behind: the crossing is weighed once, the steps behind it read, none of them weighed again.
  const behind = march((x) => (x >= 80 ? 0.95 : GROUND), 50)
  assert.deepEqual([behind.depths, behind.flags], [1 + STEPS + 3, 0])
  const most = 1 + STEPS + MOST_CROSSINGS * (MOST_HALVINGS + 1)
  for (const scene of [block(80), block(90), (x: number) => (x % 6 === 0 ? 0.53 : GROUND)])
    for (const px of span(40, 79))
      assert.ok(march(scene, px).depths <= most, `at most ${most} reads`)
})
