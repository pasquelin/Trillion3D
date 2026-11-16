// The screen probes' integration of the pixels: the diffuse light of a pixel that samples its BRDF, the numerical integral, the bounces off occluders, the rough specular's lobe and the answer of the radiance cache; and the temporal filter of the probes the integration reads.

import test from 'node:test'
import assert from 'node:assert/strict'
import { screenProbeSettings } from '../../../../sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { nearRelative } from '../../../../math/src/float/near.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { builtins } from '../../materials/texture/shaderRunBuiltins.fixture.ts'
import { historyReads } from './probeHistory.fixture.ts'
import { probeFilterShader } from './screen/probeFilterWgsl.ts'
import { SCREEN_PROBE_FLAGS } from './screen/screenProbeLayout.ts'
import { bounceBindingsWgsl } from './gridWgsl.ts'
import { integrateShader } from './screen/integratePassWgsl.ts'
import { spCacheRead } from './screen/cacheReadWgsl.ts'
import { spCommon } from './screen/commonWgsl.ts'
import { kernelShapeOf, screenProbeSources } from './screen/kernels.ts'

const ultra = screenProbeSources(
  kernelShapeOf(screenProbeSettings({ screenProbes: 'ultra' })),
  undefined,
  undefined,
  undefined,
  undefined,
  false,
)

test('the diffuse light of a pixel that samples its BRDF is the mean of eight cosine-weighted directions over the probes times pi: a sky of radiance one gives pi, every direction lies in the normal’s hemisphere, and hair draws the whole sphere', () => {
  const code = integrateShader(1, 1, 1, [4, 2], false, false, 1, true)
  const run = (sphere: boolean, N: number[]) => {
    const seen: number[][] = []
    const sampled = shaderRun<{
      spSampledDiffuse: (picked: object, N: number[], sphere: boolean) => number[]
    }>(code, ['spSampledDiffuse'], {
      spProbeLight: (_picked: object, direction: number[], level: number) => {
        seen.push(direction)
        assert.equal(level, 0, 'the coarsest level of a gather of one')
        return [1, 1, 1]
      },
      // Eight points of the unit square, and a map of the square to a disc of radius 0.7.
      hammersley16: (index: number) => [(index + 0.5) / 8, ((index * 3) % 8) / 8 + 1 / 16],
      uniformDiskConcentric: (e: number[]) => e.map((x) => (x - 0.5) * 1.4),
    }).spSampledDiffuse({ atlas: [], weights: [1, 0, 0, 0], valid: true }, N, sphere)
    return { light: sampled, seen }
  }
  const hemisphere = run(false, [0, 0.6, 0.8])
  assert.equal(hemisphere.seen.length, 8)
  nearRelative(hemisphere.light[0], Math.PI, 'a sky of radiance one: the irradiance', 1e-6)
  for (const direction of hemisphere.seen) {
    nearRelative(Math.hypot(...direction), 1, 'a unit direction', 1e-5)
    assert.ok(direction[1] * 0.6 + direction[2] * 0.8 > 0, 'in the hemisphere of the normal')
  }
  const sphere = run(true, [0, 0.6, 0.8])
  nearRelative(sphere.light[0], Math.PI, 'the same sum over the sphere', 1e-6)
  assert.ok(
    sphere.seen.some((direction) => direction[1] * 0.6 + direction[2] * 0.8 < 0),
    'hair draws the whole sphere',
  )
})

test('the numerical integral of the diffuse light sums the cosine of every texel of the octahedron that lies in the hemisphere over two pi of their count, the texels of the equal-area map at their centres: a sky of radiance one gives 9 pi / 8 for a normal along the map’s axis at sixteen texels a side, and the back counted too, 63 pi / 128', () => {
  const code = screenProbeSources(
    kernelShapeOf(
      screenProbeSettings({ screenProbes: 'ultra', screenProbeDiffuseIntegralMethod: 2 }),
    ),
    undefined,
    undefined,
    undefined,
    undefined,
    false,
  ).integrateEvery!.code
  const light = (backface: boolean) =>
    shaderRun<{ spNumericalDiffuse: (picked: object, s: object) => number[] }>(
      code,
      ['spNumericalDiffuse'],
      {
        sp: { counts: [0, 0, 0, 16] },
        probeGather: {},
        textureLoad: () => [1, 1, 1, 1],
      },
    ).spNumericalDiffuse(
      {
        atlas: [
          [0, 0],
          [0, 0],
          [0, 0],
          [0, 0],
        ],
        weights: [1, 0, 0, 0],
        valid: true,
      },
      { N: [0, 0, 1], backface },
    )[0]
  // The centres of the texels lie at |e.x|, |e.y| odd sixteenths; one at the pole has cosine 1 - (|e.x| + |e.y|)², the ones on the hemisphere’s edge (|e.x| + |e.y| = 1) none and
  // counted by none. 28 texels by quadrant lie inside, their cosines summing to 28 - 3136 / 256 = 15.75: 63 over the 112 texels counted, which is 0.5625 of mean cosine and not the
  // continuous half, the discretisation of the sum itself. Two pi over the count gives 63 * 2 pi / 112 = 9 pi / 8; with the back counted, the 256 texels: 63 * 2 pi / 256.
  nearRelative(light(false), (9 * Math.PI) / 8, 'the hemisphere’s texels', 1e-6)
  nearRelative(light(true), (63 * Math.PI) / 128, 'every texel counted', 1e-6)
})

