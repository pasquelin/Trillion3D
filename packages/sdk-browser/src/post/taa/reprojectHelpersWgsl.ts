import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import { CAMERA_MOTION_WGSL } from './nearestSurfaceWgsl.ts'
import { TILE_CLAMP_WGSL } from './tileWgsl.ts'
import { CLOSEST_TEXEL_WGSL, REPROJECTION_VECTOR_WGSL } from './velocityWgsl.ts'
import { TRANSLUCENCY_WGSL, layersRead } from './translucencyWgsl.ts'
import { NO_LAYER_MOTION } from '../../blend/responsive.ts'
import { DISTORTION_SCALE } from '../../blend/distortionFudge.ts'

/**
 * The reprojection vector of render texel `n`, the velocity dilated (`dilatedVector`): the velocity
 * stage's word at the closest surface of its 3×3, the offset the nearest velocity kept in the marks,
 * where that surface moves by itself; else the camera's motion at the texel with the closest
 * surface's depth (`cameraOnlyMotion`), the stage's own word where it took no neighbour's. Read by
 * the passes that bind the velocity stage's `vectors`, the `marks` and the `depth`: the
 * reprojection and the shading rejection, which brings its histories along it.
 */
export const DILATED_VECTOR_WGSL = wgslBlock(
  'DILATED_VECTOR_WGSL',
  [CLOSEST_TEXEL_WGSL, REPROJECTION_VECTOR_WGSL, CAMERA_MOTION_WGSL, TILE_CLAMP_WGSL],
  `
fn dilatedVector(n:vec2i)->vec2f{
 let offset=closestOffsetOf(n);
 let q=clampTexel(n+offset);
 let word=textureLoad(vectors,q,0).r;
 if(hasOwnMotion(word)||all(offset==vec2i(0))){return decodeVector(word);}
 return cameraOnlyMotion(screenOfTexel(n),textureLoad(depth,q,0));
}`,
)

/** How far apart, in render pixels on an axis, the layers' own motion must be from the scene's
 *  behind them for a pixel to follow it: a 64th, past the motion's rounding in the vectors' codec,
 *  or — faster — the step of the half float the layers' motion is stored in at that speed, `2^-10` of
 *  it (`LAYER_APART_SHARE`): a layer moving with the scene behind it is never told apart by its
 *  store's rounding. */
export const LAYER_APART = 1 / 64
export const LAYER_APART_SHARE = 2 ** -10

/**
 * THE VECTOR A PIXEL'S HISTORY FOLLOWS (`followedVector`) at render texel `n`, read by the passes
 * that bind beside the dilated vector's textures the image `current`, the translucency
 * `translucency`, the layers' motion `layerMotion` and the distortion's offsets
 * `distortionOffsets`: the reprojection, which writes it in the field the history update reads, and
 * the shading rejection, which brings its histories along it. One rule:
 * - the scene a pixel shows is the one at `seen`: through a refracting layer, the texel the
 *   distortion's offsets moved the pixel to (`refractedTexel`, as `distortedScene` reads it), else
 *   the pixel's own; its vector is the dilated one there (`dilatedVector`);
 * - where the layers' light holds more than half of the pixel's perceptual luma
 *   (`translucencyRatio`) and the nearest layer over it drew a motion of its own more than
 *   `LAYER_APART` (or its store's step, `LAYER_APART_SHARE`) from the scene's (`layerMotionAt`), the
 *   history follows the layer (`layered`);
 *   where the layer's light holds less, it follows the scene and the layer's motion is told apart
 *   (`astray`: the shading rejection reads the light the layers add sharp there, and lifts no clamp
 *   by its share); where the layers' pass could not tell the layer's motion — a deformed or offset
 *   layer, a particle, which draws none (`NO_LAYER_MOTION`) —, the scene's and nothing more, as on a
 *   still image: what the history keeps there is the same whether the camera moves or not.
 * On an image the velocity stage found still (`Velocity.still`), the uniform's layers' words are 0
 * (`TaaView.layers`, `writeLayers`): the vector is the dilated one at the pixel, nothing else loaded.
 * The translucency is read as every read of it in the program reads it (`layersRead`): at the texel
 * itself, or — `reduced`, the layers drawn smaller than the image — through the size they were drawn
 * at, so no program reads a texel of the smaller layers at a render texel's place.
 */
