import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { slabPerspective } from '../../../../math/src/wgsl/projection.ts'
import { SCREEN_MARCH_WGSL } from '../../visibility/hiz/gpu/screenMarch.ts'
import type { MarchLanes } from '../../visibility/hiz/gpu/screenMarchLanes.ts'
import { REFLECTION_CONSTANTS_WGSL } from './constantsWgsl.ts'
import { RADIANCE_ANSWER, REFLECTION_CLAMP_WGSL, REFLECTION_LOBE_WGSL } from './field.ts'
import { reflectionRayWgsl } from './ray.ts'
import { reflectionRayLightWgsl } from './rayLightWgsl.ts'
import { reflectionPastWgsl } from './past.ts'
import { REFLECTION_REACH_WGSL } from './reach.ts'
import { REFLECTION_DEPTH_BINDING } from '../rays/view/viewLayout.ts'
import { hasDistanceFieldRepresentation } from '../distanceField/representationWgsl.ts'

/** The roughness under which every ray goes on through the scene's triangles, and past which none does (`reflectionShownSharp`). */
const TRIANGLE_RAYS_SMOOTH = '0.1'
const TRIANGLE_RAYS_ROUGHEST = '0.15'

/** The metres from the eye over which a surface goes from every ray to none through the triangles (`reflectionShownSharp`): the
 *  reflections' level of detail. */
const TRIANGLE_RAYS_SHARP = '50.0'
const TRIANGLE_RAYS_NONE = '150.0'