test('the diffuse light the probes give a pixel under an occlusion is rescaled by the bounces off occluders of its own albedo: a black albedo keeps the first bounce’s share alone, a bright one gets more, a shut sky none', () => {
  const rescale = shaderRun<{
    distantIlluminationRescale: (albedo: number[], ao: number) => number[]
  }>(
    integrateShader(1, 1, 1, [4, 2], false, false, 1, true),
    ['distantIlluminationRescale'],
    {},
  ).distantIlluminationRescale
  // A black albedo has the first bounce alone: ao (1 + (1 - ao) / (2 (1 - ao)^¼)), the occlusion held under 0.999.
  nearRelative(
    rescale([0, 0, 0], 0.999)[0],
    0.999 * (1 + 0.001 / (2 * 0.001 ** 0.25)),
    'open',
    1e-5,
  )
  const ao = 0.5
  nearRelative(
    rescale([0, 0, 0], ao)[0],
    ao * (1 + (1 - ao) / (2 * (1 - ao) ** 0.25)),
    'black',
    1e-5,
  )
  // A bright albedo gives more light back than a dark one under the same occlusion.
  assert.ok(rescale([0.8, 0.8, 0.8], ao)[0] > rescale([0.1, 0.1, 0.1], ao)[0])
  assert.equal(rescale([0.5, 0.5, 0.5], 0)[0], 0, 'a shut sky: none')
})

