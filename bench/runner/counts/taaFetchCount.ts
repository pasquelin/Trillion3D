// The texels the temporal pass fetches for one display pixel of a still image whose history every
// pixel keeps, on flat surfaces with no pixel animation: each pass's fetches as its shipped WGSL
// issues them (`packages/sdk-browser/src/post/taa/`), per render texel for the analysis — the nearest
// velocity, the reprojection, the
// thin geometry detection where the setting asks for it (`temporalThinGeometry`, off by default),
// the shading rejection on its grid (`analysisStepOf`: a render texel, or a 2×2 of them, a grid
// texel), which brings its histories to the image, with the flicker measure its first stage where
// the level runs one, the
// spatial anti-aliaser —
// per history pixel for the history update, and per display pixel for the resolve that brings a
// history larger than the display down. The resurrected pixels' field is written only where a pixel
// is resurrected: none in a still image. A tiled pass's workgroup reads its inputs once for every
// texel of its tile, of which it writes the inner square, a grid texel's over the render texels it
// pools for the shading rejection (`REJECT_SHADING_TILE`,
// `REJECT_SHADING_STRIDE`); the thin geometry detection reads, at each stage, every texel of its span
// within the stage's ring (`ringTexels`, `tileWgsl.ts`) for the tile's own texels (ring 0). Every
// load, filtered sample and gather counts one; the words of a buffer (the page records, the occluder
// words) are no fetch. COUNTED, never timed: a pass's text that gains or loses a fetch breaks
// `taaFetchCount.test.ts`, which counts the fetches each program's text holds against this table.
//
//   node bench/runner/counts/taaFetchCount.ts
import type { TemporalAntialiasingLevel } from '../../../packages/sdk-core/src/contracts/compilerAbi.ts'
import { THIN_GEOMETRY_PLAN } from '../../../packages/sdk-browser/src/post/taa/thinGeometryWgsl.ts'
import {
  REJECT_SHADING_STRIDE,
  REJECT_SHADING_TILE,
} from '../../../packages/sdk-browser/src/post/taa/rejectionNetworkWgsl.ts'
import { ringTexels, type TilePlan } from '../../../packages/sdk-browser/src/post/taa/tileWgsl.ts'
import { analysisStepOf, taaKnobs } from '../../../packages/sdk-browser/src/post/taa/levels.ts'
import { velocityTileSlots } from '../../../packages/sdk-browser/src/post/taa/nearestSurfaceWgsl.ts'
import { TEXEL_TILE } from '../../../packages/sdk-browser/src/post/taa/velocityWgsl.ts'

/** A tiled pass's fetches: per stage, its ring and what a slot of it fetches. */
type TiledPass = { plan: TilePlan; stages: readonly { ring: number; fetches: number }[] }

/** A tiled pass's fetches per render texel: each stage's slots over the tile's texels. */
const perTexel = ({ plan, stages }: TiledPass) =>
  stages.reduce(
    (sum, { ring, fetches }) => sum + (fetches * ringTexels(plan, ring)) / ringTexels(plan, 0),
    0,
  )

/** The shading rejection's fetches per render texel written of `fetches` a texel of its tile. */
const perRejectTexel = (fetches: number) =>
  (fetches * REJECT_SHADING_TILE * REJECT_SHADING_TILE) /
  (REJECT_SHADING_STRIDE * REJECT_SHADING_STRIDE)

/**
 * Each pass: what a render texel (the analysis) or a display pixel (the history update) fetches,
 * and how many fetch calls its program's text holds (`sites`) — those of the blocks it lists
 * included, whether its entry reaches them or not.
 */
