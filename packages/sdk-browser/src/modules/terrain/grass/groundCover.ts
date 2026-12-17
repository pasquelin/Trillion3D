import { SRGB_LUMINANCE } from '../../../../../math/src/color/color.ts'
import { clamp, saturate } from '../../../../../math/src/scalar/reals.ts'
import { dotVector3 } from '../../../../../math/src/vector/vector.ts'
import { MaterialGraph } from '../../../../../sdk-core/src/world/material/graph/api.ts'
import {
  copyMaterial,
  FORGET_FIELDS,
  HOLD,
  materialParameters,
  ownCopy,
} from '../../../../../sdk-core/src/world/material/material.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { Observed } from '../../../../../sdk-core/src/world/observed.ts'
import { FIELD_OUTPUTS } from '../../../../../sdk-core/src/world/material/graph/fieldOutputs.ts'
import type { World } from '../../../session/world/world.ts'
import { writeGraphValues } from '../../../session/world/repaint.ts'
import { weightsRead, type Pin } from '../layerBlend.ts'
import { weightsParameter } from '../layerTextures.ts'
import type { TerrainCover, TerrainState } from '../state.ts'
import { holdEntries, type GrassBladesEntry } from './bladesStore.ts'
import type { CheckedBlades } from './grassOptions.ts'
import type { Settings } from './grassCode.ts'
import { bladeCanopyRoughness, bladeLeafArea, bladeOcclusion } from './blades/blade.ts'
import { CANOPY_SHADING_MODEL } from '../../../materials/surface/canopy.ts'
import { namesShadingModel } from '../../../geometry/pages/surfaceRecord.ts'
import { BLADE_OCCLUSION_FLOOR, BLADE_OCCLUSION_K } from './blades/bladeWgsl.ts'
import {
  BLADE_SILHOUETTE,
  bladeSeedValues,
  createBladeSeedValues,
  type BladeSeedView,
} from './blades/seed.ts'

/**
 * THE GROUND UNDER A MEADOW OF BLADES: the bottom of the canopy, laid on the terrain's surface where
 * a layer that grows blades weighs. The blades an image draws hide a share of the ground alone — a
 * few per cent at 5 m at the default density, less past the rings' thinning and the fade to
 * `endCullDistance` —; the ground between them would read as the terrain's bare material, soil or
 * sand. Here the material its components wear (`TerrainState.worn`) is a copy of the page's whose
 * graph mixes, after the page's own outputs, its base colour and roughness toward the blades':
 *
 * `albedo = mix(ground, cover, 1 − exp(−Σ (λ + μ)))` — the roughness the same way toward the
 * canopy's (`bladeCanopyRoughness`), the blades' widened by the spread of their faces, a canopy
 * being no sheet facing the sky —, the cover the blades' mean colour weighted by
 * each variety's depth: `λ`, the optical depth of the canopy the image does not draw,
 * `λ = G · L · cot α · max(w − min(w·s, 1) · η · ring(d) · (1 − fade(d)), 0)`, and `μ`, the fine grass
 * under the blades, which hides `groundCover · w` of the ground at every distance,
 * `μ = −ln(1 − groundCover · w)`: the cover lays `1 − (1 − groundCover · w) · exp(−λ)`,
 * `groundCover · w` near the eye where every blade is drawn, the whole canopy far off where none is,
 * `L` the variety's leaf area (`bladeLeafArea`), `G` the share of it a blade shows across
 * (`BLADE_SILHOUETTE`), `α` the view's angle over the ground, `w` the layer's weight (none outside
 * the variety's `allowedDensityRange`), `s` the world's density factor where the variety follows it,
 * `η` the weight of its `heightLayer` (1 where it names none): a blade it shortens holds `η` of its
 * leaf area, the canopy keeps all of it — a mown grass tillers, a lawn at a tenth of the meadow's
 * height as closed a mat as the meadow —, so the cover lays the share the short blades drawn no
 * longer hold,
 * `ring` the share of blades the rings keep at `d` and `fade` the share the fade takes (`ringShare`,
 * `fadeShare`, twins of the seeding's), the rings' first radius `d0` from the focal length of the
 * view that draws the pixel (`viewFocal`), as the seeding takes it for that view. The blades drawn
 * and the cover make the whole canopy over the fine grass: `exp(−λ_drawn) · exp(−λ) = exp(−G · L ·
 * cot α · w)` at every distance and height, `λ_drawn` the blades' `G · η · L · cot α · min(w·s, 1) ·
 * ring · (1 − fade)`, so neither the rings at `d0 / 2`, `d0`, … nor the fade from
 * `startCullDistance` to `endCullDistance` leave an edge, in any view at any size it is drawn at;
 * with no fine grass (`groundCover` 0, `μ` 0) the cover is that complement alone.
 *
 * A blade's colour is the ground's drawn under it — this cover included — tinted at its root and
 * the colour it fades to (`bladeTint`): the cover's colour is the blades' mean over the covered
 * ground, the fixed point `C = ground + (mean(C) − ground) · cover` solved in closed form, so the
 * blades drawn and the cover laid are one canopy's colour. Each blade's shade follows the layer's
 * weight at its root (`bladeOcclusion`): the cover's, the weight at the pixel.
 *
 * The cover takes the light as the canopy it lays (`canopy.ts`): where the page's graph picks no
 * shading model and gives no `subsurfaceColor` of its own, the covered graph outputs the canopy
 * model (`CANOPY_SHADING_MODEL`) and, as its `subsurfaceColor`, the share it covers, `1 − exp(−Σ (λ
 * + μ))`, and its blades' `transmission` and `opacity` weighted by each variety's depth, as its
 * roughness is: the resolve leans its normal toward the eye by that share and lets the light
 * through it as the far blades do, so a blade faded into it (`bladeLobe`) and the cover it fades
 * into send the eye the same light, within 9 % under a sun of any height from any side — a
 * ground lit as a level sheet sent four times the far blades' light against a sun 10.9° high and
 * half of it with that sun behind the eye.
 *
 * The cover keeps the ground's grain: the canopy's colour is its mean times `r`, the ground's
 * luminance at the pixel over its mean about it (`groundMean`: the page's graph read again, each
 * of its textures `GRAIN_BIAS` levels coarser, `2^GRAIN_BIAS` pixels across), `r = (Y(ground) +
 * GRAIN_FLOOR) / (Y(mean) + GRAIN_FLOOR)`, at most `GRAIN_MOST`. So a closed canopy shows the
 * photo's light and dark as the meadow's own, darkened and tinted to the blades' colour, and its
 * mean over a few dozen pixels — `r`'s is 1 — is the blades' mean, which the blades drawn far off
 * meet without a seam. The fixed point holds with `a · r` for `a`; where nothing is covered the
 * ground is the page's, bit for bit, and a graph whose base colour reads no texture keeps none.
 *
 * Its cost: one copy of the page's graph and program, compiled once a grass starts or stops; per
 * pixel some fifty operations a variety, the canopy's normal and thin sheet some twenty more, and
 * no texture read where the page's graph reads the layer's weights already (`blendLayers`), and the page's base colour read once more at its coarse
 * levels for its grain (`groundMean`); per image, one comparison a variety, its values written
 * only when its fields or the world's density change.
 */

