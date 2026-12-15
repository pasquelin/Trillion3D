import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { weightedTonemap, weightedUntonemap } from '../../../../math/src/wgsl/youngHistory.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import { REFLECTION_NOISE_TURNS } from '../../lighting/reflections/constants.ts'
import { REFLECTION_SURFACES_WGSL } from '../../lighting/reflections/surfacesWgsl.ts'
import { REFLECTION_TEXEL_WGSL } from '../../lighting/reflections/texelWgsl.ts'
import { DITHER_INTO_FLOAT_WGSL, ditherIntoFloat } from '../../post/taa/colorSpaceWgsl.ts'
import { REFLECTION_TEMPORAL_WINDOW_WGSL } from './temporalWindowWgsl.ts'

/**
 * THE CLAMP AND THE BLEND of the temporal accumulation (`REFLECTION_TEMPORAL_WGSL`):
 * - CLAMP: each history, in YCoCg, held within the box of the neighbourhood: the centre ± the window's extent for a rough lobe, the
 *   least and the most of the 3 × 3 for a mirror — its rays carry no lobe's noise, a highlight a jittered pixel sees one image in two stays
 *   within them, a ghost does not —, between by the roughness over `REFLECTION_MIRROR_ROUGHNESS` (`temporalBox`); the hit's taken whole,
 *   unless the surface's lies nearer the centre — then 0.8 of the surface's, a fifth of the hit's, so one error never loses the history at
 *   once, less by the lobe's share of a mirror, none for a true mirror, whose light is its hit's alone —, the surface's alone where the hit
 *   has none (`temporalHeldTo`). A history read at rest, a still view's one texel, is held no nearer the centre than the setting's
 *   deviations (`ReflectionView.denoise.y`) of its own noise, the spread its moment gives, at the window's light — the history's own
 *   where the light holds or grows, less as it falls, none on a light gone out —: the centre of pixels that share their rays swings by
 *   that noise image after image, past the window's extent, and a converged history held within the extent alone was clamped, its count
 *   cut, at every image; a change past it is held, and its count cut, at once. The farther the clamp moved it,
 *   `length(|Δ| / max(extent, 0.1))` — the 0.1 of its pre-exposed space, this image's pre-exposure divided out (`REFLECTION_CLAMP_FLOOR`) —, the
 *   less it is trusted, `0.75 · saturate(1 − d) + 0.25`. The history's second moment of luminance, by the same share of the two
 *   histories, is carried for the next image with the light the clamp left the history at: its spread round its own luminance kept,
 *   round the clamped one's — a light that changed is never taken for the history's noise, which the last filter reads
 *   (`bilateralTop`) and the box at rest reaches. A restart's moment holds the spread of the rays round it (`temporalRaysSpread`), its
 *   noise before its own images measure it: a young history at rest is held no nearer the centre than that noise either.
 * - BLEND: the count of the history chosen (the surface's past 0.5 of it) — one at least: a restart's history, written where none was
 *   kept, counts none for the last filter but holds the image it was written on — times that
 *   trust, plus one, the history's images at most (`ACCUMULATION_WGSL`, `temporalMostImages`) — the setting's; at full
 *   resolution the short law, two lerped to the setting's by the lobe's roughness over `REFLECTION_MIRROR_ROUGHNESS`
 *   (`reflectionHistoryLaw`), but for a near mirror's known hit's history read at rest, a still view's one texel, which softens nothing:
 *   the setting's —; a mirror's lobe's, whichever history it carries, no more than its hit's read can hold: within half a pixel of the
 *   curved image whose place the incidence leaves unknown (`temporalCurvedRead`). SETTLED — read at rest, its hit not followed moving,
 *   its surface's stillness told (the front surface's where its layer moves by nothing of its own, `frontStillAt`), the box this image
 *   alone draws, its widening at rest aside, leaving it where it was — longer than the setting's law takes to forget what it held before
 *   (`ReflectionView.forgetImages`, its run of settled images `historySettled`; the setting's until then), a history gains an image up to the setting's for each turn of the view's noise, a mirror's (`temporalRestImages`,
 *   `REFLECTION_NOISE_TURNS`: 96 of 12 for a true mirror, 54 for a lobe of 0.025, the setting's from 0.05 on), and is never shortened
 *   while it stays so: a still mirror's rays turn between answers image after image, by draws whose cycle (8) and the jitter's (a prime)
 *   never repeat in step, and an average of twelve keeps a third of a toggle's swing; settled, its swing over twelve images is under
 *   twelve over its count of the two answers apart, its mean theirs. A history at rest the widening alone keeps from the clamp — its own
 *   spread, which a leftover it carries swells — holds the setting's images at most. Any clamp, any motion, cuts the count to the
 *   setting's before its trust, then to the law, as before. The resolved value taken at one over that count, in
 *   light tonemapped by the denoiser's scale times the roughness over a mirror's: linear for a mirror, which keeps a highlight's energy,
 *   the denoiser's space for a rough lobe (`temporalBlend`). What is stored is made finite, held above zero and rounded into its
 *   halves by chance (`temporalStored`).
 */
