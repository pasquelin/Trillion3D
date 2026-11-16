import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { ndcToPixel, pixelToNdc, slabPerspective } from '../../../../math/src/wgsl/projection.ts'
import {
  REFLECTION_LAYER_WGSL,
  REFLECTION_TRACE_BINDINGS as B,
} from '../../lighting/reflections/trace/traceBindings.ts'
import { REFLECTION_SURFACES_WGSL } from '../../lighting/reflections/surfacesWgsl.ts'
import { REFLECTION_TEXEL_WGSL } from '../../lighting/reflections/texelWgsl.ts'
import { STILL_PAST_WGSL } from '../../lighting/bounce/screen/vectorsWgsl.ts'
import { REFLECTION_VECTORS_WGSL } from '../../lighting/reflections/past.ts'
import { surfaceReflects } from '../../materials/surface/surfaceModel.ts'
import { REFLECTION_TEMPORAL_MOTION_WGSL } from './temporalMotionWgsl.ts'

/**
 * THE READS OF A HISTORY by the temporal accumulation (`REFLECTION_TEMPORAL_WGSL`), the last image's (`historyIn`): two for a pixel —
 * one reprojected from the surface, the pixel's point `P` through the last image's view-projection (`ReflectionView.radianceViewProj`,
 * the one previous view of the engine), the change of jitter between the two images taken out (`stillPast`) — carried further by the
 * surface's own motion where the pixel moves by itself (`temporalOwnMotion`, `temporalOwnDepth`), the hit's history by the same motion
 * —, its four texels kept as their depth lies within the history distance threshold of the reprojected one, jittered by the image's
 * noise and widened as the surface turns edge-on; and, for a lobe narrow enough that its direction matters more than the surface's
 * motion (its dominant-direction factor past ½), one reprojected from the hit, where the reflection seems to lie (`temporalHitPoint`,
 * `temporalMirrorOf`, `temporalCurvedRead`), its texels kept as they hold this mirror: each one's depth within the threshold,
 * unwidened, of the depth at which the last eye saw the mirror's plane — the plane its neighbours' points span, whatever its normal
 * map — at that texel (`temporalPlaneDepth`): a reflected point has no depth of its own to test, but the mirror that shows it has, and
 * a texel an occluder or another surface held there, even one standing on the mirror, carries another reflection. Either reads the
 * last image's history inside the last image's drawn size alone (`ReflectionView.radiance.xy`, its bilinear footprint held within
 * it, so no texel past it bleeds in), texels without a history left out; none kept, none. A point within `REFLECTION_STILL_READ` of a
 * texel's centre — a still view's, the change of jitter taken out — reads that texel alone: one read, not four; where that texel
 * holds another surface (an edge the change of jitter moves the pixel across), the four round where the last image drew the point,
 * bilinearly. No history either where there is none to read (`reflectionView.traced`): an image whose screen is not traced, or whose
 * history the settings turn off. A pixel that resolves nothing hands on, at rest, the history its texel holds (`temporalHeld`).
 */