test('the rough specular samples the base layer’s lobe: the surface’s own normal, wider along the axis of an anisotropy than across it', () => {
  const { integrate } = ultra
  assert.ok(integrate)
  const code = integrate.code
  // The normal the surface buffer keeps is the base layer’s: the coat’s own is a separate field of the lobes target, which is not read.
  assert.match(code, /var frame=frameAround\(s\.N\);/)
  assert.doesNotMatch(code, /coatN/)
  assert.match(code, /let axis=packedLobeAxis\(texel,s\.N,alpha\);/)
  assert.match(code, /widths=vec2f\(axis\.w,packedLobeAcross\(texel,alpha\)\);/)
  assert.match(code, /frame=Frame3\(axis\.xyz,cross\(s\.N,axis\.xyz\),s\.N\);/)
  assert.match(code, /visibleGgxHalf\(e,widths,v\)/)
  // A cloth’s texel holds no axis, and a pixel without lobes keeps the round lobe.
  assert.match(code, /if\(!lobeIsCloth\(texel\)\)/)
  assert.match(code, /if\(lobed\)\{/)
})

test('a ray the radiance cache answers keeps the distance it reads, but the furthest a ray looks in its word where every probe’s ray met no surface', () => {
  const farOf = (covers: boolean, distance: number) =>
    shaderRun<{
      spFarOf: (
        P: number[],
        d: number[],
        size: number,
      ) => { radiance: number[]; distance: number; stored: number }
    }>(
      wgslModule(bounceBindingsWgsl(0, 0, 1), spCommon([4, 2]), spCacheRead(2, 3, 4, 'private')),
      ['spFarOf'],
      {
        spFlag: () => true,
        spCacheCovers: () => covers,
        spCacheSample: () => ({ radiance: [1, 2, 3], distance, sky: 0 }),
        spMaxTrace: () => 200,
        reflectionEnvironment: () => [7, 8, 9],
      },
    ).spFarOf([0, 0, 0], [0, 0, 1], 8)
  const greatest = farOf(true, 655.03)
  assert.deepEqual(greatest.radiance, [1, 2, 3])
  assert.deepEqual([greatest.distance, greatest.stored], [655.03, 200])
  // The sum of the eight shares may fall a rounding short of the greatest distance: the probes' rays still met nothing.
  assert.equal(farOf(true, 655.03 * (1 - 1e-7)).stored, 200)
  // One probe's ray met a surface: the blend is kept as it is, even past the furthest a ray looks.
  assert.deepEqual([farOf(true, 400).distance, farOf(true, 400).stored], [400, 400])
  assert.deepEqual(farOf(false, 655.03), { radiance: [7, 8, 9], distance: 200, stored: 200 })
})

/** The temporal filter of the probes' program, over probes of eight texels a side. */
const PROBE_FILTER = probeFilterShader(8, [4, 2])
/** The texel the filter is run on (`filterAt`): (3, 5) of the probe of the atlas’s first tile; its composite’s texel, the history’s
 *  word of its code (the halved hit, `SP_DIRECTION_WORD`), and the dither the filter is handed. */
const FILTERED = [3, 5]
const FRESH = [0.31, 0.47, 0.83, 40]
const HIT_WORD = 20 * 16
const DITHER = 0.37
/** A view that puts every point behind its eye: the clip’s `w` negative. */
const BEHIND = builtins.mat4x4f(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1)

/** How the filter is run (`filterAt`): the code of the images each probe round the point holds at the texel (none: no history), how
 *  far off the probe’s plane the last image’s probe (2, 2) stands, a share of its depth, the image’s flags, the probe’s depth (none:
 *  dead), its point behind the last image’s eye or off its view. */
type FilterDraw = {
  held?: number
  away?: number
  flags?: number
  depth?: number
  behind?: boolean
  off?: boolean
}

type Filter = { probeFilter: (id: number[]) => void }
type Quantize = { spQuantize: (c: number[], e: number) => number[] }

/** The shipped temporal filter of the probes run on texel `FILTERED` as `draw` says, the probe’s point standing in the last image
 *  where `historyReads` puts it — amid that image’s probes (1, 1) to (2, 2), a 32nd of a tile short of (2, 2) —, each probe holding at
 *  every texel its place and the texel’s rank in its octahedron: what it writes for the spatial filter and for the next image, and
 *  the dithers it asks. */
function filterAt(draw: FilterDraw = {}) {
  const { held = 6, away = 0.1, flags = SCREEN_PROBE_FLAGS.temporal, depth = 1 } = draw
  const reads = historyReads(() => (held ? HIT_WORD + held : 0))
  const probe = { P: [0, 0, 0.5], depth, N: [0, 0, 1], speed: 0, foliage: false, hair: false }
  const composite = {}
  const filtered = {}
  const out = { filtered: [] as number[], history: [] as number[], dithers: [] as number[][] }
  const { probeFilter } = shaderRun<Filter>(PROBE_FILTER, ['probeFilter'], {
    ...reads,
    sp: { ...reads.sp, mode: [0, 0, flags, 0] },
    reflectionView: draw.behind
      ? { ...reads.reflectionView, radianceViewProj: BEHIND }
      : reads.reflectionView,
    spMotionOf: () => ({ ndc: draw.off ? [2, 0] : [0, 0], speed: 0 }),
    probePixels: [0],
    composite,
    filtered,
    historyOut: {},
    spProbeOrDead: () => probe,
    spTargetDither: (texel: number[], salt: number) => {
      out.dithers.push([...texel, salt])
      return DITHER
    },
    textureLoad: (texture: object, at: number[]) => {
      if (texture === composite) return FRESH
      if (texture === reads.historyInfo && String(at) === '2,2') return [0, 0, 0.5 + away, 1]
      const read = reads.textureLoad(texture, at)
      if (texture === reads.historyRadiance) read[2] = (at[0]! % 8) + 8 * (at[1]! % 8)
      return read
    },
    textureStore: (texture: object, _at: number[], value: number[]) => {
      if (texture === filtered) out.filtered = value
      else out.history = value
    },
  })
  probeFilter([...FILTERED, 0])
  return out
}

/** The last image’s uniform probes round where the point stood, each with its share of the read (`spCornerShare`): it stood a 32nd
 *  of a tile short of (2, 2), at 31.5 / 16 tiles each way. */
const NEAR = 31.5 / 16 - 1
const CORNERS = [
  [1, 1, (1 - NEAR) * (1 - NEAR)],
  [2, 1, NEAR * (1 - NEAR)],
  [1, 2, (1 - NEAR) * NEAR],
  [2, 2, NEAR * NEAR],
]

/** What the corners `read` hold at the filtered texel, weighed by their shares among them: their places, the texel’s rank. */
function historyOf(read: readonly number[][]) {
  const weight = read.reduce((sum, corner) => sum + corner[2]!, 0)
  const mean = (channel: number) =>
    read.reduce((sum, corner) => sum + corner[channel]! * corner[2]!, 0) / weight
  return [mean(0), mean(1), FILTERED[0]! + 8 * FILTERED[1]!]
}

// The filter's text is run, not matched: with a history, the light of the last image's probes round the point that stand on its plane
// (`exp2(-10000 · (distance / depth)²)` over a tenth: within 1.8 % of the depth, not at 1.85 %), by their shares among them, at this
// texel; the new light at the accumulation share of the images they hold, the word one image more, the longest's code the last; what
// the spatial filter reads rounded as the reference's 11-11-10 target, dithered by the texel and the image salted ten (`spQuantize`,
// `spTargetDither`), the history unrounded. Without one — none held, the history not asked, a dead probe, the point behind the last
// image's eye or off its view (`spHistoryTile`) — this image's radiance, unrounded, one image of it.
test('the temporal filter of the probes blends the last image’s probes on the same plane at the same texel by the images their history holds, rounds what it gives the spatial filter as the reference’s target, dithered, keeps its history unrounded, and leaves the radiance alone without a history', () => {
  const { spQuantize } = shaderRun<Quantize>(PROBE_FILTER, ['spQuantize'], {
    sp: { mode: [0, 0, SCREEN_PROBE_FLAGS.temporal, 0] },
  })
  /** Each run with a history: how it is drawn, the corners it reads, the images its history then holds. */
  const kept: [FilterDraw, number, number][] = [
    [{}, 3, 7],
    [{ held: 15 }, 3, 10],
    [{ away: 0.018 }, 4, 7],
    [{ away: 0.0185 }, 3, 7],
  ]
  for (const [draw, corners, images] of kept) {
    const why = JSON.stringify(draw)
    const { filtered, history, dithers } = filterAt(draw)
    const light = historyOf(CORNERS.slice(0, corners)).map((c, k) => c + (FRESH[k]! - c) / images)
    for (const [k, c] of light.entries())
      assert.ok(Math.abs(history[k]! - c) < 1e-12, `${why}: ${history} for ${light}`)
    assert.equal(history[3], HIT_WORD + (images < 10 ? images : 15), `${why}: its word`)
    const rounded = [...spQuantize(history.slice(0, 3), DITHER), 40]
    assert.deepEqual(filtered, rounded, `${why}: rounded as the target, dithered`)
    assert.notDeepEqual(filtered.slice(0, 3), history.slice(0, 3), `${why}: the history unrounded`)
    assert.deepEqual(dithers, [[...FILTERED, 10]], `${why}: the texel’s dither, salted ten`)
  }
  const without: Record<string, FilterDraw> = {
    'none held': { held: 0 },
    'the history not asked': { flags: 0 },
    'a dead probe': { depth: 0 },
    'its point behind the last image’s eye': { behind: true },
    'its point off the last image': { off: true },
  }
  for (const [why, draw] of Object.entries(without)) {
    const { filtered, history, dithers } = filterAt(draw)
    assert.deepEqual(filtered, FRESH, `${why}: the radiance alone, unrounded`)
    assert.deepEqual(history, [...FRESH.slice(0, 3), HIT_WORD + 1], `${why}: one image`)
    assert.equal(dithers.length, 0, `${why}: nothing rounded`)
  }
})

test('a pixel with backface diffuse light is told apart by what its material is, not by whether the level gathers that light: its depth weights, pdf lobe, history and rays follow `foliage`, only the backface light follows `backface`', () => {
  const high = screenProbeSources(
    kernelShapeOf(screenProbeSettings({ screenProbes: 'high' })),
    undefined,
    undefined,
    undefined,
    undefined,
    false,
  )
  for (const [name, source] of Object.entries(high)) {
    if (!['place', 'screenData', 'integrate', 'temporal', 'traceScreen'].includes(name)) continue
    const uses = [...source.code.matchAll(/\b(\w+)\.backface\b/g)].map((m) => m[0])
    const allowed = name === 'integrate' ? ['s.backface'] : []
    assert.deepEqual(
      [...new Set(uses)],
      allowed,
      `${name} reads the gather switch only for the light`,
    )
  }
  assert.match(
    high.place!.code,
    /spInterpolation\(pix,s\.P,s\.N,spDepthOf\(s\.P\),s\.foliage,vec3f\(0\.0\)\)/,
  )
  assert.match(high.place!.code, /spAdaptiveWeight\(pix,s\.P,s\.N,depth,s\.foliage,other/)
  assert.match(high.integrate!.code, /spInterpolation\(pixel,s\.P,s\.N,depth,s\.foliage,seen\)/)
  assert.match(high.screenData!.code, /spPdfLobe\(s\.N,s\.hair\|\|s\.foliage\)/)
  assert.match(high.screenData!.code, /spReproject\(pixel,s\.P,s\.N,s\.foliage,/)
  assert.match(high.temporal!.code, /spReproject\(id\.xy,s\.P,s\.N,s\.foliage,noise\)/)
  assert.match(high.integrate!.code, /spIntegrate\(pixel,cell,s,mode,s\.backface,/)
  assert.match(high.traceScreen!.code, /\(probe\.foliage\|\|!probe\.hair\)&&dot\(probe\.N,d\)<0\.0/)
})
