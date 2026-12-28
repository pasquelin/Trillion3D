import {
  MODEL_FLAG,
  SURFACE_MODEL,
  SURFACE_MODEL_MASK,
  modelFlag,
} from '../materials/surface/surfaceModelWord.ts'
import { lightsAsMedium } from '../materials/surface/litFrom.ts'
import { translucencyMedium } from '../lighting/translucency/modeWgsl.ts'
import { surfaceReflects } from '../materials/surface/surfaceModel.ts'
import { pixelModelFlag, pixelModelOf, shadingReflects } from '../materials/surface/pixelModel.ts'
import { PHYSICAL_SURFACE_FLAG } from '../materials/surface/physicalLobes.ts'
import { LINE_DASH_WGSL } from '../visibility/shader/lineWgsl.ts'
import { wgslBlock } from '../../../math/src/wgsl/decl.ts'
import { wgslModule } from '../../../math/src/wgsl/assemble.ts'
import { wgslF32 } from '../../../math/src/wgsl/number.ts'
import { REFLECTION_CONSTANTS_WGSL } from '../lighting/reflections/constantsWgsl.ts'
import {
  FRONT_OUTPUTS,
  FRONT_SPLIT_OUTPUTS,
  FRONT_THIN_FLAG,
  type FrontOutputs,
} from '../lighting/reflections/frontLayer.ts'
import {
  FRONT_TILE_BINDING,
  FRONT_TILE_FORMAT,
  FRONT_TILE_GROUP,
  FRONT_TILE_SIZE,
} from '../lighting/reflections/frontTiles.ts'
import { fragmentMembers, fragmentZeros, type FragmentField } from '../gpu/core/fragmentOutputs.ts'
import type { VisMaterial } from '../visibility/materialType.ts'
import { NO_VERTEX_WORDS, type CloudVertexText } from './cloudVertexText.ts'
import { RIPPLE_FRONT_WGSL, WATER_EXCLUSION_WGSL, withWaterBody } from '../modules/water/engine.ts'
import { blendVertexWgsl, cutBlendByPixel } from './vertexWgsl.ts'
import { withCopies } from './copyLane.ts'
import { clipDirective, type Clipping } from '../gpu/core/clipDistances.ts'
import { BLEND_MAPS_WGSL } from './mapsWgsl.ts'
import { blendLit } from './shaderSurface.ts'
import { GRAPH_FLAG, waterOf } from './graphWgsl.ts'
import { stageSurface } from './stageOptions.ts'
import { NO_WPO, type WpoSet } from '../materials/graph/wpoProgram.ts'
import type { SurfaceProgram } from '../materials/graph/surfaceProgram.ts'
import { materialTableWgsl } from '../materials/table/materialWgsl.ts'
import { BLEND_BINDINGS } from '../gpu/bind/bindLayout.ts'
import { FACING_MATERIAL_MASK } from './facing.ts'
import { WORDS } from './vertexReadsWgsl.ts'
import { BLEND_LOBELESS_WGSL, BLEND_PHYSICAL_RECORD_WGSL } from './physicalWgsl.ts'

/** Whether a blend fragment is kept, shared by the front stage and the radiance mark stage: the line's dash, and a thin layer always,
 *  else the blend's own test (`blendKeeps`: its alpha past the cutout, not a facing discarded). `base` is the base map's sample.
 *  `blendKeeps` is a function of the surface text the stage holds (`stageSurface`), not a declaration of its own, so it is not a dependency
 *  here: every module that holds this block holds that text. */
export const BLEND_FRAGMENT_KEPT_WGSL = wgslBlock(
  'BLEND_FRAGMENT_KEPT_WGSL',
  [LINE_DASH_WGSL],
  `fn blendFragmentKept(in:VSOut,base:vec4f,thin:bool,front:bool)->bool{
 return (thin||blendKeeps(in,base,front))&&lineDash(in.uv.x,in.alphaAo.zw);
}`,
)

/** How far behind its surface a covering fragment writes its depth into the Hi-Z front layer: a ray leaving
 *  the surface never meets its own pixel's depth. */
const FRONT_BEHIND = 1 - 1 / 1024

/** What tells a layer lit as a medium (`litAsMedium`): its lighting mode, and whether its own stage lights it. */
type MediumFacts = Pick<VisMaterial, 'litFrom'> &
  Partial<Pick<VisMaterial, 'transmission' | 'water'>>

/** Whether a blend of material `mat` is lit as a medium, which reflects nothing (`lightsAsMedium`), the CPU's twin of the
 *  stages' `!own&&translucencyMedium(flags)` (`ownLayerText`): never a layer its own stage lights — a transmissive one, the
 *  thin water (`blendLightSource`'s `own`) —, which reads no lighting mode and reflects as a surface does. */
