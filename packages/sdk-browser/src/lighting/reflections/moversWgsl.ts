import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { segmentBoxSpan } from '../../../../math/src/wgsl/geometry.ts'
import { moverListRead } from '../movers/moverListWgsl.ts'
import { REFLECTION_TRACE_BINDINGS as B } from './trace/traceBindings.ts'
import { REFLECTION_GROUP, reflectionBindingsWgsl } from './viewLayout.ts'

/**
 * THE MOVERS' LIST AS THE REFLECTIONS READ IT (#1598), the uniform at `movers` of the trace's group 0 (`moverListRead`, `../movers/`): whether
 * it holds this image's movers (`reflectionMoversListed`, the view's fifth stillness bit, `ReflectionView.temporal.w`: a pose moved and the
 * list was made before the trace read it; else its words are another image's and none is read), and whether a point `H` a ray met, standing
 * `reach` metres off the surface it met at most, lies in the box a placement that moved stands in now, grown by that much
 * (`reflectionMoverHolds`): the light the ray took there is a mover's, whatever answered it — a still surface the box holds besides is told so
 * too, its history then kept only while its light stays told so. A hit of a mesh's field stands on the surface expanded by its bias, outside
 * the mesh (`msdfTraceDerived`'s `reach`): tested against the mesh's own box, a moving block's every face was told none, its light kept in the
 * histories once the block had left — a trail of its reflection.
 *
 * `reflectionThroughLeft(Q, d, hit)`: whether the ray from `Q` along `d` to what answered it `hit` metres on went through a place a mover
 * left this image — it enters, past its start, a box a held cluster stood in at the last image (`moverLowBefore`, `moverHighBefore`) and
 * leaves it before its answer: what it met beyond is what the mover hid there, and the history of every pixel that weighs the ray holds the
 * mover's light instead (the screen probes' law for their rays, `spCrossesLeft`, `../bounce/screen/lightChangesWgsl.ts`). A ray that ends
 * in that box — on the mover, where it overlaps its box now, or on anything else the box holds — went through no place left; nor one that
 * leaves from inside it, a mover's own surface. None where the list is not this image's. Cost a ray, where poses moved: a slab test a
 * cluster held.
 */
export const REFLECTION_MOVERS_WGSL = wgslBlock(
  'REFLECTION_MOVERS_WGSL',
  [moverListRead(B.movers), reflectionBindingsWgsl(REFLECTION_GROUP), segmentBoxSpan],
  `fn reflectionMoversListed()->bool{return (reflectionView.temporal.w&16u)!=0u;}
fn reflectionMoverHolds(H:vec3f,reach:f32)->bool{
 if(!reflectionMoversListed()){return false;}
 let held=moverList.held.x;
 for(var c=0u;c<MOVER_CLUSTERS;c++){
  if((held&(1u<<c))!=0u&&all(H>=moverLow(c)-vec3f(reach))&&all(H<=moverHigh(c)+vec3f(reach))){return true;}
 }
 return false;
}
fn reflectionThroughLeft(Q:vec3f,d:vec3f,hit:f32)->bool{
 if(!reflectionMoversListed()){return false;}
 let end=Q+d*hit;
 var held=moverList.held.x;
 for(var k=0u;k<MOVER_CLUSTERS&&held!=0u;k++){
  let c=firstTrailingBit(held);
  held^=1u<<c;
  let span=segmentBoxSpan(Q,end,moverLowBefore(c),moverHighBefore(c));
  if(span.x>0.0&&span.x<span.y&&span.y<1.0){return true;}
 }
 return false;
}`,
)
