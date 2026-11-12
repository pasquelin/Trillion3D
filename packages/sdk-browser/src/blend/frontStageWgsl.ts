import {
  MODEL_FLAG,
  SURFACE_MODEL,
  SURFACE_MODEL_MASK,
  modelFlag,
} from '../materials/surface/surfaceModelWord.ts'
import { lightsAsMedium } from '../materials/surface/translucencyLighting.ts'
import { translucencyMedium } from '../lighting/translucency/modeWgsl.ts'
import { surfaceReflects } from '../materials/surface/surfaceModel.ts'
import { pixelModelFlag, pixelModelOf, shadingReflects } from '../materials/surface/pixelModel.ts'
import { PHYSICAL_SURFACE_FLAG } from '../materials/surface/physicalLobes.ts'
import { LINE_DASH_WGSL } from '../visibility/shader/lineWgsl.ts'
import { wgslBlock } from '../../../math/src/wgsl/decl.ts'
import { wgslModule } from '../../../math/src/wgsl/assemble.ts'
import { wgslF32 } from '../../../math/src/wgsl/number.ts'
import { REFLECTION_CONSTANTS_WGSL } from '../lighting/reflections/constantsWgsl.ts'
import { FRONT_OUTPUTS, type FrontOutputs } from '../lighting/reflections/frontLayer.ts'
import {
  FRONT_TILE_BINDING,
  FRONT_TILE_FORMAT,
  FRONT_TILE_GROUP,
  FRONT_TILE_SIZE,
} from '../lighting/reflections/frontTiles.ts'
import { fragmentMembers, fragmentZeros } from '../gpu/core/fragmentOutputs.ts'
import type { VisMaterial } from '../visibility/materialType.ts'
import { NO_VERTEX_WORDS, type CloudVertexText } from './cloudVertexText.ts'
import { withWaterBody } from './water/waterBodyLane.ts'
import { WATER_EXCLUSION_WGSL } from './water/waterExclusionTable.ts'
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
type MediumFacts = Pick<VisMaterial, 'translucencyLighting'> &
  Partial<Pick<VisMaterial, 'transmission' | 'water'>>

/** Whether a blend of material `mat` is lit as a medium, which reflects nothing (`lightsAsMedium`), the CPU's twin of the
 *  stages' `!own&&translucencyMedium(flags)` (`ownLayerText`): never a layer its own stage lights — a transmissive one, the
 *  single-layer water (`blendLightSource`'s `own`) —, which reads no lighting mode and reflects as a surface does. */
const litAsMedium = (mat: MediumFacts) =>
  !((mat.transmission ?? 0) > 0 || mat.water === true) && lightsAsMedium(mat.translucencyLighting)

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
 *  layer, and the single-layer water where a program of the module wears it (`graphs`). That stage reads no lighting mode
 *  (`blendLightSource`: `own`), so the layer is never a medium: the front stage writes it reflecting and the radiance mark
 *  stage marks the cache it reads (`surfaceReflection`), whatever mode its material names. */
export const ownLayerText = (graphs: readonly SurfaceProgram[]) =>
  `thin${waterOf(graphs) ? `||(g.graph.flags&${GRAPH_FLAG.water}u)!=0u` : ''}`

/** The item flags the front stage reads: those a graph's per-pixel shading model makes where the module's items wear graphs. */
const flagsOf = (graphs: readonly SurfaceProgram[]) =>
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

/** The end of the front stage's fragment, after its depth: with `outputs` zero the depth alone; past it, a fragment that does not
 *  reflect its depth and zeros, one that reflects the surface its lighting would reflect from — the physical model's flag, its normal
 *  and roughness (a water's none), with `outputs` two its lobes texel, with three its own model's flag, its base colour and the tile
 *  it marks for the sampled lighting. */
