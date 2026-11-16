/**
 * THE FILTERED READ OF A LIGHT WITH NO RAY (`VsmProjectionView.traceRays` 0, the trace's
 * `vsmTraceLight`): a soft percentage-closer filter, a deliberate departure from the reference,
 * whose light of no ray takes one unfiltered tap. The
 * 4 by 4 texels around the receiver's point in its map, weighted by a 3 by 3 box drawn bilinearly
 * ((1 − f, 1, 1, f) on each axis, f the point's place between texel centres, over 9): the share
 * moves smoothly with the point, so a map's texel steps, stretched along a grazing light, never
 * show, and nothing in it is random — the same receiver and map give the same share every image.
 *
 * The texels are read as a ray's samples are (`vsmRayTexel`): a sun's level through its coarser
 * levels, a local map at its mip through its coarser mips, the page kept from one texel to the
 * next; a texel past the map's edge reads the edge's (a cube face's seam leaks no light), and a
 * texel of no page lets the light through. Each is compared with the receiver's plane carried to
 * its centre (the plane's depth slope in the map's UV, `vsmDepthGradientUv`; a plane stays a plane
 * under an orthographic or perspective projection) and raised by half the climb of the texel read
 * — a coarser level's wider —: a flat receiver never shadows itself across the window, and an
 * occluder standing on it does. The slope is held to the steepest a sun's plane may
 * climb (`VSM_PCF_STEEPEST`, tan 87°, whatever the texel), measured where the receiver stands: a
 * sun's depth and UV a unit of distance, a local map's at the receiver's distance from its light. The occluder distance
 * is the mean of the blocked texels' depths, weighted as they are.
 *
 * THE EDGE TEST OF A SUN'S WINDOW (a host that binds the pool's edge bounds, `../edgeBoundsWgsl.ts`, and traces suns: the
 * projection's suns' passes, a blended surface's trace on a device that grants it, `../../../direct/shadowTraceWgsl.ts`).
 * Only the pixels on a shadow's edge need the filter: before any tap, the window is compared through the bounds of the 4×4
 * tiles its texels lie in (`vsmPcfEdge`). Where every texel it reads compares lit, the share is 1 without a tap; where every
 * one compares blocked, the weights are summed as the taps sum them without a read — for a receiver whose share alone is
 * read, its occluder's depth the mean of the tiles' farthest depths from the light (`vsmPcfUmbraDepth`), the occluder's side
 * nearest the receiver, which the penumbra a sun's disk spreads reads (`../../../../modules/shadows/vsm/denoise/penumbraWgsl.ts`); a subsurface receiver
 * takes the taps' own. The test is conservative: its share is the taps', to the bit, and it leaves every other window to
 * them. A local light's window is the taps' at once, whatever the host: its
 * windows, receivers near their light and often lit at a grazing angle, are seldom decided, and the test read before each
 * one's taps cost the open world's eight lamps more than it saved (`vsm.projection` on its pebble bed, 10.8 → 12.5 ms); the
 * bounds are built for a sun's pages alone (`SELECT_EDGES`, `../../../../modules/shadows/vsm/physicalPagesWgsl.ts`).
 */
