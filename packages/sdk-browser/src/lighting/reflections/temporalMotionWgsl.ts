import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { ndcToPixel, pixelToNdc } from '../../../../math/src/wgsl/projection.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import { REFLECTION_LAYER_WGSL, REFLECTION_TRACE_BINDINGS as B } from './trace/traceBindings.ts'
import { REFLECTION_SURFACES_WGSL } from './surfacesWgsl.ts'
import { REFLECTION_TEXEL_WGSL } from './texelWgsl.ts'
import {
  SCREEN_PAST_WGSL,
  STILL_PAST_WGSL,
  SURFACE_PAST_WGSL,
} from '../bounce/screen/vectorsWgsl.ts'
import { REFLECTION_VECTORS_WGSL } from './past.ts'
import { LAYER_APART } from '../../post/taa/reprojectHelpersWgsl.ts'
import { REFLECTION_MOVERS_WGSL } from './moversWgsl.ts'

/**
 * WHAT MOVED SINCE THE LAST IMAGE, as the temporal accumulation (`REFLECTION_TEMPORAL_WGSL`) reads it: the surface's own motion beyond
 * the camera's (`temporalOwnMotion`, `temporalOwnDepth`), the image's stillness and its movers (`reflectionImageStill`,
 * `reflectionNoMovers`, `reflectionFrontStill`, `frontStillAt`), the motion of a pixel's hit (`temporalHitMotion`), and whether what a
 * marked history reflected may have moved (`temporalMoverMoved`).
 *
 * A hit whose motion is known — still, or moving on the screen, its motion mirrored across the mirror's plane (`temporalHitMotion`) —
 * has its history read where its image stood, whatever the lobe; any other hit's, where a still hit's image would stand. A history
 * whose texels reflected what moves by itself (`historyMover`: the hit followed, or, whatever the lobe, the resolved light a mover's,
 * when it was written, and carried by the history while it is kept, a restart clearing it) holds it where it stood, on an image that
 * mover may have moved (`temporalMoverMoved`: a box of the movers' list of the image before crosses the pixel's lobe, `moverListRead`;
 * anything moving by its vectors where the list holds none): the surface's, which follows the surface, is never kept; the hit's only
 * where this image's light still holds a mover — where the mover's reflection left the pixel neither is, so no trail of it is left (a
 * wheel's on a road). A mover that stops and stands keeps its light marked however long it stands, and its light is dropped where it
 * leaves; a history no mark tells is held to the box like any other, never restarted for a mover's tail. On an image where nothing
 * moves by itself (`reflectionNoMovers`) no hit's motion is read: every one moved by the camera alone. The transparents' front
 * surface, which has no vector, stands where no see-through surface moves by itself (`reflectionFrontStill`), whatever else does, or
 * where the layer that covers the pixel drew no motion of its own (`frontStillAt`): its hit's motion is then read as the opaque
 * surface's.
 */
