import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { REFLECTION_LAYER_WGSL } from '../../lighting/reflections/trace/traceBindings.ts'
import { REFLECTION_SURFACES_WGSL } from '../../lighting/reflections/surfacesWgsl.ts'
import { REFLECTION_TEXEL_WGSL } from '../../lighting/reflections/texelWgsl.ts'
import { STILL_PAST_WGSL } from '../../lighting/bounce/screen/vectorsWgsl.ts'

/**
 * WHERE A MIRROR'S HIT'S HISTORY IS READ by the temporal accumulation (`REFLECTION_TEMPORAL_WGSL`): a flat mirror's image of the hit,
 * its distance on beyond the surface along the pixel's view ray (`temporalHitPoint`); a curved mirror's, a mirror's lobe in motion,
 * read per axis of the screen where the image a mirror of that axis's curvature shows stood (`temporalMirrorOf`,
 * `temporalCurvedRead`), the curvature its neighbours measure; a still image reads none, nor a mirror whose point and flat image the
 * last eye saw along one line of sight (`temporalAligned`: an eye that stood still, though cars drive elsewhere in the image): its
 * hit's image lies where its mirror's point does, whatever the curvature.
 */
export const REFLECTION_TEMPORAL_MIRROR_WGSL = wgslBlock(
  'REFLECTION_TEMPORAL_MIRROR_WGSL',
  [REFLECTION_LAYER_WGSL, REFLECTION_SURFACES_WGSL, REFLECTION_TEXEL_WGSL, STILL_PAST_WGSL],
  `/** The point the reflection at \`P\`, seen from \`V\`, seems to lie at, its ray's hit \`hit\` metres on: the hit's distance on beyond \`P\`
 *  along the pixel's view ray, where a flat mirror shows its hit — the hit's image across the mirror's plane —, under either projection.
 *  Not at the depth plus the hit's distance: that point lies further by the hit's distance times 1 / cos θ − 1, θ the pixel's angle off
 *  the view's axis, and a moving eye would read its history beside the reflection's. */
fn temporalHitPoint(P:vec3f,V:vec3f,hit:f32)->vec3f{return P-V*hit;}
/** Along the screen's axis \`axis\` from the pixel \`coord\`, its point \`P\` on a mirror of lobe normal \`N\` whose ray met the scene \`hit\`
 *  metres on: the neighbour on the side nearer flat (the other may be another surface), its lobe's normal against the pixel's — the
 *  coat's with a coat's, the base's with a base's (\`surfaceTopRawAt\`, as the pixel's own) —, the step to it signed along the axis
 *  (\`xyz\`), and the power g = 2 · curvature · hit of a mirror of the curvature the two measure, the change of the normal along the step
 *  over the step's length squared, convex positive (\`w\`): a mirror of that power shows the hit hit / (1 + g) behind it — a car door
 *  of a 2 m radius shows a facade 30 m off about 1 m behind it; ripples of a normal map count, their reflection no flat mirror's either.
 *  None (zero) where no neighbour along the axis lies in the viewport. */
fn temporalBendAlong(coord:vec2i,P:vec3f,N:vec3f,hit:f32,axis:vec2i)->vec4f{
 let last=vec2i(reflectionViewport())-vec2i(1);
 var nearest=vec4f(0.0);
 var seen=false;
 for(var side=-1;side<=1;side+=2){
  let at=clamp(coord+axis*side,vec2i(0),last);
  if(all(at==coord)){continue;}
  let step=surfacePointAt(REFLECTION_LAYER,at)-P;
  let span=dot(step,step);
  if(!(span>0.0)){continue;}
  let g=2.0*hit*dot(surfaceTopRawAt(at,surfaceFlagsAt(at)).xyz-N,step)/span;
  if(!seen||abs(g)<abs(nearest.w)){nearest=vec4f(step*f32(side),g);}
  seen=true;
 }
 return nearest;
}
/** The mirror at the pixel \`coord\` as its neighbours tell it (\`temporalBendAlong\`), its point \`P\` seen from \`V\`, its lobe's normal \`N\`,
 *  its hit \`hit\` metres on: its power along each axis of the screen (\`bend\`), and the normal of the plane its geometry lies in, the
 *  two steps' (\`normal\`, facing the eye; the lobe's where they span none), which a normal map does not turn. */
struct TemporalMirror{bend:vec2f,normal:vec3f,}
fn temporalMirrorOf(coord:vec2i,P:vec3f,N:vec3f,V:vec3f,hit:f32)->TemporalMirror{
 let x=temporalBendAlong(coord,P,N,hit,vec2i(1,0));
 let y=temporalBendAlong(coord,P,N,hit,vec2i(0,1));
 let across=cross(x.xyz,y.xyz);
 if(!(dot(across,across)>0.0)){return TemporalMirror(vec2f(x.w,y.w),N);}
 return TemporalMirror(vec2f(x.w,y.w),normalize(across)*select(1.0,-1.0,dot(across,V)<0.0));
}
/** Where, in the last image's raster (device position, the change of jitter taken out: \`stillPast\`), the image a mirror of power \`g\`
 *  showed: on the line from the mirror's point to the flat mirror's image, at 1 / (1 + g) of it, whose clip position through the last
 *  view-projection is g · \`camera\` + \`image\` (the point's and the flat image's) over 1 + g — the place on the screen that line's
 *  point projects to whatever the sign of 1 + g, so affine in g, exact under either projection: the flat image itself at g = 0, the
 *  mirror's own point as g grows (a bump's glint moves with its surface), past it toward the eye where 1 + g falls under zero (a real
 *  image before a concave mirror) (\`xy\`); and that clip position's \`w\` (\`z\`), none where the image stood on the last eye's plane, its
 *  place at no finite point of the screen, its sign turning as the image crosses that plane. */
fn temporalCurvedPast(camera:vec4f,image:vec4f,g:f32)->vec3f{
 let clip=camera*g+image;
 return vec3f(stillPast(clip),clip.w);
}
/** Whether the last eye saw the mirror's point and its flat image along one line of sight: their clip positions through the last
 *  view-projection (\`camera\`, \`image\`, both before it) at one place of its raster, within \`REFLECTION_STILL_READ\` of a pixel — an eye
 *  that stood still, turned, or moved along the pixel's line of sight. The image a mirror of any power shows lies on that line (its clip
 *  position g · \`camera\` + \`image\`, whatever the sign of its \`w\`), so its place is that one whatever the mirror's curvature and the
 *  incidence: there is nothing to measure nor to bound (\`temporalCurvedRead\`). */
fn temporalAligned(camera:vec4f,image:vec4f)->bool{
 if(!(camera.w>0.0&&image.w>0.0)){return false;}
 let gap=abs(camera.xy/camera.w-image.xy/image.w)*0.5*reflectionView.radiance.xy;
 return all(gap<vec2f(REFLECTION_STILL_READ));
}
/** Where a mirror's hit's history is read in the last image's raster (\`past\`), whether it is seen there (\`valid\`: the flat image
 *  before the last eye, neither axis's image on its plane), and the most images that place can hold (\`images\`; a mirror the last eye
 *  saw along one line with its image is read flat, \`temporalAligned\`, its place known whatever its power): astigmatic, a curved
 *  mirror's image lies at one distance along each axis of the screen, so each axis is read where the image of its own power \`bend\` stood
 *  (\`temporalCurvedPast\`) — one point, two shares —; the powers its neighbours measure are a normal incidence's, the true one along an
 *  axis lies between g · cos θ and g / cos θ (Coddington's sagittal and tangential; \`facing\` the cosine), so the place is known to within
 *  the farther of the two ends' places, e pixels an image, and a history of n images lags (n − 1) e behind its reflection: 1 + 0.5 / e
 *  images keep it within half a pixel, continuously; none bound on a flat mirror, e nil; one where the image may cross the last eye's
 *  plane between the two ends (the sign of its \`w\` turns: it is linear in g), its place anywhere. \`camera\` and \`image\` are the
 *  mirror's point's and the flat image's clip positions through the last view-projection. */
struct TemporalCurved{past:vec2f,valid:bool,images:f32,}
fn temporalCurvedRead(camera:vec4f,image:vec4f,bend:vec2f,facing:f32)->TemporalCurved{
 let x=temporalCurvedPast(camera,image,bend.x);
 let y=temporalCurvedPast(camera,image,bend.y);
 let past=vec2f(x.x,y.y);
 let c=clamp(facing,1e-3,1.0);
 var off=vec2f(0.0);
 var seen=true;
 // A flat mirror's ends are its read itself (a still image's, which reads no neighbour): nothing to measure.
 for(var end=0;end<select(0,2,any(bend!=vec2f(0.0)));end++){
  let k=select(1.0/c,c,end==0);
  let ex=temporalCurvedPast(camera,image,bend.x*k);
  let ey=temporalCurvedPast(camera,image,bend.y*k);
  seen=seen&&ex.z*x.z>0.0&&ey.z*y.z>0.0;
  off=max(off,abs(vec2f(ex.x,ey.y)-past));
 }
 let e=length(off*0.5*reflectionView.radiance.xy);
 return TemporalCurved(past,image.w>0.0&&x.z!=0.0&&y.z!=0.0,select(1.0,1.0+0.5/max(e,1e-30),seen));
}`,
)