const followedVectorBlock = (reduced: boolean) =>
  wgslBlock(
    reduced ? 'FOLLOWED_VECTOR_REDUCED_WGSL' : 'FOLLOWED_VECTOR_WGSL',
    [DILATED_VECTOR_WGSL, TRANSLUCENCY_WGSL, layersRead(reduced, '').uses],
    `
struct TaaFollowed{vector:vec2f,seen:vec2i,layered:bool,astray:bool}
fn refractedTexel(n:vec2i)->vec2i{
 let o=textureLoad(distortionOffsets,n,0);
 let moved=vec2f(n)+0.5+(o.rg-o.ba)*(view.render.xy/${DISTORTION_SCALE}.0);
 if(any(moved<vec2f(0.5))||any(moved>view.render.xy-vec2f(0.5))){return n;}
 return vec2i(floor(moved));
}
fn layerMotionAt(n:vec2i)->vec3f{
 let m=textureLoad(layerMotion,n,0).rg;
 if(m.x>=${NO_LAYER_MOTION}.0){return vec3f(0.0);}
 return vec3f(screenVelocity(m),1.0);
}
fn layersShareAt(n:vec2i)->f32{return translucencyRatio(textureLoad(current,n,0).rgb,${layersRead(reduced, 'n').text});}
fn followedVector(n:vec2i)->TaaFollowed{
 if(view.layers.x==0.0&&view.layers.y==0.0){return TaaFollowed(dilatedVector(n),n,false,false);}
 var seen=n;
 if(view.layers.y!=0.0){seen=refractedTexel(n);}
 let behind=dilatedVector(seen);
 if(view.layers.x!=0.0){
  let own=layerMotionAt(n);
  // A motion the layers' pass could not tell — a deformed or offset layer, a particle, which draws
  // none —, or no layer at all: the scene's, as on a still image.
  if(own.z==0.0){return TaaFollowed(behind,seen,false,false);}
  let apart=max(vec2f(${wgslF32(LAYER_APART)}),abs(pixelVelocity(own.xy))*${wgslF32(LAYER_APART_SHARE)});
  if(any(abs(pixelVelocity(own.xy-behind))>apart)){
   let holds=layersShareAt(n)>0.5;
   return TaaFollowed(select(behind,own.xy,holds),seen,holds,!holds);
  }
 }
 return TaaFollowed(behind,seen,false,false);
}`,
  )
const FOLLOWED_VECTOR = [followedVectorBlock(false), followedVectorBlock(true)] as const
/** The vector a pixel's history follows, its translucency read as a program of the layers drawn smaller
 *  (`reduced`) reads it, or at the texel itself. */
export const followedVectorWgsl = (reduced: boolean) => FOLLOWED_VECTOR[reduced ? 1 : 0]

/** The kernel's helpers: the edge of the neighbourhood's motion and the parallax disocclusion test. */
export const REPROJECT_HELPERS_TEXT = `fn neighbourEdge(p:vec2i)->f32{
 var v:array<vec2f,9>;
 for(var k=0;k<9;k++){v[k]=pixelVelocity(dilatedVector(clampTexel(p+vec2i(k%3-1,k/3-1))));}
 let centre=v[4];
 var edge=1.0;
 for(var k=0;k<4;k++){
  let o=vec2i(k%3-1,k/3-1);
  let d0=centre-v[4+o.x+3*o.y];let d1=centre-v[4-o.x-3*o.y];
  let e0=1.0-dot(saturate(abs(d0*vec2f(o))),vec2f(1.0));
  let e1=1.0-dot(saturate(abs(d1*vec2f(-o))),vec2f(1.0));
  edge=min(edge,min(e0,e1));
 }
 return saturate(edge*1.1);
}
struct TaaParallax{disoccluded:bool,velocity:vec2f,canFill:bool}
fn parallaxTest(screen:vec2f,v:vec2f,prevZ:f32,zError:f32,offScreen:bool)->TaaParallax{
 let size=vec2i(view.render.xy);
 let worldDepth=sceneDepthOf(prevZ);
 let worldDepthError=abs(worldDepth-sceneDepthOf(prevZ+zError));
 let r=ndcToPixel(screen-v,view.render.xy)-0.5;
 let base=vec2i(floor(r));let f=r-vec2f(base);
 let ortho=view.radius.w!=0.0;
 let count=u32(size.x)*u32(size.y);
 var mask=0.0;var anyValid=false;var fill=0u;var nearest=0.0;
 for(var j=0u;j<4u;j++){
  let d=vec2i(i32(j&1u),i32(j>>1u));let at=base+d;
  if(any(at<vec2i(0))||any(at>=size)){continue;}
  let w=mix(1.0-f.x,f.x,f32(d.x))*mix(1.0-f.y,f.y,f32(d.y));
  let index=u32(at.y)*u32(size.x)+u32(at.x);
  let word=occluders[index];
  var z=0.0;
  if(ortho){
   let low=occluders[count+index];
   z=orthoOccluderDepth(word);
   if(z>nearest){nearest=z;fill=orthoOccluderFill(word,low);}
  }else{
   z=occluderDepth(word);
   fill=max(fill,word);
  }
  let depth=sceneDepthOf(z);
  let epsilon=pixelRadiusAt(depth)*6.0+worldDepthError;
  mask+=w*saturate(2.0-abs(depth-worldDepth)/max(epsilon,1e-30));
  anyValid=true;
 }
 let hole=decodeHoleFill(fill);
 let encodable=hole.y<HOLE_FILL_LENGTH_MAX;
 let fillVelocity=vec2f(cos(hole.x),sin(hole.x))*hole.y;
 if(encodable){
  let own=pixelVelocity(v);
  let ownAngle=atan2(own.y,own.x);let ownLength=length(own);
  let lengthDiff=abs(hole.y-ownLength)-2.0;
  var angleDiff=abs(ownAngle-hole.x);angleDiff=min(angleDiff,TWO_PI-angleDiff);
  let polar=min(saturate(1.0+${wgslF32(1 / 32)}-lengthDiff),saturate(2.0-angleDiff/HOLE_FILL_ANGLE_STEP));
  let cartesian=saturate(1.0+HOLE_FILL_ANGLE_STEP*ownLength-length(fillVelocity-own));
  mask=max(mask,mix(cartesian,polar,saturate(min(hole.y,ownLength)-2.0)));
 }
 return TaaParallax(!offScreen&&mask<0.5,fillVelocity,anyValid&&encodable);
}`
