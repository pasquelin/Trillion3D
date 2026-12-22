// The cutout is the hard threshold in every raster and every image. A stippled threshold would turn
// the leaves of a still, temporally antialiased image into blotches; nothing reads a stipple word.
// The camera's passes, a pixel finer than its texels among them: `cutoutPasses.test.ts`. A graph's
// mask reads what a drawn copy of a model's instances carries, as masked foliage fades.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { maskKeepWgsl } from './pageWgsl.ts'
import { maskAlphaWgsl } from '../../materials/virtual/wgsl.ts'
import { VIS_SHADER } from './visShader.fixture.ts'
import { ENGINE_SHADERS } from '../../gpu/core/engineShaders.fixture.ts'
import { FLAG_HAS_COLOR, FLAG_SAMPLED } from '../types.ts'
import { COLOR_SAMPLE_WGSL } from '../../materials/virtual/wgsl.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { maskClipValue, maskSetOf } from '../../materials/graph/maskProgram.ts'
import { graphRastersOf } from '../../materials/graph/graphRasters.ts'
import { GRAPH_HEADER } from '../../materials/table/materialLayout.ts'
import { DITHER_MODEL_BIT } from '../../materials/surface/surfaceModelWord.ts'
import { VIS_BINDINGS } from '../../gpu/bind/bindLayout.ts'
import type { PixelProgram } from '../../materials/graph/pixelProgram.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { toHalf } from '../../../../math/src/float/half.ts'
import { ARRIVAL_MARK, ARRIVAL_OPAQUE } from '../arrival.ts'

/** The material record a masked surface reads: its graph, its cutoff, whether it dithers it. */
const materialOf = (graph: number, cut: number, dither: boolean) => ({
  graph,
  cut,
  dash: [0, 0],
  opacity: 1,
  mapIndex: 0,
  model: dither ? DITHER_MODEL_BIT : 0,
})

test('the cutout is the hard threshold: the mask test, with the dash, vertex alpha and opacity', () => {
  // The mask test reads `maskAlpha(...)>=m.cut` after the flag test, its surface's record read
  // once. A dashed line's gaps cut it, the vertex alpha multiplies it and the colour factor's
  // opacity, saturated, does too; nothing else may stand between the read and the threshold. A
  // row that arrives (`../arrival.ts`) is kept whole before it where it is opaque.
  assert.equal(
    maskKeepWgsl(maskAlphaWgsl(false)).text.replace(/\n *\/\/[^\n]*/g, ''),
    `fn maskKeep(page:PageInfo,uv:vec2f,vertexAlpha:f32,ddx:vec2f,ddy:vec2f)->bool{
 if((page.flags&128u)==0u){return true;}
 if(page.marks>=${ARRIVAL_MARK}u){if((page.marks&${ARRIVAL_OPAQUE}u)!=0u){return true;}}
 let m=materialAt(page.material);
 if(!lineDash(uv.x,m.dash)){return false;}
 if(m.cut<=0.0){return true;}
 let coverage=saturate(m.opacity);
 let coloured=(page.flags&${FLAG_HAS_COLOR}u)!=0u;
 if((page.flags&8u)==0u){return select(1.0,vertexAlpha,coloured)*coverage>=m.cut;}
 var alpha=maskAlpha(m.mapIndex,uv,ddx,ddy,(page.flags&${FLAG_SAMPLED}u)!=0u,vec2f(-1.0))*coverage;
 if(coloured){alpha*=vertexAlpha;}
 return alpha>=m.cut;
}`,
  )
})

test('every raster calls it as before the stipple, and no shader reads a stipple', () => {
  // The call sites themselves are pinned by `maskVertexAlpha.test.ts`. Hardware raster: the
  // fragment's own derivatives, taken while every lane of the quad runs, in its one cutting stage.
  // Software raster: the cutout read at the perspective-correct weights, its footprint the weights'
  // screen steps, read by the setup's one cutout reading (`triCutout`, which the shadow maps'
  // software raster reads too) in `RASTER_PIXEL_WGSL`.
  assert.equal(VIS_SHADER.split('if(MASKED){gx=dpdx(in.tc.xy);gy=dpdy(in.tc.xy);}').length, 2)
  assert.match(ENGINE_SHADERS.RASTER!, /\(t\.ua\*t\.dx\.x\+t\.ub\*t\.dx\.y\+t\.uc\*t\.dx\.z\)\.xy/)
  assert.match(
    ENGINE_SHADERS.RASTER!,
    /let cut=triCutout\(t,c\);\s*let tc=cut\.at;let ddx=cut\.ddx;let ddy=cut\.ddy;/,
  )
  assert.match(ENGINE_SHADERS.RASTER!, /maskKeep\(page,tc\.xy,tc\.z,ddx,ddy\)/)
  for (const [name, source] of Object.entries(ENGINE_SHADERS))
    assert.doesNotMatch(source, /stipple/i, name)
})