const litAsMedium = (mat: MediumFacts) =>
  !((mat.transmission ?? 0) > 0 || mat.water === true) && lightsAsMedium(mat.litFrom)

/** Whether a blend of material `mat` reflects, the CPU's twin of `frontReflects`: lit, of the physical
 *  model (`modelFlag`), not a hair nor the unlit shading model, and
 *  not lit as a medium (`litAsMedium`: the blend fragment's `blendMedium`) — what makes a front pass write the reflecting surface. */
export const blendReflects = (
  mat: Pick<VisMaterial, 'lit' | 'model' | 'shadingModel'> & MediumFacts,
) => {
  const model = (mat.model ?? 0) & SURFACE_MODEL_MASK
  return (
    mat.lit &&
    model === SURFACE_MODEL.standard &&
    shadingReflects(mat.shadingModel) &&
    !litAsMedium(mat)
  )
}

/** Whether a blend of material `mat` is lit by the sampled lighting of the nearest translucent layer, the CPU's twin of `frontLit`: lit, and not lit as a medium
 *  (`litAsMedium`): any shading model, not the reflecting ones alone (what makes a front pass of `outputs` 3 write the surface). */
export const blendFrontLit = (mat: Pick<VisMaterial, 'lit'> & MediumFacts) =>
  mat.lit && !litAsMedium(mat)

/** The WGSL test of a fragment whose layer its own stage lights, after the stage's `thin` (a transmissive record) and `g`: a thin
 *  layer, and the thin water where a program of the module wears it (`graphs`). That stage reads no lighting mode
 *  (`blendLightSource`: `own`), so the layer is never a medium: the front stage writes it reflecting and the radiance mark
 *  stage marks the cache it reads (`surfaceReflection`), whatever mode its material names. */
export const ownLayerText = (graphs: readonly SurfaceProgram[]) =>
  `thin${waterOf(graphs) ? `||(g.graph.flags&${GRAPH_FLAG.water}u)!=0u` : ''}`

/** The item flags the stages that light nothing read: those a graph's per-pixel shading model makes where the module's items wear graphs. */
export const itemFlagsText = (graphs: readonly SurfaceProgram[]) =>
  graphs.length ? 'blendGraphFlags(in.ids.y,g.graph)' : 'in.ids.y'

/** The front stage's outputs (`written`) and tests, before its fragment: whether a fragment reflects (`frontReflects`) and, with
 *  `lights`, whether the sampled lighting lights it (`frontLit`), beside the tile mask that lighting lists the layer's tiles from. */
const frontTestsText = (
  written: (typeof FRONT_OUTPUTS)[number],
  lights: boolean,
) => `struct FrontOut{${fragmentMembers(written)}}
const FRONT_BEHIND:f32=${wgslF32(FRONT_BEHIND)};
/** Whether a blend of item flags \`flags\` is lit by a lit view, of a model that reflects, and not lit as a medium unless its own stage lights it (\`own\`). */
fn frontReflects(flags:u32,own:bool)->bool{return blendLit(flags)&&surfaceReflects(modelFlag(flags)|pixelModelFlag(pixelModelOf(flags)))&&(own||!translucencyMedium(flags));}${
  lights
    ? `
/** Whether a blend of item flags \`flags\` is lit by the sampled lighting of the layer: lit by a lit view and not lit as a medium unless its own stage lights it (\`own\`), of any model. */
fn frontLit(flags:u32,own:bool)->bool{return blendLit(flags)&&(own||!translucencyMedium(flags));}
/** The tile mask the sampled lighting lists the layer's tiles from: a texel a tile of the view, marked where a fragment of the layer is written. */
@group(${FRONT_TILE_GROUP}) @binding(${FRONT_TILE_BINDING}) var frontTileMask:texture_storage_2d<${FRONT_TILE_FORMAT},write>;`
    : ''
}`

/** The base colour and metalness of a fragment the sampled lighting lights, of its surface `s` (`blendSurface`): what the lit layer's
 *  base target holds, in one pass or in the second of two (`frontBaseText`). */
const FRONT_BASE = 'vec4f(s.rgb,s.metal)'

/** The water's normal as its fine ripples turn it (`rippledSurface`), the one its own stage shows: what the reflection is traced from. */
const FRONT_RIPPLED = `\n if((g.graph.flags&${GRAPH_FLAG.water}u)!=0u){s.N=rippledSurface(frontRipples,s.N,s.rough,in.view,g.q0,g.q1).xyz;}`

