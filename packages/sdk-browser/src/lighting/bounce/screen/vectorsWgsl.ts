import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { ndcToPixel, pixelToNdc } from '../../../../../math/src/wgsl/projection.ts'
import { VECTOR_CODEC_WGSL } from '../../../post/taa/velocityWgsl.ts'

/**
 * WHERE A SURFACE STOOD IN THE IMAGE BEFORE, from the word the velocity stage drew for it (`decodeVector`): a vector
 * is the device position of a texel less where its surface stood, the camera's motion with the surface's own, and
 * the word says whether the surface moved by itself (`hasOwnMotion`: a dynamic pixel). A dynamic pixel's surface
 * stood at its own position `here` less the vector; any other where the camera alone puts it (`camera`, the device
 * position of its point in the last view-projection), the exact reprojection of a still surface. The one reading of
 * the vectors every pass that reprojects a surface's history shares.
 */
export const SURFACE_PAST_WGSL = wgslBlock(
  'SURFACE_PAST_WGSL',
  [VECTOR_CODEC_WGSL],
  `fn surfacePast(word:u32,here:vec2f,camera:vec2f)->vec2f{
 if(!hasOwnMotion(word)){return camera;}
 return here-decodeVector(word);
}`,
)

/**
 * WHERE A CLIP POSITION OF THE LAST IMAGE LIES ON ITS SCREEN (`lastPlace`): its device position, where the point lies in front of the
 * last eye (`ahead`: `clip.w` above 1e-8). A point behind it stood nowhere in that image — the mirror its division would give is another
 * surface's —: it keeps `here`. The test of the last eye `surfaceStood`, the light shafts', the fog's (its filter's and its
 * volume's) and the clouds' histories share; the passes that read the last image through `stillPast` or `screenPast` keep their own,
 * `w` above zero, which differs from this one for a point within 1e-8 of the last eye's plane.
 */
export const LAST_PLACE_WGSL = wgslBlock(
  'LAST_PLACE_WGSL',
  [],
  `struct LastPlace{at:vec2f,ahead:bool,}
fn lastPlace(clip:vec4f,here:vec2f)->LastPlace{
 let ahead=clip.w>1e-8;
 return LastPlace(select(here,clip.xy/clip.w,ahead),ahead);
}`,
)

/**
 * WHERE A SURFACE SEEN AT A SCREEN POSITION STOOD ON THE LAST SCREEN (`surfaceStood`): the point at the device position `screen` and
 * depth `z`, taken into the last image's clip space by `toLast` (`clip`), stood at `past` there (`surfacePast` over its vector `word`), moved by
 * `motion` (`screen` less `past`; the vector itself for a surface that moves by itself). A still point behind the last image's eye
 * (`lastPlace`, `ahead` false) stood nowhere in it, the mirror its division would give is another surface's: `placed` is false, `past` the
 * point's own position and `motion` none. A surface that moves by itself is placed by its vector. The one reprojection of a pixel into the
 * last image the screen passes share.
 */
export const SURFACE_STOOD_WGSL = wgslBlock(
  'SURFACE_STOOD_WGSL',
  [SURFACE_PAST_WGSL, LAST_PLACE_WGSL],
  `struct SurfaceStood{past:vec2f,motion:vec2f,clip:vec4f,ahead:bool,placed:bool,}
fn surfaceStood(toLast:mat4x4f,screen:vec2f,z:f32,word:u32)->SurfaceStood{
 let clip=toLast*vec4f(screen,z,1.0);
 let last=lastPlace(clip,screen);
 let moves=hasOwnMotion(word);
 let past=surfacePast(word,screen,last.at);
 return SurfaceStood(past,select(screen-past,decodeVector(word),moves),clip,last.ahead,last.ahead||moves);
}`,
)

/**
 * WHERE A STILL POINT IS READ IN THE LAST IMAGE (`stillPast`): the device position the camera's motion alone carries the pixel it
 * was found at to — its point's in the last image's view-projection (`clip`, `ReflectionView.radianceViewProj`), the change of
 * sub-pixel jitter between the two images taken out (`ReflectionView.jitter`: the last image's `zw` off, this image's `xy` back on),
 * as the vectors, drawn without it, carry a point that moves by itself (`surfacePast`): a still view reads its history texel for
 * texel. A march puts a hit where its ray enters the
 * pixel whose depth it met, on that pixel's edge: moved by the change of jitter, it would fall back, about one image in two, into the
 * pixel the ray came from, the surface the ray passed in front of, and take that light. The one reading every pass shares: the
 * screen hits of the bounce (`spHitHistory`), of the reflections (`reflectionPast`) and of the translucent surfaces
 * (`translucentScreen`), the view probes' histories (their pixels', `spReproject`, and their probes', `spHistoryLighting`,
 * `spHistoryRadiance`: a history read where the change of jitter moved it is resampled each image, its grain smeared and crawling
 * under a still view), the reflections' (`temporalHistory`, `rttHistoryOf`) and the reservoirs' (`rsPast`).
 */
