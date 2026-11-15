import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { moverListRead } from '../movers/moverListWgsl.ts'
import { REFLECTION_TRACE_BINDINGS as B } from './trace/traceBindings.ts'
import { REFLECTION_GROUP, reflectionBindingsWgsl } from './viewLayout.ts'

/**
 * THE MOVERS' LIST AS THE REFLECTIONS READ IT (#1598), the uniform at `movers` of the trace's group 0 (`moverListRead`, `../movers/`): whether
 * it holds this image's movers (`reflectionMoversListed`, the view's fifth stillness bit, `ReflectionView.temporal.w`: a pose moved and the
 * list was made before the trace read it; else its words are another image's and none is read), and whether a point a ray met lies in the box
 * a placement that moved stands in now (`reflectionMoverHolds`): the light the ray took there is a mover's, whatever answered it — a still
 * surface the box holds besides is told so too, its history then kept only while its light stays told so.
 */
export const REFLECTION_MOVERS_WGSL = wgslBlock(
  'REFLECTION_MOVERS_WGSL',
  [moverListRead(B.movers), reflectionBindingsWgsl(REFLECTION_GROUP)],
  `fn reflectionMoversListed()->bool{return (reflectionView.temporal.w&16u)!=0u;}
fn reflectionMoverHolds(H:vec3f)->bool{
 if(!reflectionMoversListed()){return false;}
 let held=moverList.held.x;
 for(var c=0u;c<MOVER_CLUSTERS;c++){
  if((held&(1u<<c))!=0u&&all(H>=moverLow(c))&&all(H<=moverHigh(c))){return true;}
 }
 return false;
}`,
)