const seenText = (lanes: MarchLanes) => `fn reflectionThickness()->f32{
 return select(REFLECTION_THICKNESS,reflectionView.march.x/reflectionView.slab.x,slabPerspective(reflectionView.slab));
}
fn reflectionPlaneDepth(H:vec2f,cell:vec2f,plane:vec3f)->f32{return plane.x+dot(H-cell,plane.yz);}
/** Whether the ray the screen stage left to the scene stage met a surface there (\`reflectionSceneAnswers\`), at the distance along it it hands over: the scene stage keeps to the screen's answer where the field does not hold that surface or no card lights it (\`reflectionMetAnswers\`, \`sceneTrace.ts\`). */
var<private> reflectionScreenMet:bool;
/** Whether the scene trace is asked first for the surface at \`at\`, the screen point \`H\`, which the ray from \`P\` of cone angle \`cone\` met: the fields may hold it and it
 *  lies within their outermost box, so that the reflection does not follow what the camera sees (\`ReflectionView.fieldReach\`), and the field draws what the ray's lobe
 *  shows there: its voxel — the half voxel of the clipmap that holds a point that far from the eye at most (\`fieldVoxel\`, \`fieldSlope\`) — no wider than the
 *  footprint of the ray at the point (\`reflectionHitSpread\` of its cone over its length, the radius a card is read over). A mirror's lobe, which the field would
 *  draw coarser than the pixel shows it, keeps the screen's answer: the surface the screen shows, flipped, in place, lit. Anything else stays the screen's: what no
 *  field stands for, what lies past them. With no field marched (the triangles answer) the bound is none. */
fn reflectionSceneAnswers(P:vec3f,at:vec3f,H:vec2f,cone:f32)->bool{
 let eye=select(view.display.yzw,view.camera.xyz,view.camera.w!=0.0);
 let voxel=max(reflectionView.fieldVoxel,reflectionView.fieldSlope*viewEyeDistance(at));
 return reflectionDone(REFLECTION_SCENE_TRACES)&&all(abs(at-eye)<vec3f(reflectionView.fieldReach))&&voxel<=reflectionHitSpread(cone)*distance(P,at)&&hasDistanceFieldRepresentation(surfaceFlagsAt(vec2i(H)));
}
fn reflectionSeenAnswer(P:vec3f,H:vec2f,along:f32,cell:vec2f,plane:vec3f,coord:vec2u,tested:bool)->RadianceAnswer{
 var seen=RadianceAnswer(vec3f(0.0),false,0.0);
 if(plane.x<=0.0){return seen;}
 let depth=reflectionPlaneDepth(H,cell,plane);
 let past=reflectionPast(worldAt(H,depth),H,depth);
 if(!past.valid){return seen;}
 let noise=reflectionEdgeNoise(coord);
 // A hit near the border of this image or of the last is the screen's to answer by chance: its vignette against the pixel's noise.
 if(reflectionHitVignette(H,past.pixel)<noise){return seen;}
 // A hit on what the last image did not show at that place nor a pixel beside it (hidden, or moved) is not the screen's, but for the far trace's.
 var texel=reflectionPastTexel(past);
 if(tested){
  let shown=reflectionPastShown(past,noise,reflectionView.historyThickness,plane.yz);
  if(!shown.shown){return seen;}
  texel=shown.texel;
 }
 // The last lit image at the texel that showed the hit's surface: one point of its level 0, as the denoiser averages it.
 seen.color=reflectionClampRay(reflectionLitAt(texel));
 seen.hit=true;
 reflectionMover=reflectionMovesAt(H);
 seen.distance=distance(worldAt(H,along),P);
 return seen;
}
/** The steps past a screen hit, a texel of the pyramid's first level each (the nearest of 2 × 2 pixels), over which the ray must stay
 *  behind the depth for the screen to vouch for its hit (\`reflectionHitCertain\`). */
const REFLECTION_CERTAINTY_STEPS:u32=4u;
/** The nearest depth of the pyramid's first level under the screen point \`p\`, the image's own where the pyramid holds no other. */
fn reflectionNearestAt(p:vec2f)->f32{
 if(hizLevelCount()<2){return hizFrontDepth(vec2i(floor(p)));}
 return hizCellNearest(vec2i(floor(p*0.5)),1);
}
/** Whether the screen vouches for the hit at \`t\` of the ray \`ray\`: over \`REFLECTION_CERTAINTY_STEPS\` texels of the pyramid's first level
 *  past it, on the image and within the ray, the ray stays behind the nearest depth. One that comes out in front within them passed
 *  behind a surface thinner on the screen than those texels, which it may have met or skimmed: the thickness is taken along the eye's
 *  line, and across a face seen edge-on it spans a millimetre, so a ray skimming that face's plane centimetres past its edge lies within it. */
fn reflectionHitCertain(ray:ReflectionRay,t:f32)->bool{
 let texel=2.0/max(length(ray.d.xy),REFLECTION_FLOOR);
 for(var k=1u;k<=REFLECTION_CERTAINTY_STEPS;k++){
  let at=t+texel*f32(k);
  if(at>ray.end){break;}
  let p=ray.o+ray.d*at;
  if(any(p.xy<vec2f(0.0))||any(p.xy>=view.viewport.xy)){break;}
  if(p.z>reflectionNearestAt(p.xy)){return false;}
 }
 return true;
}
/** Whether the surface point \`P\` of top roughness \`rough\`, whose ray lies at grid texel \`g\`, is smooth and near enough the eye for the
 *  scene's triangles to show: under ${TRIANGLE_RAYS_SMOOTH} of roughness and ${TRIANGLE_RAYS_SHARP} m every ray, past ${TRIANGLE_RAYS_ROUGHEST} or ${TRIANGLE_RAYS_NONE} m none, the
 *  pixel's noise drawing between them so that no seam follows a roughness map or a distance: a mirror shows the shape of what it meets,
 *  a rough lobe its light, and a mirror further off covers a few pixels, which the field's answer fills as well. The rule the scene stage
 *  lists a ray for the triangles by (\`reflectionAskTriangles\`) and the screen hands its silhouettes on by (\`reflectionHitHanded\`). */
fn reflectionShownSharp(P:vec3f,rough:f32,g:vec2u)->bool{
 let far=(viewEyeDistance(P)-${TRIANGLE_RAYS_SHARP})/(${TRIANGLE_RAYS_NONE}-${TRIANGLE_RAYS_SHARP});
 let dull=(rough-${TRIANGLE_RAYS_SMOOTH})/(${TRIANGLE_RAYS_ROUGHEST}-${TRIANGLE_RAYS_SMOOTH});
 return max(far,dull)<reflectionEdgeNoise(g);
}
/** Whether the depth image breaks across the pixel \`cell\` of depth \`tile\` along \`axis\`: the two pixels on either side of it, against the
 *  line through it, by more than \`band\`. A plane's device depth is affine on the screen, whatever its slope, so a face seen however
 *  obliquely does not break; an edge does. */
fn reflectionDepthBreaks(cell:vec2i,axis:vec2i,tile:f32,band:f32)->bool{
 return abs(hizFrontDepth(cell+axis)+hizFrontDepth(cell-axis)-2.0*tile)>band;
}
/** Whether the screen's hit \`marched\` stands at a silhouette on the depth image: across its tile, along a row, a column or a diagonal, the
 *  depth breaks by more than the march's thickness there (\`screenRelativeBack\`, the depth past which the march gives a ray up) — the
 *  edge of the surface it met, or of one that covers it there. The raster decides which side of that edge a ray meets — its pixels'
 *  samples, moved by the jitter from image to image —: a ray behind the edge by less than the thickness, passing the shape by, is taken
 *  for a hit, and one that clips the shape where its pixel's sample missed it goes on to what lies past it. The outline is not the
 *  screen's to draw. 8 depth loads. */
fn reflectionHitOnSilhouette(marched:ScreenHit)->bool{
 let cell=vec2i(floor(marched.pixel));
 let tile=marched.plane.x;
 let band=tile-screenRelativeBack(tile,reflectionView.thickness,reflectionView.slab);
 return reflectionDepthBreaks(cell,vec2i(1,0),tile,band)||reflectionDepthBreaks(cell,vec2i(0,1),tile,band)||reflectionDepthBreaks(cell,vec2i(1,1),tile,band)||reflectionDepthBreaks(cell,vec2i(1,-1),tile,band);
}
/** Whether the screen hands its hit \`marched\` along the ray \`ray\`, on the surface of flags \`flags\`, to the next stages to meet, where the
 *  fields hold that surface and the scene is traced: one it cannot vouch for (\`reflectionHitCertain\`) — they meet that surface, or what lies
 *  past it, and where they vouch for nothing there the screen's light stands (\`reflectionMetAnswers\`) —; and, where this image's scene
 *  stage goes on through the triangles (\`REFLECTION_SCENE_TRIANGLES\`), one they show sharp (\`reflectionShownSharp\`, from the point \`P\` of
 *  roughness \`rough\` at the grid texel \`coord\`) whose hit stands at a silhouette (\`reflectionHitOnSilhouette\`): the triangles
 *  draw that outline exactly, the same at every image, where the screen's follows its raster by a pixel, and the two taking turns along
 *  one edge toothed it. One no field holds stays the screen's: nothing else could show it. */
fn reflectionHitHanded(P:vec3f,rough:f32,ray:ReflectionRay,marched:ScreenHit,flags:u32,coord:vec2u)->bool{
 if(!reflectionDone(REFLECTION_SCENE_TRACES)||!hasDistanceFieldRepresentation(flags)){return false;}
 if(!reflectionHitCertain(ray,marched.t)){return true;}
 return reflectionDone(REFLECTION_SCENE_TRIANGLES)&&reflectionShownSharp(P,rough,coord)&&reflectionHitOnSilhouette(marched);
}
struct ReflectionSeen{answer:RadianceAnswer,left:f32,}
/** The march of the screen along a ray (\`reflectionRaySpan\`), \`live\` false for a thread with no ray to march, which still takes part in it (\`screenMarchLanes.ts\`). */
fn reflectionSeenMarch(ray:ReflectionRay,live:bool)->ScreenHit{
 return screenMarch(ray.o,ray.d,select(0.0,ray.end,live),reflectionThickness(),reflectionView.thickness,reflectionView.slab,reflectionView.scene.x,true${lanes === 'none' ? '' : ',reflectionView.taps.z'});
}
fn reflectionSeen(P:vec3f,N:vec3f,lobe:ReflectionLobe,cone:f32,ray:ReflectionRay,bias:f32,marched:ScreenHit,coord:vec2u)->ReflectionSeen{
 // Where the screen stopped knowing the ray: the last point the march proved it in front of the depth (on a hit it was rejected, the
 // walk resumes from there), as the chord from the surface's own point, not from the biased origin.
 let clear=P+N*bias+lobe.R*reflectionRayDistance(ray,marched.above);
 var out=ReflectionSeen(RadianceAnswer(vec3f(0.0),false,0.0),distance(P,clear));
 if(marched.t<0.0){return out;}
 let H=ray.o+ray.d*marched.t;
 // A hit the scene is asked for first: it is told where, to say whether its field and its cards hold what the screen met; so is one the
 // screen cannot vouch for, or whose outline is the triangles' (reflectionHitHanded).
 if(marched.plane.x>0.0&&(reflectionSceneAnswers(P,worldAt(H.xy,reflectionPlaneDepth(H.xy,marched.pixel,marched.plane)),H.xy,cone)||reflectionHitHanded(P,lobe.rough,ray,marched,surfaceFlagsAt(vec2i(H.xy)),coord))){
  reflectionScreenMet=true;
  out.left=reflectionRayDistance(ray,marched.t);
  return out;
 }
 out.answer=reflectionSeenAnswer(P,H.xy,H.z,marched.pixel,marched.plane,coord,true);
 if(out.answer.hit){out.left=out.answer.distance;}
 return out;
}`