/** Where along its height the cover takes a blade's colour: the root's mix with the tip's the
 *  ground under a canopy shows on average.
 *  @internal */
export const COVER_HEIGHT = 0.3
/** The least facing of the view to the ground the cover reads: past it, the view along the
 *  ground is a canopy closed at every weight. */
const FACING_LEAST = 1e-3
/** The least optical depth the cover divides its colour by. */
const DEPTH_LEAST = 1e-6
/** How many levels coarser than its own each texture of the page's base colour is read for the
 *  ground's mean about a pixel (`groundMean`): its grain finer than `2^GRAIN_BIAS` pixels is what
 *  the cover keeps.
 *  @internal */
export const GRAIN_BIAS = 5
/** The luminance added to the ground's and its mean's before their ratio (`r`): a ground near
 *  black keeps its cover's colour, no grain drawn out of nothing. */
const GRAIN_FLOOR = 0.01
/** The most the ground's grain brightens the cover (`r`): a white pebble on a dark soil, held. */
const GRAIN_MOST = 4
/** The parts of a variety's values, in the order its vector parameters are written. */
const PARTS = ['colour', 'reach', 'rings', 'grow', 'light'] as const

type Vec3 = [number, number, number]
type Vec4 = [number, number, number, number]

/** @internal What one variety lays, as its four vector parameters hold it (`coverParameter`):
 *  - `colour`, its blades' mean colour unshaded `a + b · ground` (`b` its alpha, `coverColour`);
 *  - `reach`, its canopy's depth at weight 1 seen across (`G · L`), `start`, `end`, and its leaf
 *    area `L`, which shades its blades (`coverShade`);
 *  - `rings`, its rings' first radius at a unit focal length and at its widest: `d0` is
 *    `min(focal · slope, widest)`, as the seeding finds it (`bladeSeedValues`); then its
 *    `groundCover`, the share of the ground its fine grass hides at weight 1;
 *  - `grow`, its density factor `scale`, the weights it grows at, the roughness of its canopy
 *    laid as a surface (`bladeCanopyRoughness`): its blades' widened by the spread of their faces;
 *  - `light`, its blades' `transmission` and `opacity`, which the canopy's thin sheet takes. */
export interface CoverValues {
  colour: Vec4
  reach: Vec4
  rings: Vec4
  grow: Vec4
  light: Vec4
}

/** The cover values to fill (`coverValues`): those a slot holds until written, which lay none. */
const createCoverValues = (): CoverValues => ({
  colour: [0, 0, 0, 0],
  reach: [0, -1, 0, 0],
  rings: [1, 1, 0, 0],
  grow: [1, 0, 1, 0.5],
  light: [0, 1, 0, 0],
})

/** The name of the vector parameter `part` of the variety a covered graph holds at `slot`.
 *  @internal */
export const coverParameter = (slot: number, part: keyof CoverValues) =>
  `terrainGrassCover${slot}${part[0]!.toUpperCase()}${part.slice(1)}`

/**
 * The mean colour of `variety`'s blades over `ground`, unshaded, as `[a, b]`: `a + b · ground`,
 * linear. A blade's colour (`bladeColour`) at `COVER_HEIGHT` along it — its root tinted by the
 * ground by `groundTint` — dried by `dryness`, its tone's variation even on average; its shade
 * (`coverShade`) the layer's weight's.
 *  @internal */
export function coverColour(variety: CheckedBlades): [Vec3, number] {
  const into: Vec4 = [0, 0, 0, 0]
  writeCoverColour(variety, into)
  return [[into[0], into[1], into[2]], into[3]]
}

/** `coverColour` written into `into` from `at`, `b` its fourth: a blade's colour at `t` along it,
 *  `COVER_HEIGHT` where unsaid. */
function writeCoverColour(
  variety: CheckedBlades,
  into: { [k: number]: number },
  at = 0,
  t = COVER_HEIGHT,
) {
  const { rootColor, tipColor, dryColor, groundTint, dryness } = variety.blades
  for (let k = 0; k < 3; k++)
    into[at + k] =
      (1 - dryness) * ((1 - t) * (1 - groundTint) * rootColor[k]! + t * tipColor[k]!) +
      dryness * dryColor[k]!
  into[at + 3] = (1 - dryness) * (1 - t) * groundTint
}

/** The shade of `values`' blades at `COVER_HEIGHT` at weight `w`: a blade's (`bladeOcclusion`), the
 *  weight its root's.
 *  @internal */
export const coverShade = (values: CoverValues, w: number) =>
  bladeOcclusion({ leafArea: values.reach[3] }, COVER_HEIGHT, w)

/** The share of a variety's blades the rings keep at `d` from the eye, `d0` their first radius:
 *  all nearer than `d0 / 2`; past it, in the ring of level `k`, the level's `4^−k` less the share
 *  its thinning took (`bladeThinKeeps`: a quarter of its cells carried by their parent, kept
 *  whatever, the others kept while their hash passes `log2(d / d0) + 1 − k`).
 *  @internal */
export function ringShare(d: number, d0: number) {
  const x = Math.max(Math.log2(d / d0) + 1, 0)
  return 2 ** (-2 * Math.floor(x)) * (1 - 0.75 * (x - Math.floor(x)))
}

/** The share of a variety's blades the fade to `end` took at `d` (`bladeFade`): smooth from
 *  `start` to `end`, all at `end` and past. A start at the end or past it is written just before it
 *  (`coverValues`): the step there.
 *  @internal */
export function fadeShare(d: number, start: number, end: number) {
  const t = saturate((d - start) / (end - start))
  return t * t * (3 - 2 * t)
}

/** The rings' first radius of `values`' variety in a view of `focal` pixels at a unit depth.
 *  @internal */
export const ringRadiusAt = (values: CoverValues, focal: number) =>
  Math.min(focal * values.rings[0], values.rings[1])

/** The share of a variety's blades the image draws at weight `w`, `d` from the eye in a view of
 *  `focal` pixels at a unit depth (`drawnShare · h · depth · cot α` their optical depth, `h` the
 *  height layer's weight): its blades kept by the weight — `w · s`, at most all —, the rings and
 *  the fade.
 *  @internal */
export function drawnShare(values: CoverValues, w: number, d: number, focal: number) {
  const [, start, end] = values.reach
  return (
    Math.min(w * values.grow[0], 1) *
    ringShare(d, ringRadiusAt(values, focal)) *
    (1 - fadeShare(d, start, end))
  )
}