type Graph = ReturnType<typeof material.graph>

/** The graph of a mask that is the first texture coordinate's u, or what `output` wires: kept past
 *  the clip value. */
function rampMask(output = (g: Graph) => g.componentMask(g.texCoord(0), 'r')) {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  g.output('opacityMask', output(g))
  const mask = graphRastersOf([{ graph: g }]).pixelPrograms[0]
  assert.ok(mask, 'the mask compiles')
  return mask
}

/** What the run of a module is given of the surface and the image. */
interface MaskWorld {
  /** The header's program id (the module's by default) and bits, the record's dither bit, the wall
   *  clock, the view's image number (`GraphFrame.frame`), whether the noise is bound. */
  program?: number
  flags?: number
  dither?: boolean
  realTime?: number
  frame?: number
  noise?: boolean
  /** The drawn cluster's record past its flags and surface (a copy's random number and fade), and
   *  the camera in the world. */
  page?: object
  eye?: readonly number[]
}

/** The blue noise the runs read: a number of the pixel and the frame, in tenths. */
const noiseAt = (coord: number[], frame: number) =>
  ((coord[0]! * 7 + coord[1]! * 3 + frame) % 10) / 10

/** `maskKeepAt` run in JavaScript over a record whose mask is `mask`, its clip value `cut`, in the
 *  image `world` says (the graph frame, the blue noise). */
function runMask(mask: PixelProgram, cut: number, world: MaskWorld = {}) {
  const {
    program = mask.key,
    flags = GRAPH_HEADER.mask,
    dither = false,
    realTime = 0,
    frame = 0,
    noise = true,
    eye = [0, 0, 0],
  } = world
  const keep = maskKeepWgsl(
    maskAlphaWgsl(false),
    maskSetOf([mask], VIS_BINDINGS.frame, COLOR_SAMPLE_WGSL, '1.0', VIS_BINDINGS.noise),
  )
  const run = shaderRun<{
    maskKeepAt: (...args: unknown[]) => boolean
    maskKeep: (...args: unknown[]) => boolean
  }>(keep, ['maskKeepAt', 'maskKeep'], {
    materialAt: () => materialOf(1, cut, dither),
    materialTableRecord: () => [program, flags, 0, 0],
    maskAlpha: () => 1,
    graphFrame: {
      clock: [0, realTime, 0, 0],
      eye: [...eye, noise ? 1 : 0],
      before: [0, 0, 0],
      frame,
    },
    blueNoiseScalar: noiseAt,
  })
  const page = { flags: 128, material: 0, ...world.page }
  return {
    at: (u: number, pixel = [-1, -1]) => run.maskKeepAt(page, [u, 0], 1, [0, 0], [0, 0], pixel),
    plain: (u: number) => run.maskKeep(page, [u, 0], 1, [0, 0], [0, 0]),
  }
}

test('a graph mask cuts the row where its output is below the clip value, in the module that holds it', () => {
  const mask = rampMask()
  const run = runMask(mask, 0.5)
  assert.deepEqual([0.3, 0.5, 0.7].map(run.plain), [false, true, true])
  assert.deepEqual(
    [0.3, 0.5, 0.7].map((u) => run.at(u)),
    [false, true, true],
  )
  // A program the module does not hold keeps the row whole; so does a header of no mask, whose
  // program id may be the same number (the transparent pass's programs count from one too).
  assert.equal(runMask(mask, 0.5, { program: mask.key + 100 }).plain(0.1), true)
  assert.equal(runMask(mask, 0.5, { flags: 0 }).plain(0.1), true)
  // The record's cut is the clip value: the same mask, another clip.
  assert.deepEqual([0.3, 0.5, 0.7].map(runMask(mask, 0.6).plain), [false, false, true])
  // A clip value of zero or below is a value: the mask is kept where it is not below it.
  assert.deepEqual([0.3, 0.5].map(runMask(mask, 0).plain), [true, true])
  assert.deepEqual([-0.3, 0.1].map(runMask(mask, -0.2).plain), [false, true])
})

