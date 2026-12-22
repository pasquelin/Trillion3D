import { VIS_UNIFORM } from './uniformLayout.ts'
import { FLAG_HAS_COLOR, FLAG_HAS_MAP, FLAG_MASK, FLAG_SAMPLED } from '../types.ts'
import { PAGE_INFO, PAGE_INFO_PLAIN } from '../pageInfo.ts'
import { VIS_BINDINGS } from '../../gpu/bind/bindLayout.ts'
import { floatAtlasWgsl } from '../../gpu/core/floatAtlas.ts'
import { INSTANCE_WORD_WGSL } from '../bins/contract.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { LINE_DASH_WGSL } from './lineWgsl.ts'
import { materialTableWgsl } from '../../materials/table/materialWgsl.ts'
import { NO_MASKS, masksKey, type MaskSet } from '../../materials/graph/maskProgram.ts'
import { graphHeightWgsl } from '../tessellation/heightWgsl.ts'
import {
  NO_MASK_NOISE_WGSL,
  maskDitherWgsl,
  maskGraphWgsl,
  masksReadCopies,
  maskNoiseWgsl,
  maskReadsCopyWgsl,
} from './maskGraphWgsl.ts'
import type { MaskAlphaDecl } from '../../materials/virtual/wgsl.ts'
import { GRAPH_INSTANCE_WGSL, INSTANCE_FADE_WGSL } from '../../materials/graph/instanceWgsl.ts'
import { ARRIVAL_MARK, ARRIVAL_OPAQUE, arrivalWgsl } from '../arrival.ts'

/**
 * Geometry of a page as the GPU reads it: the description of a cluster, the uniform of its draw
 * slot, and the resolution of an indirect instance's page rank. A single declaration, shared by
 * the visibility-buffer raster and by the shadow depth passes — two copies of this structure
 * would be two chances of seeing it drift.
 */
/** The page-table row's struct, as its one layout table writes it (`../pageInfo.ts`), a copy's words
 *  left in the padding unnamed (`PAGE_INFO_PLAIN`): a default, which a program that reads them holds
 *  in its place (`PAGE_INFO_COPY_STRUCT_WGSL`), so that the text of every other program names nothing
 *  of a copy, in a session that draws copies too. */
export const PAGE_INFO_STRUCT_WGSL = wgslBlock('PAGE_INFO_STRUCT_WGSL', [], PAGE_INFO_PLAIN.wgsl, {
  weak: true,
})

/** The same struct, a copy's words named (`random`, `fade`): listed by every text that reads them. */
export const PAGE_INFO_COPY_STRUCT_WGSL = wgslBlock('PAGE_INFO_STRUCT_WGSL', [], PAGE_INFO.wgsl)

/** Uniform of a visibility-buffer image (`VIS_UNIFORM`), the same word for word for both rasters
 *  and the resolves. */
export const VIS_UNIFORMS_WGSL = wgslBlock('VIS_UNIFORMS_WGSL', [], VIS_UNIFORM.wgsl)

/** Description of a cluster, followed by the uniform of a page-geometry pass. */
export const PAGE_INFO_WGSL = wgslBlock(
  'PAGE_INFO_WGSL',
  [PAGE_INFO_STRUCT_WGSL, VIS_UNIFORMS_WGSL],
  ``,
)

/**
 * Bindings a page-geometry pass shares, one per line. They are named rather than grouped so that
 * each pass composes them in its own order: the visibility-buffer raster thus keeps, character
 * for character, the shader text it had before shadows.
 */
export const PAGE_BINDING = {
  indices: `@group(0) @binding(${VIS_BINDINGS.cache}) var<storage, read> indices:array<u32>;`,
  positions: `@group(0) @binding(${VIS_BINDINGS.position}) var<storage, read> positions:array<f32>;`,
  pages: `@group(0) @binding(${VIS_BINDINGS.pageTable}) var<storage, read> pages:array<PageInfo>;`,
  uniforms: `@group(0) @binding(${VIS_BINDINGS.uniform}) var<uniform> uni:Uniforms;`,
  instances: `@group(0) @binding(${VIS_BINDINGS.instances}) var<storage, read> instances:array<u32>;`,
  slotOffsets: `@group(0) @binding(${VIS_BINDINGS.slotOffsets}) var<storage, read> slotOffsets:array<u32>;`,
} as const