/** Whether a variety grows at weight `w`: above the first of its `allowedDensityRange`, up to the
 *  second, as the seeding keeps a blade (`bladeSeed`). */
const grows = (values: CoverValues, w: number) => w > values.grow[1] && values.grow[2] >= w

/** The cotangent of the view's angle over the ground, `facing` the cosine of its angle to the
 *  ground's normal, held above `FACING_LEAST`.
 *  @internal */
export function viewCotangent(facing: number) {
  const mu = Math.max(facing, FACING_LEAST)
  return Math.sqrt(Math.max(1 - mu * mu, 0)) / mu
}

/** The optical depth of the canopy of a variety the image does not draw, at weight `w`, `d` from
 *  the eye, `cot` the view's cotangent over the ground (`viewCotangent`), in a view of `focal`
 *  pixels at a unit depth, its height layer weighing `h` (1 where it names none): what the cover
 *  lays — the whole canopy `w` less the blades drawn, each holding `h` of its leaf area.
 *  @internal */
export function missingDepth(
  values: CoverValues,
  w: number,
  d: number,
  cot: number,
  focal: number,
  h = 1,
) {
  if (!grows(values, w)) return 0
  return values.reach[0] * cot * Math.max(w - h * drawnShare(values, w, d, focal), 0)
}

/** The least share of the ground the fine grass leaves seen: its depth `μ` stays finite. */
const FINE_LEAST = 1e-6
/** `−ln floor`: `K` times the depth at which the blades' occlusion (`bladeOcclusion`) reaches its
 *  floor (`fineLit`). */
const FLOOR_DEPTH = -Math.log(BLADE_OCCLUSION_FLOOR)

/** @internal The optical depth of the fine grass under a variety's blades at weight `w`: `−ln(1 −
 *  groundCover · w)`, the ground it hides at every distance, none where the variety grows none. */
export function fineDepth(values: CoverValues, w: number) {
  if (!grows(values, w)) return 0
  return -Math.log(Math.max(1 - values.rings[2] * w, FINE_LEAST))
}

/**
 * The mean shade of the fine grass under a variety's blades, as seen from above, at weight `w`, its
 * depth `mu` (`fineDepth`): what is seen of it lies at the depth `τ` with the density `e^−τ` (the
 * share of the view it stops there), and a leaf there is shaded by the blades' own law
 * (`bladeOcclusion`, at the ground: `max(exp(−K · (L·w + τ)), floor)`), the blades' canopy `L·w`
 * over it and the fine grass's above it. Its mean, `∫₀^μ e^−τ shade(τ) dτ / (1 − e^−μ)`, closed:
 * `(e^−a · (1 − e^−(1+K)m) / (1 + K) + floor · (e^−m − e^−μ)) / (1 − e^−μ)`, `a = K·L·w`, `m` the
 * depth where the shade reaches its floor (`(−ln floor − a) / K`), held within `[0, μ]`. Times `mu`
 * (`fineLit`): 0 where it has no depth, as its weight in the cover's colour.
 *  @internal */
export function fineLit(values: CoverValues, w: number, mu: number) {
  const k = BLADE_OCCLUSION_K,
    a = k * values.reach[3] * w,
    left = Math.exp(-mu)
  const m = clamp((FLOOR_DEPTH - a) / k, 0, mu)
  const seen =
    (Math.exp(-a) * (1 - Math.exp(-(1 + k) * m))) / (1 + k) +
    BLADE_OCCLUSION_FLOOR * (Math.exp(-m) - left)
  return (mu * seen) / Math.max(1 - left, DEPTH_LEAST)
}

/** The ground's grain the cover keeps at a pixel (`r`): the ground's luminance over its mean's
 *  about it, each lifted by `GRAIN_FLOOR`, at most `GRAIN_MOST`.
 *  @internal */
export function groundGrain(colour: readonly number[], mean: readonly number[]) {
  const y = (c: readonly number[]) => dotVector3(c, SRGB_LUMINANCE) + GRAIN_FLOOR
  return Math.min(y(colour) / y(mean), GRAIN_MOST)
}

/**
 * The colour and roughness a covered graph gives over `ground` (its colour, its `mean` about the
 * pixel where the page's colour reads a texture — `groundMean` —, and its roughness), the
 * varieties `laid` at their weights — `h` their height layer's, 1 where unsaid —, `d` from the eye, `facing` the view to the ground's normal, in a
 * view of `focal` pixels at a unit depth: the graph's arithmetic (`coverGraph`). Its colour `C` is
 * the fixed point `C = ground + (mean − ground) · cover`, `mean` the blades' over `C` with the
 * ground's grain `r` (`groundGrain`, 1 with no `mean`) — `Σ λ · shade · (a · r + b · C) / Σ λ`
 * —: `C = (ground · (1 − cover) + cover · min(r · P / D, 1)) / (1 − cover · Q / D)`, `P` and `Q`
 * the sums of `λ · shade · a` and `λ · shade · b`, `D` of `λ`. The canopy's thin sheet
 * (`canopy.ts`): the share `cover` it lays, its blades' `transmission` and `opacity` weighted by
 * their depth, as the roughness is.
 *  @internal */
export function coveredSurface(
  ground: { colour: readonly number[]; mean?: readonly number[]; roughness: number },
  laid: readonly { values: CoverValues; w: number; h?: number }[],
  d: number,
  facing: number,
  focal: number,
) {
  const cot = viewCotangent(facing)
  let depth = 0,
    tint = 0,
    rough = 0,
    through = 0,
    stops = 0
  const colour = [0, 0, 0]
  for (const { values, w, h } of laid) {
    // The canopy not drawn shaded as the blades are, the fine grass by its own depth (`fineLit`).
    const missing = missingDepth(values, w, d, cot, focal, h),
      fine = fineDepth(values, w)
    const l = missing + fine,
      lit = missing * coverShade(values, w) + fineLit(values, w, fine)
    depth += l
    tint += lit * values.colour[3]
    rough += l * values.grow[3]
    through += l * values.light[0]
    stops += l * values.light[1]
    for (let k = 0; k < 3; k++) colour[k] += lit * values.colour[k]!
  }
  const inverse = 1 / Math.max(depth, DEPTH_LEAST),
    cover = 1 - Math.exp(-depth)
  const held = 1 / (1 - cover * tint * inverse)
  const grain = ground.mean ? groundGrain(ground.colour, ground.mean) : 1
  const canopy = (k: number) =>
    ground.mean ? Math.min(colour[k]! * inverse * grain, 1) : colour[k]! * inverse
  return {
    colour: [0, 1, 2].map(
      (k) => (ground.colour[k]! * (1 - cover) + cover * canopy(k)) * held,
    ) as Vec3,
    roughness: ground.roughness + (rough * inverse - ground.roughness) * cover,
    cover,
    transmission: through * inverse,
    opacity: stops * inverse,
  }
}