test('a mask reads the drawn copy’s random number and fade from its record, the fade measured from the eye to its bounds', () => {
  const random = rampMask((g) => g.perInstanceRandom())
  const drawing = (value: number) => ({ page: { random: value, fade: 0 } })
  assert.deepEqual(
    [0.3, 0.7].map((value) => runMask(random, 0.5, drawing(value)).plain(0)),
    [false, true],
  )
  // A copy whose bounds are centred 100 m along x, fading from 40 to 60 m: all of it left at 30 m
  // from the eye, a quarter at 55 m; all of it at any distance with no fade.
  const fading = rampMask((g) => g.perInstanceFadeAmount())
  const page = {
    random: 0,
    fade: (toHalf(40) | (toHalf(1 / 20) << 16)) >>> 0,
    world: new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 100, 0, 0, 1]),
    wpoCentre: [0, 0, 0],
  }
  const at = (metres: number, fade = page.fade) =>
    runMask(fading, 0.5, { page: { ...page, fade }, eye: [100 + metres, 0, 0] }).plain(0)
  assert.deepEqual([at(30), at(55), at(5000, 0)], [true, false, true])
})

test('the clip value is the one the material names, else its alpha test, else 0.3333', () => {
  assert.equal(maskClipValue({}), 0.3333)
  assert.equal(maskClipValue({ alphaTest: 0 }), 0.3333)
  assert.equal(maskClipValue({ alphaTest: 0.5 }), 0.5, 'a glTF material keeps its alpha cutoff')
  assert.equal(maskClipValue({ alphaTest: 0.5, opacityMaskClipValue: 0.2 }), 0.2)
  assert.equal(maskClipValue({ opacityMaskClipValue: 0 }), 0)
  assert.equal(maskClipValue({ opacityMaskClipValue: -0.2 }), -0.2)
})

test('a dithered mask keeps a pixel by the blue noise at it and the image’s frame; no pixel, no dither; the switch is the record’s', () => {
  const mask = rampMask()
  // At the clip value itself the coverage is 0.83 · noise − 0.5, kept from a noise of 0.602.
  const pixels = Array.from({ length: 40 }, (_, i) => [i * 7 + 0.5, i * 3 + 0.5] as const)
  const expected = (frame: number) =>
    pixels.map(([x, y]) => noiseAt([Math.trunc(x), Math.trunc(y)], frame) >= 0.5 / 0.83)
  assert.ok(expected(60).some(Boolean) && !expected(60).every(Boolean), 'the pixels split in both')
  // The noise is walked by the view's image number, not by the wall clock.
  for (const frame of [60, 75]) {
    const dithered = runMask(mask, 0.5, { dither: true, realTime: 1, frame })
    assert.deepEqual(
      pixels.map(([x, y]) => dithered.at(0.5, [x, y])),
      expected(frame),
    )
  }
  const dithered = runMask(mask, 0.5, { dither: true, realTime: 1 })
  assert.equal(dithered.at(0.5), true, 'a caller that gives no pixel gets the hard threshold')
  const hard = runMask(mask, 0.5, { realTime: 1 })
  assert.ok(
    pixels.every(([x, y]) => hard.at(0.5, [x, y])),
    'the record says no dither',
  )
  const unbound = runMask(mask, 0.5, { dither: true, realTime: 1, noise: false })
  assert.ok(
    pixels.every(([x, y]) => unbound.at(0.5, [x, y])),
    'a pass without the noise cuts plain',
  )
})

test('a masked surface with no graph dithers its cutout as well, the switch being the material’s', () => {
  const keep = maskKeepWgsl(
    maskAlphaWgsl(false),
    maskSetOf([], VIS_BINDINGS.frame, COLOR_SAMPLE_WGSL, '1.0', VIS_BINDINGS.noise),
  )
  const world = (dither: boolean) =>
    shaderRun<{ maskKeepAt: (...args: unknown[]) => boolean }>(keep, ['maskKeepAt'], {
      materialAt: () => materialOf(0, 0.5, dither),
      maskAlpha: () => 0.5,
      // The wall clock stands at one second: the noise is walked by the view's image number, not by it.
      graphFrame: { clock: [0, 1, 0, 0], eye: [0, 0, 0, 1], before: [0, 0, 0], frame: 7 },
      blueNoiseScalar: noiseAt,
    })
  const page = { flags: 128 | 8, material: 0 }
  const kept = (dither: boolean, x: number, y: number) =>
    world(dither).maskKeepAt(page, [0, 0], 1, [0, 0], [0, 0], [x + 0.5, y + 0.5])
  const pixels = Array.from({ length: 30 }, (_, i) => [i * 5, i * 2] as const)
  assert.ok(
    pixels.every(([x, y]) => kept(false, x, y)),
    'the alpha at the threshold is kept',
  )
  assert.deepEqual(
    pixels.map(([x, y]) => kept(true, x, y)),
    pixels.map(([x, y]) => noiseAt([x, y], 7) >= 0.5 / 0.83),
  )
})