export const REFLECTION_TEMPORAL_BLEND_WGSL = wgslBlock(
  'REFLECTION_TEMPORAL_BLEND_WGSL',
  [
    REFLECTION_SURFACES_WGSL,
    REFLECTION_TEXEL_WGSL,
    weightedTonemap,
    weightedUntonemap,
    DITHER_INTO_FLOAT_WGSL,
    REFLECTION_TEMPORAL_WINDOW_WGSL,
  ],
  `/** The images a pixel's history holds at most, \`rough\` the roughness of the lobe it traces, \`still\` whether the history it carries is
 *  the one read from its hit, a hit whose motion is known (\`temporalHitMotion\`), read at rest — a still view's one texel
 *  (\`TemporalHistory.still\`): the setting's. At full resolution the short law (\`reflectionHistoryLaw\`), two lerped up to the setting's
 *  by the roughness over \`REFLECTION_MIRROR_ROUGHNESS\`, for a history read from the surface, which a mirror's reflection moves unlike,
 *  from a hit whose motion is not known, or read between texels, and for a true mirror's (a roughness of zero) whatever it is read from;
 *  a near mirror's history read at rest, the setting's: a read that softens nothing, its images averaging noise alone. In motion every
 *  history is resampled, each image softening what it holds, and the short law holds: a sharper kernel keeps more of the noise at every
 *  frequency it keeps more of the content at, so no longer law read through it stays as near the truth as the short one read
 *  bilinearly for every share of noise (\`docs/engine/light-that-bounces/reflection-rays-the-screens-answer.md\`). A history settled at rest, the clamp leaving it in place,
 *  holds more, whatever it is read from (\`temporalRestImages\`). Where the pixel's light is a mover's (\`mover\`) at full resolution, a true
 *  mirror's ray is its own pixel's, exact, and its history either resampled where the moving reflection's image stood, each image blurring
 *  its edges, or read where it no longer stands: one image, lerped up to the setting's by the roughness over the mirror's. Held to two,
 *  the image after a mover stopped kept a third of the motion's blurred edges, which the 3 × 3's least and most of an edge hold, and
 *  forgot them as one over the count: the reflected block's outline more than four images after it stopped. Full resolution is a pixel's
 *  whose surface traces a ray a pixel, or whose light is its own ray's alone (\`own\`, \`resolvedOwn\`). */
fn temporalMostImages(rough:f32,still:bool,mover:bool,own:bool)->f32{
 let full=own||all(reflectionBlock()==vec2u(1u));
 let most=reflectionView.denoise.x;
 if(mover&&full){return mix(min(1.0,most),most,saturate(rough/REFLECTION_MIRROR_ROUGHNESS));}
 return select(reflectionHistoryLaw(rough,full),most,still&&full&&rough>0.0);
}
/** The images a settled history holds (\`temporalPixel\`: read at rest, its hit not followed moving, the clamp leaving it in place), \`most\`
 *  the images its lobe holds otherwise, \`mirror\` the lobe's share of a mirror (one less its roughness over \`REFLECTION_MIRROR_ROUGHNESS\`):
 *  a mirror's, the setting's for each turn of the view's noise (\`REFLECTION_NOISE_TURNS\`), 96 of 12, its one ray a pixel shared with no
 *  neighbour, so its noise is its own and the box round it holds its mean; a rough lobe's, whose rays its neighbours share and whose noise
 *  swings the box with it, the setting's; lerped between by the share, never under \`most\`. */
const REFLECTION_NOISE_TURNS:f32=${wgslF32(REFLECTION_NOISE_TURNS)};
fn temporalRestImages(most:f32,mirror:f32)->f32{
 return max(most,reflectionView.denoise.x*mix(1.0,REFLECTION_NOISE_TURNS,mirror));
}
/** The box a history is held to, in YCoCg (\`temporalPixel\`): the window's centre ± \`extent\` for a rough lobe, the 3 × 3's least and most
 *  for a mirror, between by \`mirror\`, the lobe's share of a mirror; widened to \`scatter\` round the centre at least. */
struct TemporalBox{lo:vec3f,hi:vec3f,}
fn temporalBox(window:TemporalWindow,extent:vec3f,scatter:f32,mirror:f32)->TemporalBox{
 let wide=max(extent,vec3f(scatter));
 return TemporalBox(min(mix(window.centre-wide,window.low,mirror),window.centre-vec3f(scatter)),max(mix(window.centre+wide,window.high,mirror),window.centre+vec3f(scatter)));
}
/** The two histories, the hit's \`hit\` and the surface's \`surface\`, each held to \`box\`, mixed by the surface's share \`alpha\`. */
fn temporalHeldTo(hit:vec3f,surface:vec3f,alpha:f32,box:TemporalBox)->vec3f{
 return mix(clamp(hit,box.lo,box.hi),clamp(surface,box.lo,box.hi),alpha);
}
/** The history \`kept\` and this image's \`now\`, both in the denoiser's space, blended at the share \`share\` of the latter, in light
 *  tonemapped by the denoiser's scale times the lobe's roughness \`rough\` over \`REFLECTION_MIRROR_ROUGHNESS\` (whole past it): a rough
 *  lobe's in the denoiser's space, where one bright sample of its tail weighs as the range, as it is read; a mirror's in linear light,
 *  its one ray a pixel no lobe's tail, so a highlight a jittered pixel sees one image in two keeps its energy where the denoiser's space
 *  would darken it; between, by the roughness, no step. Given back in the denoiser's space, the store's. */
fn temporalBlend(kept:vec3f,now:vec3f,share:f32,rough:f32)->vec3f{
 let full=reflectionToneScale();
 let scale=full*saturate(rough/REFLECTION_MIRROR_ROUGHNESS);
 if(scale==full){return mix(kept,now,share);}
 let a=weightedTonemap(reflectionLinear(kept),scale);
 let b=weightedTonemap(reflectionLinear(now),scale);
 return reflectionDenoised(weightedUntonemap(mix(a,b,share),scale));
}
/** The light \`light\` the history of the pixel \`coord\` stores, rounded into its halves (\`historyPack\`) up or down with the odds that
 *  make it right on average (\`ditherIntoFloat\`), by a draw of the pixel at the image's index, which runs on: no cycle of draws biases a
 *  pixel's mean. Rounded by the device, to the nearest half or toward zero, a history blended at one over 96 moved by nothing where the
 *  blend moved it by less than half a step of its halves, and kept for ever a leftover under 48 steps, 2.4 to 4.9 % of its light. The
 *  noise it adds is about √(count / 12) steps of a half: at 96 images, about a fifth of an 8-bit display's step. */
fn temporalStored(light:vec3f,coord:vec2i)->vec3f{
 return ${ditherIntoFloat('light', 'frameRandom(coord,reflectionView.temporal.z).x', 'rgba16float')};
}`,
)