/** A view of `focal` pixels at a unit depth, as the seeding takes it for its rings alone. */
const RING_VIEW: { -readonly [K in keyof BladeSeedView]: BladeSeedView[K] } = {
  eye: [0, 0, 0],
  lift: 0,
  localToClip: new Float64Array(16),
  forward: [0, 0, 1],
  focal: 1,
  near: 0.1,
  width: 1,
  height: 1,
  pyramid: false,
  albedo: false,
}
const RING_GROUND: readonly [number, number] = [0, 0]
const ringValues = createBladeSeedValues()
/** A focal length past which every variety's rings are at their widest. */
const FOCAL_WIDEST = 1e9

/** The rings' first radius the seeding gives `variety` at `focal` pixels at a unit depth
 *  (`bladeSeedValues`), none where it grows none. */
function seedRadius(variety: CheckedBlades, scale: number, focal: number) {
  RING_VIEW.focal = focal
  return bladeSeedValues(variety, scale, 0, RING_VIEW, RING_GROUND, ringValues)
}

/** `into` written for `variety` — its fine grass's share of the ground (`groundCover`) —, the world's density
 *  factor `scale`: its colour (`coverColour`), its rings' first radius at a unit focal length and
 *  at its widest and its cull distances the seeding's own (`bladeSeedValues`); none drawn where it
 *  grows none.
 *  @internal */
export function coverValues(
  variety: CheckedBlades,
  scale: number,
  into: CoverValues = createCoverValues(),
): CoverValues {
  writeCoverColour(variety, into.colour)
  const s = variety.enableDensityScaling ? scale : 1,
    seeded = Math.max(s, 1e-6),
    leaf = bladeLeafArea(variety)
  into.reach[0] = BLADE_SILHOUETTE * leaf
  const unit = seedRadius(variety, seeded, 1)
  // Where it grows none, its rings draw nothing: past `end` from the first metre.
  const end = unit ? unit.end : 0
  into.reach[1] = Math.min(unit ? unit.start : -1, end - 1e-3)
  into.reach[2] = end
  into.reach[3] = leaf
  into.rings[0] = unit ? unit.d0 : 1
  into.rings[1] = unit ? seedRadius(variety, seeded, FOCAL_WIDEST)!.d0 : 1
  into.rings[2] = variety.groundCover
  into.grow[0] = s
  into.grow[1] = variety.allowedDensityRange[0]
  into.grow[2] = variety.allowedDensityRange[1]
  into.grow[3] = bladeCanopyRoughness(variety.blades.roughness)
  into.light[0] = variety.blades.transmission
  into.light[1] = variety.blades.opacity
  return into
}

/** The pin of the weights of four `group` the page's graph `g` reads already (`blendLayers`), or a
 *  read of them made in `g`. */
function weightsOf(g: MaterialGraph, group: number, reads: Map<number, Pin>) {
  let read = reads.get(group)
  if (read) return read
  const name = weightsParameter(group)
  for (const node of g.nodes) {
    const from = node.kind === 'textureSample' ? node.inputs.texture : undefined
    const texture = from && g.nodes[from.node]
    if (texture?.kind === 'textureParameter' && texture.props.name === name)
      read = { node: node.id, output: 0 }
  }
  read ??= weightsRead(g, group)
  reads.set(group, read)
  return read
}

/** The names of the layers' weights (`weightsParameter`): their stem, a group's rank after it. */
const WEIGHTS_NAME = new RegExp(`^${weightsParameter(0).slice(0, -1)}\\d+$`)

/** Whether the node `id` of `g` reads a texture of the terrain's weights (`weightsRead`). */
function readsWeights(g: MaterialGraph, id: number) {
  const from = g.nodes[id]!.inputs.texture
  const name = from && g.nodes[from.node]!.props.name
  return typeof name === 'string' && WEIGHTS_NAME.test(name)
}

/**
 * The mean of the ground `pin` of `g` about the pixel: the nodes it is computed by made again in
 * `g`, each texture read that its footprint picks the level of (`mipMode` `none`, or a `bias`)
 * read `GRAIN_BIAS` levels coarser — the terrain's weights and a read at a level of its own as
 * they are, shared —, so the ground at a footprint `2^GRAIN_BIAS` times the pixel's. None where
 * `pin` reads no such texture: its grain, if any, is not a texture's.
 *  @internal */
export function groundMean(g: MaterialGraph, pin: Pin): Pin | undefined {
  const cone = new Set<number>()
  const walk = [pin.node]
  while (walk.length) {
    const id = walk.pop()!
    if (cone.has(id)) continue
    cone.add(id)
    for (const from of Object.values(g.nodes[id]!.inputs)) walk.push(from.node)
  }
  const made = new Map<number, number>()
  const count = g.nodes.length
  for (let id = 0; id < count; id++) {
    if (!cone.has(id)) continue
    const node = g.nodes[id]!
    const props = { ...node.props }
    const inputs = { ...node.inputs }
    let moved = false
    for (const [name, from] of Object.entries(inputs)) {
      const to = made.get(from.node)
      if (to === undefined) continue
      inputs[name] = { node: to, output: from.output }
      moved = true
    }
    if (node.kind === 'textureSample' && props.mipMode !== 'level' && !readsWeights(g, id)) {
      if (props.mipMode === 'bias' && inputs.mip) inputs.mip = g.add(inputs.mip, GRAIN_BIAS)
      else props.constMip = (props.mipMode === 'bias' ? (props.constMip as number) : 0) + GRAIN_BIAS
      props.mipMode = 'bias'
      moved = true
    }
    if (moved) made.set(id, g.addNode(node.kind, props, inputs, g.textures.get(id)).node)
  }
  const to = made.get(pin.node)
  return to === undefined ? undefined : { node: to, output: pin.output }
}

/** The ground's grain at a pixel in `g` (`groundGrain`), `ground` its colour, `mean` its mean. */
function grainOf(g: MaterialGraph, ground: Pin, mean: Pin) {
  const weights = g.constant(...SRGB_LUMINANCE)
  const y = (c: Pin) => g.add(g.dot(c, weights), GRAIN_FLOOR)
  return g.min(g.divide(y(ground), y(mean)), GRAIN_MOST)
}

/**
 * A copy of the surface graph `page` whose base colour — and roughness, where it wires one — the
 * varieties laying on the layers `layers` (one a slot, by the layer's rank), their height layers
 * `heights` (by rank, `null` or unsaid for none), cover (`coveredSurface`, the same arithmetic),
 * each slot's values its vector parameters (`coverParameter`), at none until written: nothing
 * covered. Where the page picks no shading model — neither its graph nor its material (`named`,
 * whose model the graph's output could not change, `namesShadingModel`) — and gives no `subsurfaceColor`,
 * it lights its canopy as the far blades (`CANOPY_SHADING_MODEL`, its share, transmission and
 * opacity in that output); a page that does keeps its own, its cover lit as a level ground. None
 * for a graph of no base colour, of another domain or of a closure tree, which no cover lays on.
 *  @internal */