const DISTANT_TEXT = `fn reflectionFarthest(cell:vec2i)->f32{
 if(hizLevelCount()<2){return hizOpaqueDepth(cell);}
 return hizCellFurthest(cell/vec2i(2),1);
}
fn reflectionLinearTrace(ray:ReflectionRay,dither:f32)->vec3f{
 let n=f32(reflectionView.scene.y);
 let total=ray.d*ray.end;
 let each=total/n;
 let first=ray.o+each*(dither+reflectionView.march.z);
 let perspective=slabPerspective(reflectionView.slab);
 let drop=select(ray.span*reflectionView.slab.z/reflectionView.slab.x,(ray.o.z-reflectionView.slab.y)*ray.span/(ray.wb+ray.span),perspective);
 let tolerance=max(select(0.0,abs(total.z),perspective),drop*reflectionView.march.y)/n;
 var last=0.0;
 for(var k=1u;k<=reflectionView.scene.y;k++){
  let at=first+each*f32(k);
  if(any(at.xy<vec2f(0.0))||any(at.xy>=view.viewport.xy)){break;}
  let depth=reflectionFarthest(vec2i(at.xy));
  let diff=at.z-depth;
  if(depth>0.0&&abs(diff+tolerance)<tolerance){
   return vec3f(first.xy+each.xy*(f32(k-1u)+saturate(last/(last-diff))),1.0);
  }
  last=diff;
 }
 return vec3f(0.0);
}
fn reflectionDistant(P:vec3f,N:vec3f,lobe:ReflectionLobe,walked:f32,coord:vec2u)->RadianceAnswer{
 let none=RadianceAnswer(vec3f(0.0),false,0.0);
 // It reads the screen as the screen stage does: never on an image whose screen is not traced (the view cut, no lit image held, no depth drawn).
 if(!reflectionDone(REFLECTION_DISTANT_TRACES)||reflectionView.traced.x==0u){return none;}
 let stop=reflectionView.reach.y;
 // The ray's own: none for a ray that reads the radiance cache past its distance, which the cache answers there (\`cacheReads\`), nor for one the
 // screen walked as far as this trace looks, or to its own end, which the screen already proved clear there.
 if(reflectionCached||walked>=min(stop,reflectionFar())){return none;}
 let start=reflectionDistantStart(P,lobe.R,stop);
 if(start>=stop){return none;}
 let ray=reflectionRaySpan(P,N,lobe,reflectionRayBias(P,N),start,stop);
 if(!(ray.end>0.0)){return none;}
 let hit=reflectionLinearTrace(ray,reflectionEdgeNoise(coord));
 if(hit.z==0.0){return none;}
 let cell=vec2i(hit.xy);
 let centre=vec2f(cell)+vec2f(0.5);
 let plane=hizPlane(cell);
 return reflectionSeenAnswer(P,hit.xy,reflectionPlaneDepth(hit.xy,centre,plane),centre,plane,coord,false);
}`