export const TAA_PASS_FETCHES = {
  // The workgroup's tile and its ring (`velocityTileWgsl`): each place's depth and velocity stage's
  // words loaded once, the 3×3's depths, vectors, flags and, on the field's levels, motions read from
  // it; the responsiveness the layers over the texel carry; the boundary's depth browse only where
  // the texel's vector differs from its dilated one. The pass reads no page record, no placement's
  // pose and no displacement atlas: the stage measured them (its text holds 5 sites, not 13).
  velocity: { perTexel: (2 * velocityTileSlots(TEXEL_TILE)) / TEXEL_TILE ** 2 + 1, sites: 5 },
  // The marks, the closest word, its dilated vector (`dilatedVector`: its offset's code in the marks
  // and the vector it names; the closest surface's depth only where that vector is the camera's
  // alone), the thin geometry coverage, the image's colour it packs for the history update, the
  // texel's own word of the last image, whose top byte its still witness counts down from
  // (`stillWitness`, e8014b064a); the 3×3 dilated vectors of the reprojection edge only where the
  // texel's velocity is offset (none on a flat surface). Its text also holds the closest surface's
  // depth the resurrection reads (`guide`), the marks of the texel whose surface a texel took, read
  // for its witness where it is no ridge itself (`witnessSighted`, none on a flat surface), and the
  // four reads of the vector a pixel's history follows (`followedVector`, fb9f11a270): the
  // distortion's offsets, the layers' motion, the image's colour and the translucency of the
  // layers' share, loaded only on an image whose layers move or refract — none on a still one, nor
  // here.
  reproject: { perTexel: 1 + 1 + 2 + 1 + 1 + 1, sites: 14 },
  // Where the level resurrects, in the reprojection: the marks and the depth the closest offset
  // names, whether the point lies off the frame's screen.
  guide: { perTexel: 2 },
  // Before the translucency: the flicker luma, the colour a texel, where the flicker measure or the
  // detection runs; the material's coverage, the identifier, where the detection runs (its page a
  // storage read, no fetch).
  measure: { luma: 1, coverage: 1, sites: 2 },
  // Where the detection runs. Its span: the depth, the reprojection word, the marks and the flicker
  // luma measured before the translucency (the material's coverage only on a texel that took a
  // neighbour's velocity); the reprojection word again two texels out and on the tile.
  thin: {
    perTexel: perTexel({
      plan: THIN_GEOMETRY_PLAN,
      stages: [
        { ring: 5, fetches: 4 },
        { ring: 2, fetches: 1 },
        { ring: 0, fetches: 1 },
      ],
    }),
    sites: 5,
  },
  // Its weight relaxation, a texel: the detection's word, the colour and the translucency the image
  // was composed with (the translucency's share of the colour's luma).
  relaxation: { perTexel: 3, sites: 3 },
  // The shading rejection, a texel of its tile, by the step of its grid: on the render texels, the
  // reprojection word, the colour, the translucency; on the 2×2, the words by one gather, the colour
  // by four loads (the image is bound unfiltered), the translucency by one bilinear tap and the
  // quad's closest texel by one gather of its depths; then the closest texel's dilated vector (its
  // offset's code in the marks and the vector it names) and the last image's shading history at the
  // point it names, five Catmull-Rom taps (`bicubicRead`'s site besides); a still quad — every quad
  // of a still image (`standsStill`) — the colour history where each of its texels sampled
  // (`phaseColorAt`, dbc9b49973), a load a render texel, four on the 2×2; the thin geometry mask,
  // read once for the flicker measure's relaxation and the rejection's, where the detection runs;
  // where the level resurrects, the resurrected frame's shading history at the point the closest
  // surface falls at there (the marks and the depth of that surface, a bilinear read); the flicker
  // measure, its first stage where the level runs one, the flicker luma measured before the
  // translucency (a bilinear tap on the 2×2), the flicker history at the point and the marks (a
  // gather on the 2×2) — it takes the word, the colour and the translucency from the rejection's own
  // loads, and passes its error and count in registers. Its text also holds both steps' reads, the
  // resurrected pixels' field (on the 2×2 the word of each texel of the quad, then the marks and the
  // depth of those it restarts), the analysis views' reads, and the three reads of the vector a
  // pixel's history follows past the dilated one's (`followedVector`, fb9f11a270: the distortion's
  // offsets, the layers' motion and the image's colour beside the translucency), loaded only on an
  // image whose layers move or refract — none on a still one, nor here.
  reject: {
    perTexel: {
      1: perRejectTexel(1 + 1 + 1 + 2 + 5 + 1),
      2: perRejectTexel(1 + 4 + 1 + 1 + 2 + 5 + 4),
    },
    flicker: perRejectTexel(3),
    thin: perRejectTexel(1),
    resurrection: perRejectTexel(3),
    sites: 31,
  },
  // Where the level runs it, the rejection's bits and the reprojection's word; where they ask for it —
  // a rejected or disoccluded edge, none in a still, kept image — its 3×3 lumas and the samples a
  // level browses, words of the LDR luma's buffer (`lumaAt`): no fetch. At every level it empties the
  // occluder words, a storage buffer's: no fetch.
  antiAlias: { perTexel: 2, sites: 2 },
  // Per history pixel: the vector, the rejection (by the step of its grid: the texel's, or a bilinear
  // tap of the grid, the bits of the grid texel and a gather of the four the tap blends, whether some
  // are resurrected and some not, 0ce5a59743), the anti-aliaser's offset (the kernel's five colours
  // and the reprojection's words are words of the scene colour's buffer, `sceneColorAt`,
  // `sceneWordAt`: no fetch); a kept pixel's history, the two loads, colour and validity, of its
  // own texel: a pixel of a still image slides none (`historyAt`, `OWN_TEXEL_SLIDE`); on the field's
  // levels the boundary and the jacobian. Its text also holds the rejection
  // of the texel the field sends the pixel to, read only where that texel is another — on the
  // boundary's texels alone, none on a flat surface —, the vector of a far texel of the kernel's
  // (`otherSurface`, 65d23f2834), read on an image where surfaces may move apart, none on a still
  // one, the history's centre tap a colour of negative lobes falls back to, the bits of a grid
  // texel alone (`analysisBitsAt`), which the anti-aliaser reads, and the five Catmull-Rom taps of
  // the colour and of the validity a pixel that slides reads in place of its own texel
  // (`historyRead`), or the validity's one bilinear tap where `temporalHistoryValidityBilinear`
  // asks for it (`validityRead`).
  update: { perPixel: { 1: 3, 2: 5 }, history: 2, field: 1 + 1, sites: 16 },
  // Per display pixel, where the history is larger than the display's: the sixteen history pixels
  // around it, their colour.
  resolveHistory: { perPixel: 16, sites: 1 },
} as const