/** Page row and first corner of an instance: its instance word in indirect (\`INSTANCE_WORD_WGSL\`),
 *  its row from corner zero in an explicit draw. */
export const PAGE_LOOKUP_WGSL = wgslBlock(
  'PAGE_LOOKUP_WGSL',
  [INSTANCE_WORD_WGSL],
  `fn drawBatch(instanceIndex:u32)->vec2u{
 if(uni.indirect==0u){return vec2u(instanceIndex,0u);}
 let word=instances[slotOffsets[uni.drawSlot]+instanceIndex];
 return vec2u(instanceRow(word),instanceCorner(word));
}`,
)

/** Position of a page vertex in its local space. */
export const PAGE_VERTEX_WGSL = wgslBlock(
  'PAGE_VERTEX_WGSL',
  [],
  `fn vertPos(base:u32,idx:u32)->vec3f{let i=(base+idx)*3u;return vec3f(positions[i],positions[i+1u],positions[i+2u]);}`,
)

/** Texture coordinate of a page vertex. */
export const PAGE_UV_WGSL = wgslBlock(
  'PAGE_UV_WGSL',
  [],
  `fn vertUv(base:u32,idx:u32)->vec2f{let i=(base+idx)*2u;return vec2f(uvs[i],uvs[i+1u]);}`,
)

/** Normal and signed tangent of a vertex read as floats: seven per vertex, the normal then the
 *  tangent and its sign (`../../geometry/pages/pool/geometryPrepare.ts`), from the float pool's atlas
 *  `normals` (`../../gpu/core/floatAtlas.ts`, #1410), no storage buffer. Its second UV set, where
 *  the geometry has one: two floats a vertex counted back from the atlas's last texel
 *  (`../../geometry/pages/pool/geometryPoolLayout.ts`), so neither the normals nor a growth move it. */
const VERT_NORMAL_WGSL = wgslBlock(
  'VERT_NORMAL_WGSL',
  [floatAtlasWgsl('normals', 'normalAt')],
  `fn vertN(base:u32,idx:u32)->vec3f{let i=(base+idx)*7u;return vec3f(normalAt(i),normalAt(i+1u),normalAt(i+2u));}
fn vertT(base:u32,idx:u32)->vec4f{let i=(base+idx)*7u+3u;return vec4f(normalAt(i),normalAt(i+1u),normalAt(i+2u),normalAt(i+3u));}
/** The atlas's texels, where a second UV set's tail ends: read once by a caller of \`vertUv1\`. */
fn normalTexels()->u32{let d=textureDimensions(normals);return d.x*d.y*textureNumLayers(normals);}
fn vertUv1(end:u32,base:u32,idx:u32)->vec2f{let i=end-2u*(base+idx)-2u;return vec2f(normalAt(i),normalAt(i+1u));}`,
)
/** The normal atlas bound at `binding`, and the reads of `VERT_NORMAL_WGSL`: what a pass lists. */
export const normalAtlasWgsl = (binding: number) =>
  wgslBlock(
    `normalAtlasWgsl(${binding})`,
    [VERT_NORMAL_WGSL],
    `@group(0) @binding(${binding}) var normals:texture_2d_array<f32>;`,
  )