/** The end of the front stage's fragment, after its depth: with `outputs` zero the depth alone; past it, a fragment that does not
 *  reflect its depth and zeros, one that reflects the surface its lighting would reflect from — the physical model's flag, its normal
 *  and roughness (a water's none), with `outputs` two its lobes texel, with three its own model's flag, its base colour where its
 *  targets `written` hold it (not in the first of the two passes a split layer is drawn in, `FRONT_SPLIT_OUTPUTS`) and the tile it
 *  marks for the sampled lighting. With `shaded` (where the suns' shadow is projected onto the layer), every fragment written carries
 *  the front layer's thin mark where it is thin (`FRONT_THIN_FLAG`), and, past the lit layer, a lit fragment that does not reflect
 *  writes its normal and roughness under the diffuse model's flag, its lobes zero. */
const frontWritesText = (
  outputs: FrontOutputs,
  graphs: readonly SurfaceProgram[],
  written: (typeof FRONT_OUTPUTS)[number],
  shaded = false,
  ripples = false,
) => {
  if (outputs === 0) return ' return FrontOut(depth,0u);'
  const lobes = outputs >= 2,
    lights = outputs === 3,
    based = written.some(({ name }) => name === 'base'),
    flags = itemFlagsText(graphs),
    rough = waterOf(graphs)
      ? `select(s.rough,0.0,(g.graph.flags&${GRAPH_FLAG.water}u)!=0u)`
      : 's.rough'
  // The shaded variant: every fragment it writes carries the front layer's thin mark where it is thin (its subsurface colour, the
  // fragment's \`thinSurface\`: \`FRONT_THIN_FLAG\`, a bit the suns' projection onto the layer alone reads, never a reflection), and,
  // past the lit layer, a lit fragment that does not reflect writes its normal under the diffuse model's flag, which no reflection
  // reads (\`surfaceReflects\`) and that projection shades (\`modules/shadows/pagedShadow/projection/frontSunProjection.ts\`).
  const thin = shaded ? '|thinMark' : '',
    widened = shaded && !lights
  const marked = shaded
    ? `\n let thinMark=select(0u,${FRONT_THIN_FLAG}u,any(s.subsurface!=vec3f(0.0)));`
    : ''
  const unreflecting = widened
    ? `\n if(!reflects){return FrontOut(depth,${MODEL_FLAG.diffuse}u${thin},vec4f(s.N,${rough})${lobes ? `,${fragmentZeros(written.slice(3))}` : ''});}`
    : ''
  return ` if(!${widened ? `(reflects||blendLit(${flags}))` : 'reflects'}){return FrontOut(depth,${fragmentZeros(written.slice(1))});}
 blendPhysicalBegin(in,g);
${lobes && graphs.length ? ' blendGraphLobes(g.graph);\n' : ''} ${ripples ? 'var' : 'let'} s=blendSurface(in,front,g,base);${ripples ? FRONT_RIPPLED : ''}${marked}${unreflecting}${
    lights
      ? `\n textureStore(frontTileMask,vec2u(in.position.xy)/${FRONT_TILE_SIZE}u,vec4u(1u,0u,0u,0u));\n let model=modelFlag(${flags})|pixelModelFlag(pixelModelOf(${flags}));`
      : ''
  }
${
  lobes
    ? ` let lobed=blendLobedTexel(s);
 return FrontOut(depth,${
   lights
     ? `select(model,model|${PHYSICAL_SURFACE_FLAG}u,lobed.on&&surfaceReflects(model))${thin}`
     : `select(${MODEL_FLAG.physical}u,${MODEL_FLAG.physical | PHYSICAL_SURFACE_FLAG}u,lobed.on)${thin}`
 },vec4f(s.N,${rough}),lobed.texel${based ? `,${FRONT_BASE}` : ''});`
    : ` return FrontOut(depth,${MODEL_FLAG.physical}u${thin},vec4f(s.N,${rough}));`
}`
}

/** The head of a front stage's fragment entry `entry`, of output struct `out` whose members are `written`, up to the fragment it
 *  keeps: its maps read, whether it covers its pixel and whether it reflects — with `outputs` three, whether the sampled lighting
 *  lights it —, and the discard of a fragment the blend would not keep, that does neither or (`cut`) that the water's cut leaves. The
 *  one text heads both entries of a split layer (`frontBaseText`): the two passes keep the same fragments. */