export function coverGraph(
  page: MaterialGraph,
  layers: readonly number[],
  own = false,
  heights: readonly (number | null)[] = [],
  named = false,
) {
  if (page.domain !== 'surface' || page.closureRoot !== undefined || !page.outputs.baseColor)
    return undefined
  const g = own ? page : page.clone()
  const ground = g.outputs.baseColor!,
    roughness = g.outputs.roughness
  const one = g.constant(1),
    zero = g.constant(0)
  const d = g.length(g.subtract(g.cameraPosition(), g.worldPosition()))
  const mu = g.max(g.dot(g.cameraVector(), g.vertexNormal()), FACING_LEAST)
  const cot = g.divide(g.sqrt(g.max(g.oneMinus(g.multiply(mu, mu)), 0)), mu)
  const focal = g.viewFocal()
  const view: CoverView = { one, zero, d, cot, focal, reads: new Map() }
  const sums: CoverSums = {
    ...{ depth: zero, tint: zero, rough: zero },
    ...{ through: zero, stops: zero, colour: g.constant(0, 0, 0) },
  }
  layers.forEach((layer, slot) => addLayerCover(g, view, sums, layer, slot, heights[slot] ?? null))
  layCover(g, sums, ground, roughness, layers.length > 0, named)
  return g
}

/** What every layer's cover reads of the pixel in a cover's graph: 1 and 0, the eye's distance,
 *  the cotangent of its angle to the ground, the view's focal, and the weights read by group. */
type CoverView = {
  readonly one: Pin
  readonly zero: Pin
  readonly d: Pin
  readonly cot: Pin
  readonly focal: Pin
  readonly reads: Map<number, Pin>
}

/** What the layers' covers add up to: the canopy's depth, its tint, roughness, light through and
 *  its stops, each by depth, and its colour. */
type CoverSums = { depth: Pin; tint: Pin; rough: Pin; through: Pin; stops: Pin; colour: Pin }

/** The values of slot `slot` in a cover's graph `g` (`coverParameter`), at none until written, by
 *  their channels. */
function slotValues(g: MaterialGraph, slot: number) {
  const unwritten = createCoverValues()
  const [c, reach, rings, grow, light] = PARTS.map((part) =>
    g.vectorParameter(coverParameter(slot, part), unwritten[part]),
  )
  const [lambda, start, end, leaf] = ['r', 'g', 'b', 'a'].map((m) => g.channel(reach!, m))
  const [slope, widest, fine] = ['r', 'g', 'b'].map((m) => g.channel(rings!, m))
  const [scale, low, high, r] = ['r', 'g', 'b', 'a'].map((m) => g.channel(grow!, m))
  return {
    ...{ c: c!, light: light!, lambda: lambda!, start: start!, end: end!, leaf: leaf! },
    ...{
      slope: slope!,
      widest: widest!,
      fine: fine!,
      scale: scale!,
      low: low!,
      high: high!,
      r: r!,
    },
  }
}

/** A slot's values by their channels (`slotValues`). */
type SlotValues = ReturnType<typeof slotValues>

/** The cover of the variety on layer `layer` in slot `slot` added to `sums`, `tall` its height
 *  layer, if any. */
function addLayerCover(
  g: MaterialGraph,
  view: CoverView,
  sums: CoverSums,
  layer: number,
  slot: number,
  tall: number | null,
) {
  const { one, zero, cot } = view
  const w = g.channel(weightsOf(g, layer >> 2, view.reads), 'rgba'[layer & 3]!)
  const p = slotValues(g, slot)
  // Above the least weight, the least excluded, up to the most, the most included.
  const within = g.multiply(
    g.if(p.low, w, zero, undefined, one),
    g.if(p.high, w, one, undefined, zero),
  )
  const drawn = bladesDrawn(g, view, p, w, tall)
  const missing = g.multiply(
    g.multiply(g.multiply(p.lambda, cot), within),
    g.max(g.subtract(w, drawn), 0),
  )
  // The fine grass under the blades: `−ln(1 − groundCover · w)` where the variety grows.
  const left = g.max(g.oneMinus(g.multiply(g.multiply(p.fine, w), within)), FINE_LEAST)
  const mu = g.multiply(g.log(left), -1)
  const l = g.add(missing, mu)
  const lit = coverLit(g, p.leaf, w, missing, mu, left)
  sums.depth = g.add(sums.depth, l)
  sums.tint = g.add(sums.tint, g.multiply(lit, g.channel(p.c, 'a')))
  sums.rough = g.add(sums.rough, g.multiply(l, p.r))
  sums.through = g.add(sums.through, g.multiply(l, g.channel(p.light, 'r')))
  sums.stops = g.add(sums.stops, g.multiply(l, g.channel(p.light, 'g')))
  sums.colour = g.add(sums.colour, g.multiply(lit, g.channel(p.c, 'rgb')))
}

/** The share of a layer of weight `w` its blades draw at the pixel: by their rings and their fade,
 *  their height layer's share where `tall` names one (`missingDepth`). */
function bladesDrawn(
  g: MaterialGraph,
  view: CoverView,
  p: SlotValues,
  w: Pin,
  tall: number | null,
) {
  const { d } = view
  const d0 = g.min(g.multiply(view.focal, p.slope), p.widest)
  const x = g.max(g.add(g.log2(g.divide(d, d0)), 1), 0)
  const ring = g.multiply(
    g.exp2(g.multiply(g.floor(x), -2)),
    g.subtract(1, g.multiply(g.frac(x), 0.75)),
  )
  const t = g.saturate(g.divide(g.subtract(d, p.start), g.subtract(p.end, p.start)))
  const fade = g.multiply(g.multiply(t, t), g.subtract(3, g.multiply(t, 2)))
  let drawn = g.multiply(g.multiply(g.min(g.multiply(w, p.scale), 1), ring), g.oneMinus(fade))
  // The blades drawn hold their height layer's share of the canopy's leaf area (`missingDepth`).
  if (tall !== null)
    drawn = g.multiply(drawn, g.channel(weightsOf(g, tall >> 2, view.reads), 'rgba'[tall & 3]!))
  return drawn
}

/** The light a layer's cover sends up: its `missing` blades shaded at `COVER_HEIGHT`, and its fine
 *  grass of depth `mu`, `left` the share it leaves, seen from above (`fineLit`). */
