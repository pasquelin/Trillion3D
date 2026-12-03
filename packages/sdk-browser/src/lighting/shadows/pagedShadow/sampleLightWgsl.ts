/**
 * THE ONE-SAMPLE READ OF A LIGHT'S MAP, the default for translucent surfaces
 * (`shadowTranslucentQuality` 0): a single depth compare at the receiver, with no ray
 * start and no optimal bias, cheap enough for every layer of a blend. The receiver's map is the trace's own (`pagedShadowLightMapAt`: a sun's clipmap level, a spot's
 * map, a point light's cube face), one page-table read and one depth read at its texel, falling back
 * to a coarser level or mip as the trace's samples do.
 */
import { type WgslDecl, wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { perspectiveDivide } from '../../../../../math/src/wgsl/projection.ts'
import { pagedShadowTraceMapWgsl } from './trace/traceMapWgsl.ts'
import { PAGED_SHADOW_TRACE_KINDS_BOTH, pagedShadowTraceLightWgsl } from './trace/traceWgsl.ts'

/** `pagedShadowSampleLight`, sampling the pages of `pool`, for the light kinds `kinds`. The host declares
 *  the view `pagedShadowView`. */
export const pagedShadowSampleLightWgsl = (pool: WgslDecl, kinds = PAGED_SHADOW_TRACE_KINDS_BOTH) =>
  wgslBlock(
    `pagedShadowSampleLightWgsl(${kinds})`,
    [pagedShadowTraceLightWgsl(kinds), pagedShadowTraceMapWgsl(pool), perspectiveDivide],
    `
/** Light \`light\`'s share at the receiver \`shifted\` (the view's shifted frame): 0 where its map's
 *  stored depth lies nearer the light than the receiver, 1 elsewhere — where no level or mip maps
 *  it too: a page no level holds casts nothing. A sun's reads the page its map already read, at the
 *  level the receiver's distance asks (\`pagedShadowLightMapAt\`), with no depth of field bias: one page-table read a sample. */
fn pagedShadowSampleLight(light:PagedShadowProjectionLight,shifted:vec3f)->f32{
 let m=pagedShadowLightMapAt(light,shifted,-1.0);
 if(!m.valid){return 1.0;}
 let uvz=perspectiveDivide(m.mapPoint);
 if(any(uvz.xy!=saturate(uvz.xy))){return 1.0;}
 if(m.clipmap){
  let read=pagedShadowReadClipmapPage(m.level,m.page,m.levelPoint.xy);
  return select(1.0,0.0,read.valid&&read.depth>m.levelPoint.z);
 }
 let read=pagedShadowReadMap(m.handle,uvz.xy,m.mip);
 return select(1.0,0.0,read.valid&&read.depth>uvz.z);
}`,
  )