const frontWritesText = (outputs: FrontOutputs, graphs: readonly SurfaceProgram[]) => {
  if (outputs === 0) return ' return FrontOut(depth,0u);'
  const lobes = outputs >= 2,
    lights = outputs === 3,
    flags = flagsOf(graphs),
    rough = waterOf(graphs)
      ? `select(s.rough,0.0,(g.graph.flags&${GRAPH_FLAG.water}u)!=0u)`
      : 's.rough'
  return ` if(!reflects){return FrontOut(depth,${fragmentZeros(FRONT_OUTPUTS[outputs].slice(1))});}
 blendPhysicalBegin(in,g);
${lobes && graphs.length ? ' blendGraphLobes(g.graph);\n' : ''} let s=blendSurface(in,front,g,base);${
    lights
      ? `\n textureStore(frontTileMask,vec2u(in.position.xy)/${FRONT_TILE_SIZE}u,vec4u(1u,0u,0u,0u));\n let model=modelFlag(${flags})|pixelModelFlag(pixelModelOf(${flags}));`
      : ''
  }
${
  lobes
    ? ` let lobed=blendLobedTexel(s);
 return FrontOut(depth,${
   lights
     ? `select(model,model|${PHYSICAL_SURFACE_FLAG}u,lobed.on&&surfaceReflects(model))`
     : `select(${MODEL_FLAG.physical}u,${MODEL_FLAG.physical | PHYSICAL_SURFACE_FLAG}u,lobed.on)`
 },vec4f(s.N,${rough}),lobed.texel${lights ? ',vec4f(s.rgb,s.metal)' : ''});`
    : ` return FrontOut(depth,${MODEL_FLAG.physical}u,vec4f(s.N,${rough}));`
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
 * test keeps the nearest. No colour, no feedback.
 */
const frontStageWgsl = (
  outputs: FrontOutputs,
  graphs: readonly SurfaceProgram[],
  cut: CloudVertexText | undefined,
) => {
  const lobes = outputs >= 2,
    // With the base colour (outputs 3) the surface is written wherever the sampled lighting lights the layer, whatever the model.
    lights = outputs === 3,
    written = FRONT_OUTPUTS[outputs]
  return wgslBlock(
    `frontStageWgsl(${outputs}${graphs.length ? ', graphs' : ''}${cut ? ', exclusion volumes' : ''})`,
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
    ],
    `${cut ? WATER_CUT_TEXT : ''}${frontTestsText(written, lights)}
@fragment fn fsFront(in:VSOut,@builtin(front_facing) front:bool)->FrontOut{
 let g=blendGrads(in);
 let base=blendBase(in,g);
 // A thin translucent layer (a transmissive record) covers its pixel whole, whatever its opacity, and is cut by none; a layer its
 // own stage lights (\`own\`: it, the single-layer water) covers its pixel whole and is never a medium.
 let thin=materialAt(in.${WORDS.material}&${FACING_MATERIAL_MASK}u).transmission>0.0;
 let own=${ownLayerText(graphs)};
 let covers=own||blendAlpha(in,base)>=REFLECTION_FRONT_COVERAGE;
 let reflects=${outputs > 0 ? `${lights ? 'frontLit' : 'frontReflects'}(${flagsOf(graphs)},own)` : 'false'};
 if(!blendFragmentKept(in,base,thin,front)||!(covers||reflects)${cut ? '||waterCut(in)' : ''}){discard;return FrontOut(${fragmentZeros(written)});}
 let depth=vec4f(select(0.0,in.position.z*FRONT_BEHIND,covers),0.0,0.0,0.0);
${frontWritesText(outputs, graphs)}
}`,
  )
}

/** The cut of the water's surface inside an exclusion volume that excludes its body (`waterStageWgsl.ts`, the same test): the module of the
 *  variant draws only the water's items. */
const WATER_CUT_TEXT = `fn waterCut(in:VSOut)->bool{return waterExcluded(in.view,waterBodyRank(in));}
`

/** The front stage's module (`fsFront`) of `outputs`: the blend's vertex stage, its maps, and the stage;
 *  with `graphs`, the programs of the graphs its items wear, `offsets` those that move their vertices; with `cut`, the variant for the water's items that
 *  cuts the surface inside a volume that excludes it. */
export const blendFrontShader = (
  outputs: FrontOutputs,
  clipping?: Clipping,
  graphs: readonly SurfaceProgram[] = [],
  offsets: WpoSet = NO_WPO,
  cut = false,
) => {
  // The variant that cuts the water's surface takes the body's lane in its vertex stage (`withWaterBody`).
  const words = cut
    ? withWaterBody(NO_VERTEX_WORDS, { clouds: false, fog: false }, false)
    : NO_VERTEX_WORDS
  const code = wgslModule(
    blendVertexWgsl(outputs >= 2, clipping, withCopies(words, graphs), offsets, graphs.length > 0),
    BLEND_MAPS_WGSL,
    frontStageWgsl(outputs, graphs, cut ? words : undefined),
    ...clipDirective(clipping),
  )
  return cutBlendByPixel(code, clipping)
}