function coverLit(g: MaterialGraph, leaf: Pin, w: Pin, missing: Pin, mu: Pin, left: Pin) {
  // `bladeOcclusion` at `COVER_HEIGHT`, the layer's weight at the pixel the blades' at their root.
  const shading = g.multiply(g.multiply(leaf, w), -BLADE_OCCLUSION_K * (1 - COVER_HEIGHT))
  const shade = g.min(g.max(g.exp(shading), BLADE_OCCLUSION_FLOOR), 1)
  // The fine grass seen from above, shaded by its depth (`fineLit`), `e^−μ` the share left.
  const k = BLADE_OCCLUSION_K
  const a = g.multiply(g.multiply(leaf, w), k)
  const floorDepth = g.min(g.max(g.divide(g.subtract(FLOOR_DEPTH, a), k), 0), mu)
  const seen = g.add(
    g.divide(
      g.multiply(g.exp(g.multiply(a, -1)), g.oneMinus(g.exp(g.multiply(floorDepth, -(1 + k))))),
      1 + k,
    ),
    g.multiply(g.subtract(g.exp(g.multiply(floorDepth, -1)), left), BLADE_OCCLUSION_FLOOR),
  )
  const fineSeen = g.divide(g.multiply(mu, seen), g.max(g.oneMinus(left), DEPTH_LEAST))
  return g.add(g.multiply(missing, shade), fineSeen)
}

/** The layers' covers `sums` laid over the page's `ground` colour and `roughness` in `g`, the
 *  canopy keeping the ground's grain where `some` layer is; its light where the page picks no
 *  model (`named`) and gives no thin sheet itself (`canopy.ts`). */
function layCover(
  g: MaterialGraph,
  sums: CoverSums,
  ground: Pin,
  roughness: Pin | undefined,
  some: boolean,
  named: boolean,
) {
  const inverse = g.divide(1, g.max(sums.depth, DEPTH_LEAST))
  const cover = g.oneMinus(g.exp(g.multiply(sums.depth, -1)))
  const bare = g.multiply(ground, g.oneMinus(cover))
  // The canopy's colour keeps the ground's grain about its mean (`groundGrain`).
  let canopy = g.multiply(sums.colour, inverse)
  const mean = some ? groundMean(g, ground) : undefined
  if (mean) canopy = g.min(g.multiply(canopy, grainOf(g, ground, mean)), 1)
  const laid = g.add(bare, g.multiply(cover, canopy))
  const held = g.divide(1, g.subtract(1, g.multiply(cover, g.multiply(sums.tint, inverse))))
  g.output('baseColor', g.multiply(laid, held))
  if (roughness) g.output('roughness', g.lerp(roughness, g.multiply(sums.rough, inverse), cover))
  // The canopy's light (`canopy.ts`), where the page picks no model and gives no thin sheet itself.
  if (!named && !g.outputs.shadingModel && !g.outputs.subsurfaceColor) {
    g.output('shadingModel', g.constant(CANOPY_SHADING_MODEL))
    const sheet = g.appendVector(g.multiply(sums.through, inverse), g.multiply(sums.stops, inverse))
    g.output('subsurfaceColor', g.appendVector(cover, sheet))
  }
}

/** The parameters of a graph made of a plain material's fields (`fieldGraph`), by field. */
const FIELD_PARAMETERS = {
  color: 'terrainFieldColor',
  roughness: 'terrainFieldRoughness',
  metalness: 'terrainFieldMetalness',
  emissive: 'terrainFieldEmissive',
  emissiveIntensity: 'terrainFieldEmissiveIntensity',
} as const
/** The kinds whose plain fields a graph of them reads as they do (`fieldsCovered`). */
const FIELD_KINDS: ReadonlySet<string> = new Set(['meshStandard', 'meshPhysical'])

/** Whether the colour `c` is black. */
const black = (c: unknown) => {
  const colour = c as { r: number; g: number; b: number } | null
  return !colour || (colour.r === 0 && colour.g === 0 && colour.b === 0)
}

/**
 * Whether `material`, a plain material (no graph), reads as a graph of its fields (`fieldGraph`)
 * exactly, the cover then laid on it: a standard or physical surface, opaque, cut by no alpha,
 * tinted by no vertex colour, of a base colour and its map, a roughness, a metalness and an
 * emission alone, of the index 1.5 — a field that stands for another output (a normal, an
 * occlusion, a coat, a transmission, a subsurface tint, a specular…, `FIELD_OUTPUTS`) or another
 * map, no cover: the channels and spaces a plain surface reads its other maps in, and the
 * reflectance another index gives, are its own, which no graph of its fields would reproduce bit
 * for bit. Another kind (a lambert, a phong…) is lit by its own family, no graph's.
 */
function fieldsCovered(material: Material) {
  if (material.graph || !FIELD_KINDS.has(material.kind)) return false
  if (material.transparent || material.vertexColors || material.alphaTest > 0) return false
  for (const [key, value] of materialParameters(material)) {
    if (value == null || !Object.hasOwn(FIELD_OUTPUTS, key)) continue
    if (Object.hasOwn(FIELD_PARAMETERS, key) || key === 'map') continue
    // Read by no opaque surface of no transmission, or only with a map it does not hold.
    if (key === 'opacity' || key === 'thickness' || key === 'aoMapIntensity') continue
    if (key === 'transmission' && value === 0) continue
    // The index of 1.5 reflects 4 % head on, the graph's `specular` of 0.5 the same.
    if (key === 'ior' && value === 1.5) continue
    if (key === 'subsurfaceColor' && black(value)) continue
    return false
  }
  return true
}

/**
 * A surface graph of `material`'s plain fields (`fieldsCovered` says it has no other): its base
 * colour the `color` times the `map`'s colour where it holds one, read at the map's own coordinate
 * set; its roughness, metalness and emission (`emissive · emissiveIntensity`) the fields' — each a
 * parameter (`FIELD_PARAMETERS`) the cover writes again where the page's field changes
 * (`writeFieldParameters`).
 */
function fieldGraph(material: Material) {
  const g = new MaterialGraph('surface')
  const c = material.color,
    e = material.emissive
  let base = g.channel(g.vectorParameter(FIELD_PARAMETERS.color, [c.r, c.g, c.b, 1]), 'rgb')
  const map = material.map as Texture | null | undefined
  if (map) {
    const sample = g.textureSample(map, { constCoordinate: map.channel })
    base = g.multiply(base, g.channel(sample, 'rgb'))
  }
  g.output('baseColor', base)
  g.output('roughness', g.scalarParameter(FIELD_PARAMETERS.roughness, material.roughness))
  g.output('metallic', g.scalarParameter(FIELD_PARAMETERS.metalness, material.metalness))
  const glow = g.scalarParameter(FIELD_PARAMETERS.emissiveIntensity, material.emissiveIntensity)
  const emissive = g.vectorParameter(FIELD_PARAMETERS.emissive, [e.r, e.g, e.b, 1])
  g.output('emissive', g.multiply(g.channel(emissive, 'rgb'), glow))
  return g
}

/** `material`'s fields written to the parameters of the graph made of them (`fieldGraph`) where
 *  they changed. */