/** The fetches of the temporal pass at `level` for an image drawn at `scale` of the display per
 *  axis: the analysis per render texel — without the flicker measure of the rejection where the level runs none,
 *  the anti-aliaser's target cleared, no fetch, where it browses no sample, without the frame a
 *  pixel may be resurrected from where the level does not resurrect, and without the thin
 *  geometry detection and the mask reads it feeds unless `thin` asks for it —, the history update
 *  per history pixel and the resolve that brings the history down, together per display pixel
 *  (`resolve`, the history at the level's percent of the display's), for a pixel that keeps its
 *  history (`kept`) or one that does not, and the sum per display pixel; and each pass's share of
 *  them (`passes`). A device that cannot make the history that large keeps it the display's size:
 *  not counted. */
export function countTaaFetches(
  scale: number,
  { level = 'max', kept = true, thin = false } = {} as {
    level?: Exclude<TemporalAntialiasingLevel, 'off'>
    kept?: boolean
    thin?: boolean
  },
) {
  const P = TAA_PASS_FETCHES,
    knobs = taaKnobs(level),
    work = thin ? knobs.thinWork : knobs.work,
    step = analysisStepOf(work)
  const factor = knobs.historyPercent / 100
  // Each pass's own, by its label (`TAA_*_PASS`): the analysis's a render texel, the update's and
  // the resolve's a display pixel. The display layers' resolve reads nothing where no filtering
  // blend is in the frame, which this count assumes.
  const passes = {
    measureFlickeringLuma: work.flicker || work.thin ? P.measure.luma : 0,
    measureThinCoverage: work.thin ? P.measure.coverage : 0,
    dilateVelocity: P.velocity.perTexel,
    decimateHistory: P.reproject.perTexel + (knobs.resurrection ? P.guide.perTexel : 0),
    detectThinGeometry: work.thin ? P.thin.perTexel : 0,
    relaxThinGeometry: work.thin ? P.relaxation.perTexel : 0,
    rejectShading:
      (P.reject.perTexel[step] +
        (work.flicker ? P.reject.flicker : 0) +
        (knobs.resurrection ? P.reject.resurrection : 0) +
        (work.thin ? P.reject.thin : 0)) /
      (step * step),
    spatialAntiAliasing: knobs.antiAliasIterations > 0 ? P.antiAlias.perTexel : 0,
    updateHistory:
      (P.update.perPixel[step] +
        (knobs.reprojectionField ? P.update.field : 0) +
        (kept ? P.update.history : 0)) *
      factor *
      factor,
    resolveHistory: factor > 1 ? P.resolveHistory.perPixel : 0,
    resolveDisplayLayers: 0,
  }
  const analysis =
    passes.measureFlickeringLuma +
    passes.measureThinCoverage +
    passes.dilateVelocity +
    passes.decimateHistory +
    passes.detectThinGeometry +
    passes.relaxThinGeometry +
    passes.rejectShading +
    passes.spatialAntiAliasing
  const resolve = passes.updateHistory + passes.resolveHistory + passes.resolveDisplayLayers
  return { analysis, resolve, perDisplayPixel: analysis * scale * scale + resolve, passes }
}

/** The temporal passes, by their labels (`TAA_*_PASS`), in their order. */
export type TaaPass = keyof ReturnType<typeof countTaaFetches>['passes']

function main() {
  const rows = (['low', 'medium', 'high', 'max'] as const).flatMap((level) =>
    [false, true].flatMap((thin) =>
      [1, 0.5].map((scale) => {
        const { analysis, resolve, perDisplayPixel } = countTaaFetches(scale, { level, thin })
        return { level, thin, scale, analysis, resolve, perDisplayPixel }
      }),
    ),
  )
  console.log('Temporal pass: fetches per render texel (analysis) and display pixel')
  console.table(rows)
}

if (import.meta.main) main()