export const STILL_PAST_WGSL = wgslBlock(
  'STILL_PAST_WGSL',
  [],
  `fn stillPast(clip:vec4f)->vec2f{
 let jitter=reflectionView.jitter;
 return clip.xy/clip.w-jitter.zw+jitter.xy;
}`,
)

/**
 * WHERE A POINT SEEN ON THE SCREEN STOOD IN THE LAST IMAGE (`screenPast`), from the vectors the velocity stage drew for this image (`vectors`,
 * two words a texel: `decodeVector`, `depthStepOf`): the point `P`, seen on this image's screen at `S` (pixels, continuous) at the device depth
 * `z`, stood in the last lit image at `pixel` (its pixels) and at the device depth `z` of the result. A surface that does not move by itself
 * stood at the pixel it is seen at, where the camera's motion alone carries it (`stillPast`), at the depth the last view-projection puts its
 * point at (`ReflectionView.radianceViewProj`); one that does (`hasOwnMotion`, the vector at the pixel of `S`), at `S` less that vector, at `z`
 * less its depth step. `valid` is false for a still point behind the last camera. The one reading the reflections' screen hits
 * (`reflectionPast`) and the reservoirs (`rsPast`) share, each over the vectors it binds.
 */
export const SCREEN_PAST_WGSL = wgslBlock(
  'SCREEN_PAST_WGSL',
  [VECTOR_CODEC_WGSL, SURFACE_PAST_WGSL, STILL_PAST_WGSL, ndcToPixel, pixelToNdc],
  `struct ScreenPast{pixel:vec2f,z:f32,valid:bool,}
fn screenPast(vectors:texture_2d<u32>,P:vec3f,S:vec2f,z:f32)->ScreenPast{
 let previous=reflectionView.radianceViewProj*vec4f(P,1.0);
 let last=vec2i(textureDimensions(vectors))-vec2i(1);
 let words=textureLoad(vectors,clamp(vec2i(S),vec2i(0),last),0);
 let moves=hasOwnMotion(words.r);
 let ndc=surfacePast(words.r,pixelToNdc(S,view.viewport.xy),stillPast(previous));
 return ScreenPast(ndcToPixel(ndc,reflectionView.radiance.xy),select(previous.z/previous.w,z-depthStepOf(words.g),moves),moves||previous.w>0.0);
}`,
)

/**
 * WHAT THE SURFACES MOVE BY, from the vectors the velocity stage drew for this image (`sceneVectors` at `binding`, two
 * words a render texel). `spMotionOf` reads it at `pixel`, the surface at the world point `P`: `ndc`, where that surface
 * stood, `before`, the world point it stood at, and its world displacement `speed`. A dynamic pixel's point stood at its own
 * device position in this image (`P` through `viewProj`, a hit's where it lies in its pixel, not the pixel's centre) less its
 * vector: that is `ndc`, in the last image's raster with this image's jitter, as `stillPast` reads a still point; the last image
 * drew it with its own jitter (`ReflectionView.jitter`: this image's `xy` off, the last one's `zw` on), at the device depth its
 * depth step gives (`depthStepOf`), and is taken back from there through that image's
 * view-projection inverse (`sp.previous`, jitter included): a dynamic surface that stands reads no speed whatever the jitter of
 * either image. A still one stood where it is. A program that
 * reads no vector (`SP_FLAG_VELOCITY` down) has none: its surfaces are still. `spStoodClip` is the clip position of the point, in the
 * last lit image's view-projection, that the surface stood at (the depth the last image kept it at): the point's own `clip` for a
 * surface that did not move by itself, the position it stood at (`before`) for one that did.
 */
export const spVectors = (binding: number) =>
  wgslBlock(
    `spVectors(${binding})`,
    [VECTOR_CODEC_WGSL],
    `@group(0) @binding(${binding}) var sceneVectors:texture_2d<u32>;
struct SpMotion{ndc:vec2f,speed:f32,before:vec3f,}
fn spMotionOf(pixel:vec2i,P:vec3f,camera:vec2f)->SpMotion{
 if(!spFlag(SP_FLAG_VELOCITY)){return SpMotion(camera,0.0,P);}
 let last=vec2i(sp.size.xy)-vec2i(1);
 let words=textureLoad(sceneVectors,clamp(pixel,vec2i(0),last),0);
 if(!hasOwnMotion(words.r)){return SpMotion(camera,0.0,P);}
 let now=reflectionView.viewProj*vec4f(P,1.0);
 if(now.w<=0.0){return SpMotion(camera,0.0,P);}
 // A dynamic point stood at its own position less its vector, at its depth less its depth step; the last image drew it there with its own jitter.
 let past=now.xy/now.w-decodeVector(words.r);
 let jitter=reflectionView.jitter;
 let at=sp.previous*vec4f(past-jitter.xy+jitter.zw,now.z/now.w-depthStepOf(words.g),1.0);
 let before=at.xyz/at.w;
 return SpMotion(past,length(P-before),before);
}
fn spStoodClip(motion:SpMotion,P:vec3f,clip:vec4f)->vec4f{
 if(all(motion.before==P)){return clip;}
 return reflectionView.radianceViewProj*vec4f(motion.before,1.0);
}`,
  )