function writeFieldParameters(graph: MaterialGraph, material: Material) {
  const { color: c, emissive: e } = material
  const colour = (name: string, v: { r: number; g: number; b: number }) => {
    const held = graph.values.get(name) as number[] | undefined
    if (!held || held[0] !== v.r || held[1] !== v.g || held[2] !== v.b)
      graph.set(name, [v.r, v.g, v.b, 1])
  }
  const number = (name: string, v: number) => {
    if (graph.values.get(name) !== v) graph.set(name, v)
  }
  colour(FIELD_PARAMETERS.color, c)
  colour(FIELD_PARAMETERS.emissive, e)
  number(FIELD_PARAMETERS.roughness, material.roughness)
  number(FIELD_PARAMETERS.metalness, material.metalness)
  number(FIELD_PARAMETERS.emissiveIntensity, material.emissiveIntensity)
}

/** Whether the colour or vector `a` holds the numbers `b` holds. */
const sameNumbers = (a: Observed, b: Observed) => {
  type Numbers = Partial<Record<'r' | 'g' | 'b' | 'x' | 'y' | 'z' | 'w', number>>
  const x = a as Numbers,
    y = b as Numbers
  return (
    x.r === y.r &&
    x.g === y.g &&
    x.b === y.b &&
    x.x === y.x &&
    x.y === y.y &&
    x.z === y.z &&
    x.w === y.w
  )
}

/** What a slot last wrote: the variety it was written from and the world's density then. */
type Written = { variety: CheckedBlades | null; scale: number }

/** The page's `fields` written to the copy `worn` as they are: a number, a flag or a name
 *  written, a colour or a vector copied into the copy's own. False where one holds another object
 *  (a texture, a graph), or one taken away (`map = null`): the copy and its listens are made
 *  again. */
function copyFields(fields: readonly string[], page: Material, worn: Material) {
  for (let k = 0; k < fields.length; k++) {
    const key = fields[k]!,
      value = page[key],
      mine = worn[key]
    if (value instanceof Observed && mine instanceof Observed) {
      if (!sameNumbers(mine, value)) (mine as unknown as { copy(v: unknown): void }).copy(value)
    } else if (
      (value !== null && typeof value === 'object') ||
      (mine !== null && typeof mine === 'object')
    ) {
      if (mine !== value) return false
    } else if (mine !== value) worn[key] = value
  }
  return true
}

/**
 * THE GROUND COVER OF ONE TERRAIN (`TerrainState.cover`): the varieties of blades growing on it
 * (`entries`), the copy of the page's material it dresses its components in (`wear`), its graph
 * covered for them (`coverGraph`) and its parameters written from the varieties as they are now
 * (`setVariety`) and the world's density, where either changed. It hears the page's material while
 * it holds a variety, whether its graph covers or not: values written to the page's graph are
 * written to the copy's in place (`writeGraphValues`); a number, a flag, a colour of the page
 * written to the copy's own (`follow`); a texture it shares told by the texture itself; and only a
 * graph of another program or a field that holds another object makes the copy again, at the
 * terrain's next frame (`TerrainState.coverMoved`), the world drawn again.
 */
class GroundCover implements TerrainCover {
  readonly entries: GrassBladesEntry[] = []
  /** The entries the worn copy's graph holds a slot for, in their order. */
  private slots: GrassBladesEntry[] = []
  private written: Written[] = []
  /** The height layer of each slot's variety the copy's graph reads (`coverGraph`): another one
   *  written to a variety makes the copy again. */
  private heights: (number | null)[] = []
  private worn: Material | null = null
  private page: Material | null = null
  /** The page's graph and its program the copy was made from. */
  private graph: MaterialGraph | null = null
  /** Whether the copy's graph is made of the page's plain fields (`fieldGraph`). */
  private fielded = false
  /** Whether the page named its shading model when the copy was made (`namesShadingModel`): its canopy
   *  laid only where it names none, another word makes the copy again. */
  private named = false
  /** The coordinate set the graph of the page's fields reads its map at: its map's `channel` then,
   *  which a plain surface reads again at each build. */
  private mapChannel = 0
  private signature = ''
  /** The page's fields but its graph, by name, read when it tells a change (`follow`). */
  private fields: string[] = []
  /** The textures the page holds — its fields', its graph's —, shared with the copy, which they
   *  tell themselves: a tell of theirs is no change to follow. Each heard by its own hook, which
   *  counts it while the page still holds it: a field's while the field holds it, a graph's until
   *  a value of the graph is written (`stale`), the list then made again. */
  private textures: { texture: Texture; hook: () => void }[] = []
  /** The page's version at the last image, and the changes of it since that are explained: a value
   *  of its graph written in place, a shared texture told. Counted again at each image. */
  private seen = 0
  private explained = 0
  /** Whether the textures the page's graph holds among its values are others than those heard:
   *  the list is made again at the next image. */
  private stale = false
  /** The page's graph's values that were textures when the list was made, and those found since
   *  (`texturesMoved`). */
  private valueTextures: unknown[] = []
  private found = 0
  private missing = false
  /** One value of the page's graph read (`texturesMoved`): a texture counted, and whether it is
   *  one heard. */
  private readonly checkValue = (value: unknown) => {
    if (!(value as Texture | null)?.isTexture) return
    this.found++
    if (!this.valueTextures.includes(value)) this.missing = true
  }
  /** Whether the page told a change that is not of its graph's values. */
  private moved = false
  private readonly stop: () => void
  /** Whether it ended: a variety held again makes a new one. */
  stopped = false
  private readonly scratch = createCoverValues()
  private readonly state: TerrainState
  private readonly settings: Settings | undefined
  private readonly world: World

  constructor(state: TerrainState, settings: Settings | undefined, world: World) {
    this.state = state
    this.settings = settings
    this.world = world
    this.stop = world.beforeFrame(() => this.frame())
  }

  private readonly heard = (values?: boolean) => {
    if (values) {
      this.explained++
      if (this.worn && this.page) writeGraphValues(this.worn, this.page)
      // A number or a colour written changes none of the textures heard: only another texture
      // among its values makes the list again.
      if (this.graph && this.texturesMoved(this.graph)) this.stale = true
      return
    }
    this.moved = true
    this.world.invalidate()
  }