export const REFLECTION_TEMPORAL_READ_WGSL = wgslBlock(
  'REFLECTION_TEMPORAL_READ_WGSL',
  [
    REFLECTION_LAYER_WGSL,
    REFLECTION_SURFACES_WGSL,
    REFLECTION_TEXEL_WGSL,
    ndcToPixel,
    pixelToNdc,
    slabPerspective,
    STILL_PAST_WGSL,
    REFLECTION_VECTORS_WGSL,
    surfaceReflects,
    REFLECTION_TEMPORAL_MOTION_WGSL,
  ],
  `@group(0) @binding(${B.historyIn}) var historyIn:texture_2d<u32>;
/** A history: its radiance in the denoiser's space, its luminance's second moment there, its count,
 *  whether it holds, whether it was read at rest — a still view's one texel, which softens nothing —, whether what it reflected
 *  moved by itself (\`historyMover\`, any texel it kept), and the images in a row it stood settled (\`historySettled\`; none for a read
 *  between texels, which is no read at rest). */
struct TemporalHistory{radiance:vec3f,moment:f32,count:f32,valid:bool,still:bool,mover:bool,settled:u32,}
/** Whether the history texel \`t\` holds one the read keeps: one that holds, of the surface the read expects — its depth within
 *  \`threshold\` of \`depth\`, the depth the read expects that surface at in the last view, as a share of it (none kept where it expects
 *  none, a depth of zero). */
fn temporalKeeps(t:vec4u,depth:f32,threshold:f32)->bool{
 return historyValid(t)&&abs(historyDepth(t)-depth)<depth*threshold;
}
/** The mirror's plane through \`P\`, of normal \`N\`, as the last view saw it: its crossing with the last eye's line of sight through a
 *  device position of that view's raster is affine in it — π·Q, π the plane, Q = \`radianceInverse\` · (x, y, 0, 1) —, so four dots
 *  give it everywhere: along x, along y and the constant (\`across\`), and the plane at the last eye, the inverse's third column
 *  (\`eye\`). */
struct TemporalPlane{across:vec3f,eye:f32,}
fn temporalPlaneOf(P:vec3f,N:vec3f)->TemporalPlane{
 let plane=vec4f(N,-dot(N,P));
 let inverse=reflectionView.radianceInverse;
 return TemporalPlane(vec3f(dot(plane,inverse[0]),dot(plane,inverse[1]),dot(plane,inverse[3])),dot(plane,inverse[2]));
}
/** The linear depth, in the last view, at which the last eye saw the plane \`plane\` at the device position \`at\` of its raster: the
 *  crossing X = (π·E) Q − (π·Q) E of its line of sight — from the eye E through Q — with the plane, whose clip position through the last
 *  view-projection is ((π·E) at, −π·Q, π·E) over X's \`w\`: its \`w\`, π·E over X's, under a perspective; its \`z\`, −π·Q over X's, under
 *  an orthographic projection (E a direction there, its \`w\` zero). None (zero) where the line runs along the plane or meets it behind
 *  the last eye. */
fn temporalPlaneDepth(plane:TemporalPlane,at:vec2f)->f32{
 let inverse=reflectionView.radianceInverse;
 let crosses=dot(plane.across,vec3f(at,1.0));
 let along=plane.eye*dot(vec3f(inverse[0].w,inverse[1].w,inverse[3].w),vec3f(at,1.0))-crosses*inverse[2].w;
 if(along==0.0){return 0.0;}
 return max(select(-crosses,plane.eye,slabPerspective(reflectionView.slab))/along,0.0);
}
/** What a history read expects its texels to hold: a surface's \`depth\`, its pixel's own as the last view saw it; or, for a hit's history
 *  (\`mirror\`), the depth at which the last eye saw the mirror's plane \`plane\` at each texel's centre, moved by the mirror's own step
 *  \`depth\`; within \`threshold\` of it, a share (\`temporalKeeps\`). */
struct TemporalExpect{depth:f32,plane:TemporalPlane,mirror:bool,threshold:f32,}
fn temporalExpected(expect:TemporalExpect,texel:vec2f)->f32{
 if(!expect.mirror){return expect.depth;}
 let plane=temporalPlaneDepth(expect.plane,pixelToNdc(texel+vec2f(0.5),reflectionView.radiance.xy));
 return select(0.0,plane+expect.depth,plane>0.0);
}
/** The history at \`screen\`, pixels of the last image, its four texels bilinearly, each kept where it holds what the read expects
 *  (\`temporalKeeps\`, \`temporalExpected\`). */
fn temporalBilinear(screen:vec2f,expect:TemporalExpect)->TemporalHistory{
 var held=TemporalHistory(vec3f(0.0),0.0,0.0,false,false,false,0u);
 let size=reflectionView.radiance.xy;
 if(any(screen<vec2f(0.0))||any(screen>size)){return held;}
 let at=clamp(screen,vec2f(0.51),size-vec2f(0.51))-vec2f(0.5);
 let corner=vec2i(floor(at));
 let f=at-floor(at);
 var sum=vec3f(0.0);
 var moment=0.0;
 var weights=0.0;
 var count=0.0;
 var kept=false;
 var mover=false;
 for(var k=0u;k<4u;k++){
  let o=vec2u(k&1u,k>>1u);
  let texel=corner+vec2i(o);
  let t=textureLoad(historyIn,texel,0);
  if(!temporalKeeps(t,temporalExpected(expect,vec2f(texel)),expect.threshold)){continue;}
  let w=mix(1.0-f.x,f.x,f32(o.x))*mix(1.0-f.y,f.y,f32(o.y));
  kept=kept||w>0.01;
  mover=mover||(w>0.01&&historyMover(t));
  sum+=w*reflectionDenoised(texelRadiance(t.xy));
  moment+=w*historyMoment(t);
  count+=w*historyCount(t);
  weights+=w;
 }
 if(!kept){return held;}
 return TemporalHistory(sum/weights,moment/weights,count/weights,true,false,mover,0u);
}
/** The history at \`screen\`, pixels of the last image, the change of jitter taken out, \`seen\` the place the last image drew the point at
 *  (the jitter left in), its texels kept where they hold what the read expects. A point within \`REFLECTION_STILL_READ\` of a texel's
 *  centre, a still view's, reads that texel alone, a read at rest; where that texel holds another surface — an edge the change of jitter
 *  moves the pixel across, a window's frame under one image's jitter and its glass under the next's —, the four round \`seen\`,
 *  bilinearly, which hold the point's own surface: such a pixel lost its history at every image the jitter moved it across. Any other
 *  point reads its four, bilinearly. */
fn temporalHistory(screen:vec2f,seen:vec2f,expect:TemporalExpect)->TemporalHistory{
 let size=reflectionView.radiance.xy;
 if(any(screen<vec2f(0.0))||any(screen>size)){return TemporalHistory(vec3f(0.0),0.0,0.0,false,false,false,0u);}
 let at=clamp(screen,vec2f(0.51),size-vec2f(0.51))-vec2f(0.5);
 let nearest=round(at);
 if(!all(abs(at-nearest)<vec2f(REFLECTION_STILL_READ))){return temporalBilinear(screen,expect);}
 let t=textureLoad(historyIn,vec2i(nearest),0);
 if(temporalKeeps(t,temporalExpected(expect,nearest),expect.threshold)){
  return TemporalHistory(reflectionDenoised(texelRadiance(t.xy)),historyMoment(t),historyCount(t),true,true,historyMover(t),historySettled(t));
 }
 return temporalBilinear(seen,expect);
}
/** The history a pixel that resolves nothing this image writes (\`temporalPixel\`), on the surface \`layer\`: a reflecting pixel whose lobe
 *  traces no ray this image — the jitter put it on a rough frame beside the glass it showed the image before — keeps, at rest, the history
 *  its texel holds as the last image left it, for the next image that resolves one there to read whole: its own point drawn at that
 *  texel's centre in the last image, within \`REFLECTION_STILL_READ\`, the change of jitter taken out, its surface moved by nothing of its
 *  own (the front surface has no vector to tell it: only where its layer moves by nothing of its own, \`frontStillAt\`). None
 *  elsewhere, nor where no history is read. Such a pixel lost the glass's history at every image the jitter moved it onto the frame, and read it back young.
 *  The front surface hands it on so too where it reflects nothing at the pixel this image — none of it there: the jitter put the pixel on
 *  a tower's mullion beside the pane it showed the image before —, its place told by the opaque surface's point there, the front layer
 *  holding none: a pixel on a mullion's edge, on the pane one image in two, read its history back from none at every image it came back
 *  to the pane, never past a count of one or two, under a camera that stood. The last pass reads no history of a pixel with no surface's
 *  normal (\`bilateralTop\`). \`left\`: whether the rays round the pixel went through a place a mover left (\`temporalLeftAround\`). */
fn temporalHeld(coord:vec2i,layer:u32,left:bool)->vec4u{
 let none=vec4u(0u);
 if(reflectionView.traced.x==0u||!reflectionDone(REFLECTION_TEMPORAL)){return none;}
 let reflects=surfaceReflects(surfaceFlagsAt(coord));
 if(layer==0u){if(!reflects||hasOwnMotion(temporalVectorsAt(coord).r)){return none;}}
 else if(!frontStillAt(coord)){return none;}
 let P=surfacePointAt(select(0u,layer,reflects),coord);
 let camera=reflectionView.radianceViewProj*vec4f(P,1.0);
 if(!(camera.w>0.0)){return none;}
 let at=ndcToPixel(stillPast(camera),reflectionView.radiance.xy)-vec2f(0.5);
 if(any(abs(at-vec2f(coord))>=vec2f(REFLECTION_STILL_READ))){return none;}
 let held=textureLoad(historyIn,coord,0);
 // A marked history whose mover may have moved (\`temporalMoverMoved\`) is handed on by no light of this image that would keep it: none.
 if(historyMover(held)&&temporalMoverMoved(left)){return none;}
 return held;
}`,
)