/**
 * Texture coordinate of a vertex and the opacity-mask test of a cluster, as both the
 * visibility-buffer raster and the shadow depth pass apply them. A single write: a cutout that
 * was not the same on both sides would make a shadow that does not match the silhouette one
 * sees. `flags`: 4 = UVs present, 8 = base map, 128 = masked material or dashed line; the
 * threshold, the dash, the opacity and the base map's slot are its surface's record's (`materialAt`,
 * every host binding the material table at `VIS_BINDINGS.material`), and the base map's addressing
 * mode comes from the per-map word, never from the material flags.
 *
 * `ddx`, `ddy` are the per-texel derivatives of the coordinate of the pass that reads — camera
 * pixel or shadow texel —: each reads the map at the level of its footprint (`maskAlpha`,
 * `../../materials/virtual/wgsl.ts`), the camera through the colour's own read. This is the only cutout of
 * an opaque pixel: the resolve shades what the raster kept and never tests again. The compute
 * raster supplies analytical gradients of its covered sub-triangle so this same sampling path
 * chooses its footprint instead of forcing the finest level.
 *
 * The test is the hard threshold in every raster and every image, accumulating or not: under
 * temporal antialiasing the jitter already moves each pixel's sample across its footprint, so the
 * hard cut accumulates into the pixel's coverage of the alpha as read (`cutoutConverges.test.ts`).
 * The jitter moves every pixel's sample together, though: where the base map's texels are finer
 * than half the render pixel, a pattern finer than the pixels would alias into bands it shifts
 * whole, so a raster that knows the pixel reads the alpha at a point of the pixel's own, the blue
 * noise's of the image (`maskNoise`), across it (`maskAlphaWgsl`) — noise the accumulation
 * averages, the threshold still hard. A shadow texel is cut at its centre.
 *
 * `vertexAlpha` is the interpolated alpha of the vertex colours (`pageMaskAlpha`), one on a row
 * that reads none: the diffuse alpha is multiplied by it before the alpha test, and by
 * the colour factor's, the opacity, saturated (`surfaceOpacity`), as glTF 2.0 does (#748).
 * Shadows pass one: a depth pass reads no vertex colour.
 *
 * `maskAlpha` provides the base map's alpha at the pass's footprint (`maskAlphaWgsl(...)`, on the
 * pass's pool): the camera's colour read or the shadow's finest tap. The fragment is named after
 * it, so two variants never share a name. The host shader declares `uvs`, the colour pool and its
 * page table.
 *
 * A row that arrives (`../arrival.ts`) is a cutout row while its dither runs: a camera's raster
 * (`arrives`, where the module has the blue noise and the pixel) cuts it by `arrivalKept` first;
 * every pass then keeps an opaque one whole (`ARRIVAL_OPAQUE`) and cuts a cutout one by its mask.
 */
export const maskKeepWgsl = (
  maskAlpha: MaskAlphaDecl,
  masks: MaskSet = NO_MASKS,
  dices = false,
  camera = false,
) => {
  const graphs = masks.programs.length > 0,
    dither = masks.noise !== undefined,
    arrives = camera && dither
  const key = masksKey(masks)
  const name = `maskKeepWgsl(${maskAlpha.name}${key ? `, ${key}` : ''}${dices ? ', dicing' : ''}${arrives ? ', arrives' : ''})`
  const deps = [maskAlpha, LINE_DASH_WGSL, materialTableWgsl(VIS_BINDINGS.material)]
  if (arrives) deps.push(arrivalWgsl(masks))
  if (graphs) deps.push(maskGraphWgsl(masks))
  // A graph that displaces is read where the dicing reads a height (`diceHeight`): in the modules that dice (`dices`) alone, the
  // rasters that only cut by the mask holding no displacement record to read it by.
  if (dices && masks.programs.some((program) => program.displaces)) deps.push(graphHeightWgsl)
  if (dither) deps.push(maskDitherWgsl(masks))
  if (maskAlpha.readsPixel) deps.push(dither ? maskNoiseWgsl(masks) : NO_MASK_NOISE_WGSL)
  const copies = graphs && masksReadCopies(masks)
  if (copies) deps.push(INSTANCE_MASK_WGSL, maskReadsCopyWgsl(masks))
  return wgslBlock(name, deps, maskKeepText(graphs, dither, maskAlpha.readsPixel, copies, arrives))
}

/** A copy's random number and the share its fade takes away, set from the drawn cluster's record
 *  before the cutout test reads a graph's mask that reads them (`mgInstance`, `maskReadsCopy`), and
 *  before no other:
 *  the fade measured from the image's eye to the centre of the copy's bounds, as the opaque resolve
 *  measures it. */