  wear(material: Material) {
    if (!this.entries.length) {
      // The last variety let go: the terrain wears the page's material again, and nothing of the
      // cover is left.
      this.end()
      if (this.state.cover === this) this.state.cover = null
      return material
    }
    this.dropCopy()
    this.hear(material)
    const page = material.graph instanceof MaterialGraph ? material.graph : null
    const layers = this.entries.map((entry) => entry.layer),
      heights = this.entries.map((entry) => entry.variety.blades.heightLayer)
    // A plain material is covered as the graph of its fields, where one reads it as it is.
    this.fielded = !page && fieldsCovered(material)
    this.mapChannel = (material.map as Texture | null | undefined)?.channel ?? 0
    const named = (this.named = namesShadingModel(material.shadingModel))
    const graph = page
      ? coverGraph(page, layers, false, heights, named)
      : this.fielded
        ? coverGraph(fieldGraph(material), layers, true, heights, named)
        : undefined
    this.graph = page
    this.signature = page?.signature() ?? ''
    this.fields = []
    for (const [key] of materialParameters(material)) if (key !== 'graph') this.fields.push(key)
    this.listen(material)
    for (const entry of this.entries) entry.covered = graph !== undefined
    if (!graph) return material
    this.slots = [...this.entries]
    this.heights = heights
    this.written = this.slots.map(() => ({ variety: null, scale: NaN }))
    // The page's graph swapped for its cover; a plain page's fields copied as they are, never its
    // cover, which is held as the copy's graph just below (`HOLD`).
    this.worn = copyMaterial(material, (value) => (page && value === page ? graph : ownCopy(value)))
    if (this.fielded) this.worn[HOLD]('graph', graph, false)
    this.write()
    return this.worn
  }

  /** Hears `material` — the page's —, and no other. */
  private hear(material: Material | null) {
    if (this.page === material) return
    this.page?._listeners.unsubscribe(this.heard)
    this.page = material
    material?._listeners.subscribe(this.heard)
  }

  /** The textures `page` holds now heard, the counts started again from its version. */
  private listen(page: Material) {
    this.unlisten()
    const hook = (texture: Texture, key: string | null) => () => {
      if (key !== null && this.page?.[key] !== texture) return
      // The map of a page read as its fields' graph, now read at another coordinate set: the copy
      // made again, which reads it there.
      if (this.fielded && key === 'map' && texture.channel !== this.mapChannel) return this.remake()
      this.explained++
    }
    const graph = page.graph instanceof MaterialGraph ? page.graph : null
    for (const texture of graph?.readTextures() ?? [])
      this.textures.push({ texture, hook: hook(texture, null) })
    this.valueTextures = []
    for (const value of graph?.values.values() ?? [])
      if ((value as Texture | null)?.isTexture) this.valueTextures.push(value)
    for (const key of this.fields) {
      const value = page[key] as Texture | null
      if (value?.isTexture) this.textures.push({ texture: value, hook: hook(value, key) })
    }
    for (const { texture, hook: told } of this.textures) texture._listeners?.subscribe(told)
    this.seen = page.version
    this.explained = 0
    this.stale = false
  }

  /** Whether the textures among `graph`'s values are others than those heard: one not heard, or
   *  as many no more. Reads its values in place, making nothing. */
  private texturesMoved(graph: MaterialGraph) {
    this.found = 0
    this.missing = false
    graph.values.forEach(this.checkValue)
    return this.missing || this.found !== this.valueTextures.length
  }

  /** Stops hearing the page's textures. */
  private unlisten() {
    for (const { texture, hook } of this.textures) texture._listeners?.unsubscribe(hook)
    this.textures = []
  }

  /** Lets go of the copy: its graph's listens on the page's textures, its fields' on theirs. */
  private dropCopy() {
    this.unlisten()
    this.worn?.graph?.dispose()
    this.worn?.[FORGET_FIELDS]()
    this.worn?.dispose()
    this.worn = null
    for (const entry of this.slots) entry.covered = false
    this.slots = []
    this.written = []
    this.heights = []
  }

  private frame() {
    const page = this.page
    if (page && this.stale) {
      // A value of its graph written: the textures it reads heard again, the page followed once.
      this.moved = false
      this.listen(page)
      this.follow()
    } else if (page) {
      // A change that only a shared texture or a value of its graph told is none to follow.
      const unexplained = page.version - this.seen - this.explained,
        moved = this.moved
      this.moved = false
      this.seen = page.version
      this.explained = 0
      if (moved && unexplained > 0) this.follow()
    }
    this.write()
  }

  /**
   * The page's change that is not of its graph's values followed: a graph of another program, or
   * one now worn where none covered, makes the copy again at the terrain's next frame; so does a
   * field that holds another object (a texture, a graph); a number, a flag or a name is written to
   * the copy's field, a colour or a vector copied into the copy's own; a texture they share told
   * at each image — a video, a canvas — costs a walk of its fields and makes nothing. The values of
   * its graph come by their own tellings (`heard`).
   */
  private follow() {
    const page = this.page,
      worn = this.worn
    if (!page) return
    const graph = page.graph instanceof MaterialGraph ? page.graph : null
    if (graph !== this.graph || (graph?.signature() ?? '') !== this.signature) return this.remake()
    // A plain page that comes to read as its fields' graph, or no longer does: made again.
    if (!graph && fieldsCovered(page) !== this.fielded) return this.remake()
    // A page that names its model, or no longer does: its canopy laid or taken away.
    if (namesShadingModel(page.shadingModel) !== this.named) return this.remake()
    if (!worn) return
    if (!copyFields(this.fields, page, worn)) return this.remake()
    if (this.fielded && worn.graph) writeFieldParameters(worn.graph, page)
  }

  /** The copy made again at the terrain's next frame, the world drawn again. */
  private remake() {
    this.state.coverMoved = true
    this.world.invalidate()
  }

  /** Each slot's values written to the copy's graph where its variety or the world's density
   *  changed since it was last written; the copy made again where a variety's height layer
   *  changed. */
  private write() {
    const graph = this.worn?.graph
    if (!graph) return
    const scale = this.settings?.get('grassDensityScale') ?? 1
    for (let slot = 0; slot < this.slots.length; slot++) {
      const variety = this.slots[slot]!.variety,
        was = this.written[slot]!
      if (was.variety === variety && was.scale === scale) continue
      // Another height layer is another read of the weights: the graph made again.
      if (variety.blades.heightLayer !== this.heights[slot]) return this.remake()
      was.variety = variety
      was.scale = scale
      const now = coverValues(variety, scale, this.scratch)
      for (const part of PARTS) graph.set(coverParameter(slot, part), [...now[part]])
    }
  }

  /** Stops following the images, lets go of the copy and of the page's material. */
  end() {
    this.stopped = true
    this.stop()
    this.dropCopy()
    this.hear(null)
    this.graph = null
  }
}

/** The varieties of blades `entries` laying their ground cover on the terrain `state` holds while
 *  they grow (`GroundCover`), its components dressed again at its next frame
 *  (`TerrainState.coverMoved`); returns what lets them go, once — the last gone, the terrain
 *  wears the page's material again. */
export function holdGroundCover(
  world: World,
  state: TerrainState,
  settings: Settings | undefined,
  entries: readonly GrassBladesEntry[],
) {
  if (!entries.length) return () => {}
  const cover =
    state.cover instanceof GroundCover && !state.cover.stopped
      ? state.cover
      : (state.cover = new GroundCover(state, settings, world))
  // Dressed again at the terrain's next frame, held or let go: none, where it leaves its world
  // (`releaseTerrain` ends the cover).
  return holdEntries(cover.entries, entries, () => {
    state.coverMoved = true
    world.invalidate()
  })
}