const frontKeptText = (
  entry: string,
  out: string,
  written: readonly FragmentField[],
  outputs: FrontOutputs,
  graphs: readonly SurfaceProgram[],
  cut: boolean,
) => `@fragment fn ${entry}(in:VSOut,@builtin(front_facing) front:bool)->${out}{
 let g=blendGrads(in);
 let base=blendBase(in,g);
 // A thin translucent layer (a transmissive record) covers its pixel whole, whatever its opacity, and is cut by none; a layer its
 // own stage lights (\`own\`: it, the thin water) covers its pixel whole and is never a medium.
 let thin=materialAt(in.${WORDS.material}&${FACING_MATERIAL_MASK}u).transmission>0.0;
 let own=${ownLayerText(graphs)};
 let covers=own||blendAlpha(in,base)>=REFLECTION_FRONT_COVERAGE;
 let reflects=${outputs > 0 ? `${outputs === 3 ? 'frontLit' : 'frontReflects'}(${itemFlagsText(graphs)},own)` : 'false'};
 if(!blendFragmentKept(in,base,thin,front)||!(covers||reflects)${cut ? '||waterCut(in)' : ''}){discard;return ${out}(${fragmentZeros(written)});}`

/**
 * THE BASE COLOUR'S PASS of a lit layer a device draws in two (`fsFrontBase`, `FRONT_SPLIT_OUTPUTS`), after the first (`fsFront`
 * without the base): the same head (`frontKeptText`), so the same fragments kept, drawn over the depth the first wrote, tested
 * equal and not written — at each pixel the fragment the first pass kept, the last of the nearest in the runs' order, as the one
 * pass keeps it —, and writing what the one pass writes into the base target: zero for a fragment the sampled lighting does not
 * light, else the base colour and metalness of the same surface (`blendSurface`). No tile marked, no lobe written.
 */
const frontBaseText = (graphs: readonly SurfaceProgram[], cut: boolean) => {
  const [, written] = FRONT_SPLIT_OUTPUTS
  return `
struct FrontBaseOut{${fragmentMembers(written)}}
${frontKeptText('fsFrontBase', 'FrontBaseOut', written, 3, graphs, cut)}
 if(!reflects){return FrontBaseOut(${fragmentZeros(written)});}
 blendPhysicalBegin(in,g);
${graphs.length ? ' blendGraphLobes(g.graph);\n' : ''} let s=blendSurface(in,front,g,base);
 return FrontBaseOut(${FRONT_BASE});
}`
}

/**
 * THE FRONT STAGE (`fsFront`), the front pass's fragment (`../lighting/reflections/frontLayer.ts`), in a module
 * of its own (`blendFrontShader`): the blend's vertex stage and material reads, no light. A fragment the
 * blend would keep writes, where it covers its pixel (`REFLECTION_FRONT_COVERAGE`), its depth a step
 * behind into the Hi-Z front layer; with `outputs` past zero, where it reflects — lit, of the physical
 * model, not a medium unless its own stage lights it (`ownLayerText`) —, the surface its lighting would
 * reflect from: the physical model's flag, its normal and
 * roughness as the blend's (`blendSurface`), and, with `outputs` two, the lobes texel of its anisotropic
 * and clear-coat lobes under `PHYSICAL_SURFACE_FLAG` (`blendLobedTexel`). A fragment that does neither discards; of the others, the pass's depth
 * test keeps the nearest. No colour, no feedback. With `split`, the lit layer (`outputs` three) drawn in two passes: this stage writes
 * the first's targets (`FRONT_SPLIT_OUTPUTS`), the base colour's stage beside it (`frontBaseText`).
 */
const frontStageWgsl = (
  outputs: FrontOutputs,
  graphs: readonly SurfaceProgram[],
  cut: CloudVertexText | undefined,
  split: boolean,
  shaded: boolean,
  rippled: boolean,
) => {
  // The depth alone turns no normal, and only a water's is turned.
  const ripples = rippled && outputs > 0 && waterOf(graphs)
  const lobes = outputs >= 2,
    // With the base colour (outputs 3) the surface is written wherever the sampled lighting lights the layer, whatever the model.
    lights = outputs === 3,
    written = split ? FRONT_SPLIT_OUTPUTS[0] : FRONT_OUTPUTS[outputs]
  return wgslBlock(
    `frontStageWgsl(${outputs}${graphs.length ? ', graphs' : ''}${cut ? ', exclusion volumes' : ''}${split ? ', split' : ''}${shaded ? ', shaded' : ''}${ripples ? ', ripples' : ''})`,
    [
      stageSurface(lobes, graphs),
      materialTableWgsl(BLEND_BINDINGS.material),
      blendLit,
      modelFlag,
      surfaceReflects,
      pixelModelFlag,
      pixelModelOf,
      translucencyMedium,
      BLEND_FRAGMENT_KEPT_WGSL,
      REFLECTION_CONSTANTS_WGSL,
      ...(lobes ? [BLEND_PHYSICAL_RECORD_WGSL] : [BLEND_LOBELESS_WGSL]),
      ...(cut ? [WATER_EXCLUSION_WGSL, ...cut.declared] : []),
      ...(ripples ? [RIPPLE_FRONT_WGSL] : []),
    ],
    `${cut ? WATER_CUT_TEXT : ''}${frontTestsText(written, lights)}
${frontKeptText('fsFront', 'FrontOut', written, outputs, graphs, !!cut)}
 let depth=vec4f(select(0.0,in.position.z*FRONT_BEHIND,covers),0.0,0.0,0.0);
${frontWritesText(outputs, graphs, written, shaded, ripples)}
}${split ? frontBaseText(graphs, !!cut) : ''}`,
  )
}