const INSTANCE_MASK_WGSL = wgslBlock(
  'INSTANCE_MASK_WGSL',
  [PAGE_INFO_COPY_STRUCT_WGSL, INSTANCE_FADE_WGSL, GRAPH_INSTANCE_WGSL],
  `fn instanceMask(page:PageInfo){
 mgInstance=vec2f(page.random,mgInstanceFadeOut(page.fade,(page.world*vec4f(page.wpoCentre,1.0)).xyz,graphFrame.eye.xyz));
}`,
)

/** The test of `maskKeepWgsl`: a surface that wears a graph is cut by the graph's mask
 *  (`maskGraphWgsl.ts`) before the map's alpha is looked at (`graphs`); a surface that asks for a
 *  dither (`dither`) is cut at its value plus the blue noise (`maskDithered`). In a module that does
 *  either, `maskKeepAt` is the test given the pixel the dither needs (a raster that knows it) and
 *  `maskKeep` the one without. A row that arrives is cut by its dither first where the module
 *  `arrives`, then kept whole where it is opaque. */
const maskKeepText = (
  graphs: boolean,
  dither: boolean,
  readsPixel: boolean,
  copies: boolean,
  arrives: boolean,
) => {
  // The pixel the camera's read strays across, none where the raster does not know it.
  const pixel = readsPixel ? (graphs || dither ? ',pixel' : ',vec2f(-1.0)') : ''
  // The test of an alpha against the surface's threshold, and of a graph's value (its mask less the clip).
  const alphaTest = (value: string) =>
    dither ? `maskDithered(m,${value}-m.cut,pixel)>=0.0` : `${value}>=m.cut`
  const graphTest = (value: string) =>
    dither ? `maskDithered(m,${value},pixel)>=0.0` : `${value}>=0.0`
  return `fn ${
    graphs || dither
      ? 'maskKeepAt(page:PageInfo,uv:vec2f,vertexAlpha:f32,ddx:vec2f,ddy:vec2f,pixel:vec2f)'
      : 'maskKeep(page:PageInfo,uv:vec2f,vertexAlpha:f32,ddx:vec2f,ddy:vec2f)'
  }->bool{
 if((page.flags&${FLAG_MASK}u)==0u){return true;}
 if(page.marks>=${ARRIVAL_MARK}u){${arrives ? 'if(!arrivalKept(page.marks,pixel)){return false;}' : ''}if((page.marks&${ARRIVAL_OPAQUE}u)!=0u){return true;}}
 let m=materialAt(page.material);
 // A dashed line's gap (\`lineDash\`): its distance along the line rides the first coordinate.
 // Without an alpha test, its threshold is zero and the gaps are all it cuts.
 if(!lineDash(uv.x,m.dash)){return false;}
${graphs ? ` if(m.graph!=0u){${copies ? 'if(maskReadsCopy(m)){instanceMask(page);}' : ''}return ${graphTest('maskGraphValue(m,uv,ddx,ddy)')};}\n` : ''} if(m.cut<=0.0){return true;}
 let coverage=saturate(m.opacity);
 // A row that reads no colour is cut by its base map alone, never by an interpolated one, which
 // need not round back to one exactly. Without a map, its opacity still cuts it.
 let coloured=(page.flags&${FLAG_HAS_COLOR}u)!=0u;
 if((page.flags&${FLAG_HAS_MAP}u)==0u){return ${alphaTest('select(1.0,vertexAlpha,coloured)*coverage')};}
 // Levels of the chain take the MEDIAN of alpha, never its mean: a coarse texel passes the
 // threshold when half of what it covers passed it, so threshold coverage crosses the levels and
 // the cutout stays right at every level. A mean, itself, made the silhouette grow level after
 // level and made the quad opaque during loading.
 var alpha=maskAlpha(m.mapIndex,uv,ddx,ddy,(page.flags&${FLAG_SAMPLED}u)!=0u${pixel})*coverage;
 if(coloured){alpha*=vertexAlpha;}
 return ${alphaTest('alpha')};
}${
    graphs || dither
      ? `
fn maskKeep(page:PageInfo,uv:vec2f,vertexAlpha:f32,ddx:vec2f,ddy:vec2f)->bool{return maskKeepAt(page,uv,vertexAlpha,ddx,ddy,vec2f(-1.0));}`
      : ''
  }`
}