import { type WgslDecl, wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { perspectiveDivide } from '../../../../../../math/src/wgsl/projection.ts'
import { NO_INDEX } from '../../../../../../math/src/wgsl/constants.ts'
import { wgslF32 } from '../../../../../../math/src/wgsl/number.ts'
import { VSM_EDGE_BOUNDS_WGSL } from '../edgeBoundsWgsl.ts'
import { VSM_TRACE_RESULT_WGSL } from './traceCommonWgsl.ts'
import { vsmLocalMipAt, vsmTraceMapWgsl } from './traceMapWgsl.ts'
import { VSM_ORTHO_OCCLUDER_WGSL, vsmTraceRayWgsl } from './traceRayWgsl.ts'
import { vsmLocalReceiverWgsl } from './traceTapWgsl.ts'

/** The rounding the plane's sum at a texel may take apart from the edge test's own at the corners of the texels' centres,
 *  a share of the size of its terms: 2⁻²⁰, sixteen roundings of 2⁻²⁴, over the five of either sum and the one of the bound
 *  itself, in whatever order and fusion a compiler takes them (`edgeRounding.test.ts` finds 2⁻²² enough, 2⁻²³ not). */
const VSM_PCF_EDGE_ROUNDING = 2 ** -20

/** The answers of the edge test of the window (`vsmPcfEdge`): the taps' own, or all lit, or all in umbra. */
const EDGE_ANSWERS_TEXT = /* wgsl */ `
const VSM_PCF_TAPS:u32=0u;
const VSM_PCF_LIT:u32=1u;
const VSM_PCF_UMBRA:u32=2u;
`

/** The edge test of the window (`vsmPcfEdge`). */
const EDGE_TEST_TEXT = /* wgsl */ `
const VSM_PCF_EDGE_ROUNDING:f32=${wgslF32(VSM_PCF_EDGE_ROUNDING)};
/** The occluder's depth of the last window the edge test answered in umbra: the mean of its tiles' farthest depths from
 *  the light, every one over the receiver's plane — the side of the occluder nearest the receiver. Its initial value is
 *  written: a private variable the shader runner reads is one with a value (\`shaderRun.fixture.ts\`). */
var<private> vsmPcfUmbraDepth:f32=0.0;
/** The edge test of the window \`vsmPcfWindow\` reads through \`ray\` on map \`h\` (its texels' place \`position\`, \`size\` texels a
 *  side, the plane's lift \`halfClimb\`), from the bounds of the 4×4 tiles its texels lie in (\`vsmEdgeWord\`): \`VSM_PCF_LIT\`
 *  where the nearest depth of each tile lies under the plane's least over the tile's texels of the window, so that every texel
 *  compares lit; \`VSM_PCF_UMBRA\` (asked by \`umbra\`) where the farthest of each lies over the plane's greatest, so that every
 *  texel compares blocked, the mean of those farthest depths kept (\`vsmPcfUmbraDepth\`); \`VSM_PCF_TAPS\` otherwise. The
 *  texels are the taps' own, held inside the map; their pages are read as the taps read them (\`vsmPageKept\`), and one not
 *  mapped at the window's level or mip — none, or a coarser one in its place, whose texels, depths and lift are others —
 *  leaves the window to the taps. A local map's window is left to them before any read: no bound of its pages is built. */
fn vsmPcfEdge(ray:ptr<function,VsmRay>,h:VsmHandle,point:vec3f,slope:vec2f,position:vec2f,size:f32,halfClimb:f32,umbra:bool)->u32{
 if(!(*ray).clipmap){return VSM_PCF_TAPS;}
 let last=vec2i(i32(size)-1);
 let first=vec2i(floor(position))-1;
 let lo=clamp(first,vec2i(0),last);
 let hi=clamp(first+3,vec2i(0),last);
 let up=slope>=vec2f(0.0);
 var lit=true;
 var shade=umbra;
 var farthest=0.0;
 var tiles=0.0;
 for(var ty=lo.y>>VSM_EDGE_TILE_SHIFT;ty<=hi.y>>VSM_EDGE_TILE_SHIFT;ty++){
  for(var tx=lo.x>>VSM_EDGE_TILE_SHIFT;tx<=hi.x>>VSM_EDGE_TILE_SHIFT;tx++){
   let corner=vec2i(tx,ty)<<vec2u(VSM_EDGE_TILE_SHIFT);
   let a=max(lo,corner);
   let b=min(hi,corner+3);
   let key=vec2u(a)>>vec2u(VSM_LOG2_PAGE);
   if(!vsmPageKept((*ray).pages,h,key)){(*ray).pages=vsmPageRead(h,(*ray).clipmap,(*ray).mip,key);}
   let e=vsmUnpackTableEntry((*ray).pages.page.entry);
   if(!e.thisLevelMapped){return VSM_PCF_TAPS;}
   let at=vsmEdgeWord(vsmPoolIndexOf(e.physicalAddress),(vec2u(a)&vec2u(VSM_PAGE_TEXEL_MASK))>>vec2u(VSM_EDGE_TILE_SHIFT));
   // The plane's least and greatest over the tile's texels lie at corners of their centres.
   let low=(vec2f(select(b,a,up))+0.5)/size-point.xy;
   let high=(vec2f(select(a,b,up))+0.5)/size-point.xy;
   let least=point.z+dot(slope,low)+halfClimb;
   let most=point.z+dot(slope,high)+halfClimb;
   let rounding=(abs(point.z)+dot(abs(slope),max(abs(low),abs(high)))+halfClimb)*VSM_PCF_EDGE_ROUNDING;
   lit=lit&&vsmEdgeNearest(vsmEdgeBoundsLoad(at))<=least-rounding;
   if(shade){
    let far=bitcast<f32>(vsmEdgeBoundsLoad(at+1u));
    shade=far>most+rounding;
    farthest+=far;
    tiles+=1.0;
   }
   if(!(lit||shade)){return VSM_PCF_TAPS;}
  }
 }
 // Not lit, so in umbra: every tile was read for its farthest depth.
 if(!lit){vsmPcfUmbraDepth=farthest/tiles;}
 return select(VSM_PCF_UMBRA,VSM_PCF_LIT,lit);
}`

/** The window's prelude: where its texels lie, their weights and the plane's lift. */
const WINDOW_PRELUDE = /* wgsl */ ` let size=f32(vsmTexelsAtLevel((*ray).mip));
 let position=point.xy*size-0.5;
 let f=fract(position);
 let wx=vec4f(1.0-f.x,1.0,1.0,f.x);
 let wy=vec4f(1.0-f.y,1.0,1.0,f.y);
 // The window's first texel centre and a texel's step, in UV; the centres held inside the map.
 let texel=1.0/size;
 let first=(floor(position)-0.5)*texel;
 let inside=vec2f(0.5*texel);
 // Half a texel of the plane's climb, whichever way it climbs: a texel of a coarser level climbs as many times more.
 let halfClimb=0.5*(abs(slope.x)+abs(slope.y))*texel;`

/** The taps behind the edge test (`vsmPcfEdge`) when the host binds the bounds, else behind the taps' own answer. */
const tapsText = (edge: boolean) => /* wgsl */ `
 let edge=${edge ? 'vsmPcfEdge(ray,h,point,slope,position,size,halfClimb,umbra)' : 'VSM_PCF_TAPS'};
 // Every texel compares lit: nothing is blocked, and a texel's weight says that the window held one.
 if(edge==VSM_PCF_LIT){return vec3f(0.0,0.0,1.0);}
 var r=vec3f(0.0);
 for(var y=0u;y<4u;y++){
  for(var x=0u;x<4u;x++){
   // Every texel compares blocked: none is read, the weights summed as the taps sum them, at the occluder's depth the bounds give.
   var blocked=edge==VSM_PCF_UMBRA;
   var stored=${edge ? 'vsmPcfUmbraDepth' : '0.0'};
   if(!blocked){
    let centre=clamp(first+vec2f(f32(x),f32(y))*texel,inside,1.0-inside);
    let t=vsmRayTexel(ray,h,centre);
    if(!t.valid){continue;}
    stored=vsmClipmapTexelDepth(t,vsmPoolDepth(t.poolTexel));
    blocked=stored>point.z+dot(slope,centre-point.xy)+halfClimb*t.span;
   }
   r.z+=wx[x]*wy[y];
   if(blocked){
    let w=wx[x]*wy[y];
    r.x+=w;
    r.y+=w*stored;
   }
  }
 }
 return r;`

/** The window (`vsmPcfWindow`) of the sixteen taps, behind the edge test with `edge`; `visualize` as the ray's. */
const windowText = (visualize: boolean, edge: boolean) => /* wgsl */ `
/** The 4 by 4 window around \`point\` (UV and depth) of map \`h\` read through \`ray\` (its kind, mip and kept page set): the
 *  blocked weight (x), that weight times the stored depths (y), and the weight of the texels of it that are mapped (z), 9 where all are: a texel of no page is no light, and a window that holds less than one texel's weight says little of the shadow.
 *  \`umbra\`: the caller reads the share alone and an occluder's distance (y) never farther than the taps', which a window the
 *  edge test finds blocked everywhere takes at the bounds' depth (\`vsmPcfUmbraDepth\`). */
fn vsmPcfWindow(ray:ptr<function,VsmRay>,h:VsmHandle,point:vec3f,slope:vec2f,umbra:bool)->vec3f{${visualize ? '\n vsmSeen.map=NO_INDEX;' : ''}
${WINDOW_PRELUDE}${tapsText(edge)}
}
`

/** The sun's and a local light's filtered reads through the window. */
const READS_TEXT = /* wgsl */ `/** A sun's filtered read: the level that maps its receiver (\`m.handle\`) around \`startInMap\`, the receiver moved along the
 *  light by its screen segment, under the plane of \`normal\`. The page its level was read at (\`m.page\`) is kept for the window.
 *  \`shareAlone\`: the caller reads the share alone (\`vsmPcfWindow\`'s \`umbra\`). */
fn vsmSunFiltered(m:VsmLightMap,startInMap:vec3f,normal:vec3f,shareAlone:bool)->VsmTraceResult{
 let pd=vsmProjectionOf(m.handle);
 let start=(pd.shiftedToMapUv*vec4f(startInMap,1.0)).xyz;
 // The plane's slope held to \`VSM_PCF_STEEPEST\`: depth per unit along the light over UV per unit across it.
 let uvPerUnit=length(vec3f(pd.shiftedToMapUv[0][0],pd.shiftedToMapUv[1][0],pd.shiftedToMapUv[2][0]));
 let steepest=VSM_PCF_STEEPEST*vsmMapDepthScale(m)/uvPerUnit;
 let slope=clamp(vsmDepthGradientUv(pd,m.pInMap,normal),vec2f(-steepest),vec2f(steepest));
 var ray:VsmRay;
 ray.clipmap=true;
 ray.mip=0u;
 ray.pages.map=NO_INDEX;
 // Keyed as it was read (\`vsmClipmapBasePage\`): on the map's last edge the window's key differs, and reads its page again.
 if(m.level.id==m.handle.id){ray.pages=VsmPageCache(m.handle.id,vsmClipmapBasePage(m.levelPoint.xy),m.page);}
 let w=vsmPcfWindow(&ray,m.handle,start,slope,shareAlone);
 var result=vsmEmptyTrace();
 result.rayCount=1u;
 result.shadowFactor=1.0-w.x/max(w.z,1.0);
 if(w.x>0.0){result.occluderDistance=vsmOrthoOccluderDistance(pd.lightViewToClip,w.y/w.x,start.z);}
 return result;
}
/** A local light's filtered read: its map at the mip the receiver's footprint at \`sceneDepth\` asks (\`vsmLocalMipAt\`; the
 *  finest without one), under the plane of \`normal\` through the receiver, lowered by the ray start \`rayStart\` along the
 *  ray towards the light. None (the empty trace) where no page maps a texel of the window. \`shareAlone\`: as the sun's. */
fn vsmLocalFiltered(m:VsmLightMap,rayStart:f32,normal:vec3f,sceneDepth:f32,shareAlone:bool)->VsmTraceResult{
 let pd=vsmProjectionOf(m.handle);
 let uvz=perspectiveDivide(m.mapPoint);
 var mip=pd.finestMip;
 if(sceneDepth>=0.0){mip=vsmLocalMipAt(pd,m.pInMap,sceneDepth,vsmView.viewToClip,vsmView.viewPixels.xy,0.0);}
 // The plane's slope held to \`VSM_PCF_STEEPEST\` at the receiver: the map's depth a unit of distance there
 // (\`vsmDepthPerDistance\`) over its UV a unit across there, half the projection's first term over the clip w.
 let steepest=VSM_PCF_STEEPEST*vsmDepthPerDistance(pd,dot(m.pInMap,m.pInMap))*abs(m.mapPoint.w)/(0.5*abs(pd.lightViewToClip[0][0]));
 let slope=clamp(vsmDepthGradientUv(pd,m.pInMap,normal),vec2f(-steepest),vec2f(steepest));
 let startBias=-max(rayStart,0.0)*pd.lightViewToClip[2][2]/m.mapPoint.w;
 var ray:VsmRay;
 ray.clipmap=false;
 ray.mip=mip;
 ray.pages.map=NO_INDEX;
 let w=vsmPcfWindow(&ray,m.handle,vec3f(uvz.xy,uvz.z+startBias),slope,shareAlone);
 var result=vsmEmptyTrace();
 if(w.z==0.0){return result;}
 result.rayCount=1u;
 result.shadowFactor=1.0-w.x/max(w.z,1.0);
 if(w.x>0.0){result.occluderDistance=vsmLocalOccluderDistance(pd.lightViewToClip,w.y/w.x,uvz.z,length(m.pInMap));}
 return result;
}
`

/** The sun's and a local light's filtered reads, sampling the pages of `pool`; `visualize` as the ray's (`vsmTraceRayWgsl`);
 *  with `edge`, the host binds the pool's edge bounds and a sun's window takes the edge test (`vsmPcfEdge`). */
export const vsmTraceFilteredWgsl = (pool: WgslDecl, visualize = false, edge = false) =>
  wgslBlock(
    `vsmTraceFilteredWgsl(${visualize ? 'visualize, ' : ''}${edge ? 'edge' : 'taps'})`,
    [
      VSM_TRACE_RESULT_WGSL,
      vsmTraceMapWgsl(pool),
      vsmLocalMipAt,
      vsmLocalReceiverWgsl(pool),
      vsmTraceRayWgsl(pool, visualize),
      VSM_ORTHO_OCCLUDER_WGSL,
      perspectiveDivide,
      NO_INDEX,
      ...(edge ? [VSM_EDGE_BOUNDS_WGSL] : []),
    ],
    `${EDGE_ANSWERS_TEXT}${edge ? EDGE_TEST_TEXT : ''}${windowText(visualize, edge)}${READS_TEXT}`,
  )