/** The cut of the water's surface inside an exclusion volume that excludes its body (`waterStageWgsl.ts`, the same test): the module of the
 *  variant draws only the water's items. */
const WATER_CUT_TEXT = `fn waterCut(in:VSOut)->bool{return waterExcluded(in.view,waterBodyRank(in));}
`

/** The clip position as every struct of the vertex stage's output declares it (`vsOutWgsl`), and as `invariantPosition` marks it. */
const POSITION = '@builtin(position) position:vec4f'
const INVARIANT_POSITION = '@builtin(position) @invariant position:vec4f'

/** `code` with the clip position its vertex stage writes marked `@invariant`, in each struct that carries it — the output and, cut at
 *  a view's plane by distance, its clipped twin: the two passes of a split layer meet at depth equal, which holds only where both
 *  pipelines compute the position alike, which WGSL guarantees of an invariant position alone. */
function invariantPosition(code: string) {
  const marked = code.replaceAll(POSITION, INVARIANT_POSITION)
  if (marked === code)
    throw new Error('the front stage declares no clip position to mark invariant')
  return marked
}

/** The module of a front stage: the blend's vertex stage, its maps and the stage of `outputs` (`frontStageWgsl`, `split` as it
 *  says, its clip position then invariant); the rest as `blendFrontShader`. */
function frontShader(
  outputs: FrontOutputs,
  clipping: Clipping | undefined,
  graphs: readonly SurfaceProgram[],
  offsets: WpoSet,
  cut: boolean,
  split: boolean,
  shaded = false,
  ripples = false,
) {
  // The variant that cuts the water's surface takes the body's lane in its vertex stage (`withWaterBody`).
  const words = cut
    ? withWaterBody(NO_VERTEX_WORDS, { clouds: false, fog: false }, false)
    : NO_VERTEX_WORDS
  const code = wgslModule(
    blendVertexWgsl(outputs >= 2, clipping, withCopies(words, graphs), offsets, graphs.length > 0),
    BLEND_MAPS_WGSL,
    frontStageWgsl(outputs, graphs, cut ? words : undefined, split, shaded, ripples),
    ...clipDirective(clipping),
  )
  return cutBlendByPixel(split ? invariantPosition(code) : code, clipping)
}

/** The front stage's module (`fsFront`) of `outputs`: the blend's vertex stage, its maps, and the stage;
 *  with `graphs`, the programs of the graphs its items wear, `offsets` those that move their vertices; with `cut`, the variant for the water's items that
 *  cuts the surface inside a volume that excludes it; with `shaded`, the variant whose lit fragments that do not reflect write their normal too
 *  (`frontWritesText`); with `ripples`, the variant that turns the water's normal by its fine ripples. */
export const blendFrontShader = (
  outputs: FrontOutputs,
  clipping?: Clipping,
  graphs: readonly SurfaceProgram[] = [],
  offsets: WpoSet = NO_WPO,
  cut = false,
  shaded = false,
  ripples = false,
) => frontShader(outputs, clipping, graphs, offsets, cut, false, shaded, ripples)

/** The module of the lit layer (`FrontOutputs` 3) a device that holds fewer colour bytes a sample than its five targets take draws
 *  in two passes (`FRONT_SPLIT_OUTPUTS`): the first's stage (`fsFront`: the covering depth, the surface, its lobes, the lit tiles) and
 *  the base colour's (`fsFrontBase`) on one vertex stage whose clip position is invariant (`invariantPosition`); the rest as
 *  `blendFrontShader`. */
export const blendFrontSplitShader = (
  clipping?: Clipping,
  graphs: readonly SurfaceProgram[] = [],
  offsets: WpoSet = NO_WPO,
  cut = false,
  shaded = false,
  ripples = false,
) => frontShader(3, clipping, graphs, offsets, cut, true, shaded, ripples)