/**
 * THE SCREEN'S ANSWER to a ray (`reflectionSeen`, the far trace's `reflectionDistant`), from the view's depth and its last
 * lit image.
 *
 * `reflectionSeen`: the march (`screenMarch`, `visibility/hiz/gpu/screenMarch.ts`: by default the reference's walk, which gives a ray up behind a surface) of the ray along the lobe's
 * centre from the surface to the longest ray, in `ReflectionView.scene.x` iterations, over surfaces as thick as
 * `ReflectionView.march.x` of their depth (`reflectionThickness`, in pixels of footprint: under a perspective the share of
 * the depth over the pixel's own, under an orthographic projection the constant `REFLECTION_THICKNESS`). It answers what the lit
 * image holds where the ray meets the depth (`reflectionSeenAnswer`) and, beside it, where the screen stopped knowing
 * the ray (`left`, a distance along it): the hit's, or, where the ray met nothing, gave the screen up behind a surface
 * or spent its iterations, the last point the march proved it in front of the depth — where the scene's walk begins
 * (`reflectionScreenEnd`, `wgsl.ts`). A hit on a surface the fields hold is the scene stage's where the field draws what the ray's lobe
 * shows there (`reflectionSceneAnswers`: its voxel no wider than the footprint of the ray's cone `cone` at the hit), so that a rough
 * reflection does not follow what the camera sees; a mirror's hit, which the field's voxels would draw as blocks, is the screen's: the
 * surface itself, flipped, in place, lit. So is a hit the screen cannot vouch for on a surface the fields hold (`reflectionHitHanded`,
 * `reflectionHitCertain`, the reference's certainty steps, which its own reflections leave out): the ray comes out in front of the
 * depth within four texels of the pyramid's first level past it. A mirror's ray skimming past the edge of a block's face seen edge-on
 * took that face's light — a horn of the block's colour standing off its reflected corner —; handed on, the meshes' fields meet the
 * block, or the surface past it; a thin plate the screen shows is met by them too, and where no stage vouches for what the screen met
 * its light stands, so no reflection of a thin thing is lost. +4 nearest-depth loads a screen hit, none a miss. Where this image's scene
 * stage goes on through the triangles (`REFLECTION_SCENE_TRIANGLES`), a sharp ray's hit on such a surface that stands at a silhouette on
 * the depth image (`reflectionHitOnSilhouette`: the depth breaks across its tile by more than the thickness — its surface's edge, or the
 * edge of one covering it) is handed on too: the screen draws an outline by its raster, a pixel off the shape from image to image as the
 * jitter moves the samples, takes for a hit a ray that passes the edge behind it by less than the thickness, and sends past it one that
 * clips it where a pixel's sample missed; the triangles draw it exactly. Taking turns along one edge, the two
 * toothed a moving block's reflected outline by two pixels and more where the block itself, seen directly, had none; now the
 * whole outline is the triangles'. +8 depth loads a sharp hit the screen vouches for, where the triangles answer.
 * `reflectionSeenAnswer`: the hit at the screen point `H` on the plane `plane` of the depth cell `cell` — the hit on its
 * plane, the lit image's texel it lands in (`reflectionPast`, `past.ts`: where the point stood in the last image, a surface that moves by
 * itself by its own vector), read as one point of its level 0 (the denoiser averages the rays). It is a hit, or a miss that
 * goes to the next stage: a miss where the hit's vignette (`reflectionHitVignette`: the smaller of this image's and the one the light is
 * read from at the hit) is under the noise of the pixel `coord` (`reflectionEdgeNoise`), or — `tested`, the march's hits, not the far trace's — the depth the last image
 * kept at that place, nor at a pixel beside it, is not the depth the hit is expected at there (`reflectionPastShown`, whose texel the
 * light is read at: the jitter of the two images moves a small surface's edge by a pixel): a hit near
 * the border is answered by the screen only by chance, one on what the last image did not show there not at all,
 * the scene stage taking the rest. A hit has no fade of its own, neither by its depth in the slab nor by the side its plane
 * faces: either gate turns on and off between neighbouring pixels at a thin surface, whose plane and slab depth jump from
 * one to the next, and breaks the reflection of a body the ray passes through into shards of its edges. Its radiance
 * is held to the ceiling of a ray (`reflectionClampRay`).
 *
 * `reflectionDistant`: the screen's far trace of a ray that left the scene the trace walks, from where `reflectionDistantStart` says —
 * the march's (`sceneTrace.ts`): where the ray leaves the outermost clipmap of the global distance field, pulled back by the share
 * of the trace a jittered step spans; the scene trace's (`sceneTraceHardware.ts`): where it leaves the trace's culling radius:
 * a LINEAR march of `ReflectionView.scene.y` equal steps of the ray's screen span, jittered by the pixel's noise and
 * the offset bias (`march.z`) — the noise the vignette is held against too —, each step read in the furthest depth of its 2 × 2 block (the pyramid's first level) — a hit
 * where the ray lies behind it by less than twice a tolerance, the steepest the depth changes along a step or `march.y` times
 * the depth the whole ray's length spans, never on the far plane —, placed where the segment between the last step and
 * this one crosses the depth. A hit is read as the march's (`reflectionSeenAnswer`); none, where the ray starts off the
 * image, is out of the setting's range, or the settings turn the far trace off; none either on an image whose screen is not traced
 * (`ReflectionView.traced.x`, which the screen stage's cast and the lit image a scene hit takes read as well): the lit image held then
 * describes another view, or none. It is a ray's own, whatever the settings say of the radiance cache: none for a ray that reads the
 * cache past its distance (`reflectionCached`: the cache answers it, `cacheReads`), nor for one the screen stage walked, `walked` metres
 * along it, as far as the trace would look or to the ray's own end (`reflectionFar`) — the march proved the ray in front of the nearest
 * depth all along it, so of the furthest, and no step of this trace lands behind a surface there —; a mirror's ray, which never reads
 * the cache, casts it where the screen gave it up short (behind a surface, past its iterations, at the image's edge) and the field met
 * nothing.
 *
 * `stored`: how the depth the last image kept is bound (`reflectionPastWgsl`). `lanes`: how the march counts the lanes still walking (`screenMarchLanes.ts`),
 * for the minimum occupancy (`ReflectionView.taps.z`) under which it gives the ray up; `none`, no such test. `probe`: the march keeps where its last miss behind a surface
 * stopped (`screenMarchStop`, `screenMarchReference.ts`), for the counting program (`reflectionStatistics`) alone.
 */
export const reflectionSeenWgsl = (
  group: number,
  stored = false,
  lanes: MarchLanes = 'none',
  probe = false,
) =>
  wgslBlock(
    `reflectionSeenWgsl(${group},${stored},${lanes}${probe ? ',probe' : ''})`,
    [
      RADIANCE_ANSWER,
      REFLECTION_CLAMP_WGSL,
      REFLECTION_LOBE_WGSL,
      reflectionRayWgsl(group, lanes, probe),
      reflectionRayLightWgsl(group, stored),
      reflectionPastWgsl(group, stored),
      REFLECTION_REACH_WGSL,
      SCREEN_MARCH_WGSL(group, REFLECTION_DEPTH_BINDING, lanes, undefined, false, probe),
      REFLECTION_CONSTANTS_WGSL,
      hasDistanceFieldRepresentation,
      slabPerspective,
    ],
    `${seenText(lanes)}\n${DISTANT_TEXT}`,
  )