export const REFLECTION_TEMPORAL_MOTION_WGSL = wgslBlock(
  'REFLECTION_TEMPORAL_MOTION_WGSL',
  [
    REFLECTION_LAYER_WGSL,
    REFLECTION_SURFACES_WGSL,
    REFLECTION_TEXEL_WGSL,
    ndcToPixel,
    pixelToNdc,
    SURFACE_PAST_WGSL,
    STILL_PAST_WGSL,
    REFLECTION_VECTORS_WGSL,
    SCREEN_PAST_WGSL,
    REFLECTION_MOVERS_WGSL,
  ],
  `@group(0) @binding(${B.layerMotion}) var frontMotion:texture_2d<f32>;
/** How far, in device position, the surface of the pixel \`coord\` moves by itself beyond the camera's
 *  motion, from the vector the velocity stage drew (\`temporalVectors\`): where the camera alone puts the
 *  surface's point in the last image (\`stillPast\` of \`camera\`, the point's clip position through the last
 *  view-projection) less where the vector says it stood (\`surfacePast\`: the pixel's centre less the vector) —
 *  what a history is carried by in the last image where the pixel is dynamic. Both lie where the history is
 *  read (\`temporalHistory\`), the change of jitter between the two images taken out by the one function every
 *  reprojection shares: the vectors, drawn without a jitter, carry the pixel's centre there, so the difference
 *  holds none. Zero for a pixel that moves by the camera alone, and for the transparents' front surface,
 *  which has no vector. */
fn temporalOwnMotion(coord:vec2i,camera:vec4f)->vec2f{
 if(REFLECTION_LAYER!=0u){return vec2f(0.0);}
 let word=temporalVectorsAt(coord).r;
 let still=stillPast(camera);
 return still-surfacePast(word,pixelToNdc(vec2f(coord)+vec2f(0.5),vec2f(reflectionViewport())),still);
}
/** How far, in device depth, the surface of the pixel \`coord\` moves by itself beyond the camera's motion: the depth step the velocity stage
 *  drew in its flags word (\`depthStepOf\`) less the depth the camera alone takes off the surface, \`nowZ\` its device depth in this image
 *  less \`cameraZ\` the device depth of its point in the last view-projection. Zero for a pixel that moves by the camera alone, and for
 *  the transparents' front surface. */
fn temporalOwnDepth(coord:vec2i,nowZ:f32,cameraZ:f32)->f32{
 if(REFLECTION_LAYER!=0u){return 0.0;}
 let words=temporalVectorsAt(coord);
 if(!hasOwnMotion(words.r)){return 0.0;}
 return depthStepOf(words.g)-(nowZ-cameraZ);
}
/** Whether the image is still, the engine's own word for it (\`ReflectionView.temporal.w\`'s lowest bit, the velocity stage's
 *  \`imageStill\`): its camera where it stood, nothing in it moved. */
fn reflectionImageStill()->bool{return (reflectionView.temporal.w&1u)!=0u;}
/** Whether nothing in the image moves by itself (\`ReflectionView.temporal.w\`'s second bit, the velocity stage's \`imageMovers\`): every
 *  point of it moves by the camera alone. */
fn reflectionNoMovers()->bool{return (reflectionView.temporal.w&2u)!=0u;}
/** Whether the transparents' front surface moves by the camera alone all over the image: no see-through surface moves by itself
 *  (\`ReflectionView.temporal.w\`'s third bit, the velocity stage's \`layerMovers\`), whatever else does, or nothing in the image does
 *  (\`reflectionNoMovers\`). The transparents' poses tell it for the image. */
fn reflectionFrontStill()->bool{return (reflectionView.temporal.w&6u)!=0u;}
/** Whether the front surface at the pixel \`coord\` moves by the camera alone: all over the image (\`reflectionFrontStill\`), or, where the
 *  view says the layers' motion the last image drew is their own at this image's pixels (\`ReflectionView.temporal.w\`'s fourth bit,
 *  \`layersOwnMotion\`: drawn by the image before, the camera standing since, on this grid), where the layer covering the pixel there drew
 *  none of its own, within \`LAYER_APART\` of a render pixel on each axis — an unknown motion or no layer, \`NO_LAYER_MOTION\`, lies past it.
 *  A tower's pane stands beside a car's window that drives: the front surface has no vector, its layer's motion tells it pixel by pixel. A
 *  layer that began to move this image, or stopped, is told so an image late, its history then held to the box as any other. */
fn frontStillAt(coord:vec2i)->bool{
 if(reflectionFrontStill()){return true;}
 if((reflectionView.temporal.w&8u)==0u){return false;}
 return all(abs(textureLoad(frontMotion,coord,0).rg)<=vec2f(${wgslF32(LAYER_APART)}));
}
/** What the accumulation knows of the motion of a pixel's hit since the last image: whether it knows it (\`known\`), how far the hit's
 *  image (\`temporalHitPoint\`) moved by the hit's own motion (\`shift\`, in the world), and whether it was followed, the hit moving by
 *  itself (\`moves\`). */
struct TemporalHitMotion{known:bool,shift:vec3f,moves:bool,}
/** The motion of the hit of the pixel \`coord\`, its point \`P\` seen from \`V\`, its lobe's normal \`N\`, its ray met \`hit\` metres on
 *  along the mirror direction:
 *  - still on a still image (\`reflectionImageStill\`) and on one where nothing moves by itself (\`reflectionNoMovers\`): the hit moved
 *    by the camera alone, if at all, on the screen or off it, seen or hidden, on either surface — no vector is read;
 *  - unknown on a mirror that moves by itself (its vector says so: its reflection moves by the mirror's motion mirrored, which the
 *    surface's own motion follows only roughly) and on the transparents' front surface, which has no vector, but where no see-through
 *    surface moves by itself, nor the layer covering the pixel (\`frontStillAt\`): it then stands, and its hit is read as below;
 *  - still for a ray that met nothing within the longest ray a texel holds (\`REFLECTION_DISTANCE_MAX\`, within a half's step there):
 *    the environment, which no object moves;
 *  - unknown where the hit is not on this image's screen — behind the eye, past its edge — or lies behind something there, the depth
 *    seen at its pixel not its own within the history's distance threshold: no vector tells its motion;
 *  - still where its pixel's vector says it moves by the camera alone;
 *  - followed where it says it moves by itself: where it stood — its pixel's past by the one reading of a point's past (\`screenPast\`),
 *    the change of jitter it puts back (\`stillPast\`'s) taken off so that it lies in the last image's own raster, taken back to the
 *    world through the last view's inverse (\`ReflectionView.radianceInverse\`), exactly —, the hit less it, mirrored across the
 *    mirror's plane. */
fn temporalHitMotion(coord:vec2i,P:vec3f,V:vec3f,N:vec3f,hit:f32)->TemporalHitMotion{
 let unknown=TemporalHitMotion(false,vec3f(0.0),false);
 let still=TemporalHitMotion(true,vec3f(0.0),false);
 if(reflectionImageStill()||reflectionNoMovers()){return still;}
 if(REFLECTION_LAYER!=0u){if(!frontStillAt(coord)){return unknown;}}
 else if(hasOwnMotion(temporalVectorsAt(coord).r)){return unknown;}
 if(hit>=REFLECTION_DISTANCE_MAX-0.5){return still;}
 let H=P+reflect(-V,N)*hit;
 let clip=reflectionView.viewProj*vec4f(H,1.0);
 if(clip.w<=0.0){return unknown;}
 let size=vec2f(reflectionViewport());
 let ndc=clip.xy/clip.w;
 let S=ndcToPixel(ndc,size);
 if(any(S<vec2f(0.0))||any(S>=size)){return unknown;}
 let depth=reflectionLinearDepth(clip);
 if(abs(reflectionLinearOfDevice(surfaceDepthAt(0u,vec2i(S)))-depth)>=depth*reflectionView.denoise.z){return unknown;}
 if(!reflectionMovesAt(S)){return still;}
 let past=screenPast(temporalVectors,H,S,clip.z/clip.w);
 // Its device position in the last image's raster: \`screenPast\` puts this image's jitter in place of the last one's, as \`stillPast\` does.
 let raster=pixelToNdc(past.pixel,reflectionView.radiance.xy)-stillPast(vec4f(0.0,0.0,0.0,1.0));
 let before=reflectionView.radianceInverse*vec4f(raster,past.z,1.0);
 if(before.w==0.0){return unknown;}
 let own=H-before.xyz/before.w;
 return TemporalHitMotion(true,own-2.0*dot(own,N)*N,true);
}
/** What the light of the pixel at \`P\`, of a lobe of roughness \`rough\`, spans about its lobe's axis: in metres at the pixel (\`x\`), the pixels its
 *  resolve weighs — its block's longer side, or the disc of neighbours where it reads one (\`reflectionReuseRadius\`) — at the angle a pixel
 *  spans at the eye (\`ReflectionView.eyeSpread\`), over the pixel's distance from it; per metre along the axis (\`y\`), that angle's tangent and
 *  the lobe's (\`reflectionLobeTangent\`). The lobe's alone under an orthographic projection, whose pixel spans no angle. */
fn temporalSpan(P:vec3f,rough:f32)->vec2f{
 let pixel=tan(reflectionView.eyeSpread);
 let pixels=max(reflectionReuseRadius(rough),f32(max(reflectionBlock().x,reflectionBlock().y)));
 return vec2f(viewEyeDistance(P)*pixel*pixels,pixel+reflectionLobeTangent(rough));
}
/** Whether the axis \`R\` of a lobe from \`P\` crosses, before \`P\` or about it, the box \`low\`–\`high\` grown by what the lobe's light spans
 *  (\`temporalSpan\`, \`span\`) at the distance of the box's centre (\`moverBoxEntry\`: its entry not past its exit). */
fn temporalCrosses(low:vec3f,high:vec3f,P:vec3f,R:vec3f,span:vec2f)->bool{
 let grown=vec3f(span.x+span.y*distance((low+high)*0.5,P));
 let at=moverBoxEntry(low-grown,high+grown,P,R);
 return at.x<=at.y;
}
/** Whether what a marked history of the pixel at \`P\` — its lobe's axis \`R\`, of roughness \`rough\` — reflected may have moved this image: where
 *  the movers' list holds this image's movers, a cluster's box of the image before (\`moverLowBefore\`, \`moverHighBefore\`) crosses its lobe
 *  (\`temporalCrosses\`), the light the history took of it no longer where it was; elsewhere, whether anything in the image moves by itself
 *  (\`reflectionNoMovers\`), a mover the list does not hold — a skinned body's limbs — told by its vectors alone. None on an image where
 *  nothing moves, nor where only movers whose box never crossed the lobe do: a mover that stopped, or stands, keeps its light marked. */
fn temporalMoverMoved(P:vec3f,R:vec3f,rough:f32)->bool{
 if(!reflectionMoversListed()){return !reflectionNoMovers();}
 let span=temporalSpan(P,rough);
 let held=moverList.held.x;
 for(var c=0u;c<MOVER_CLUSTERS;c++){
  if((held&(1u<<c))!=0u&&temporalCrosses(moverLowBefore(c),moverHighBefore(c),P,R,span)){return true;}
 }
 return false;
}`,
)
