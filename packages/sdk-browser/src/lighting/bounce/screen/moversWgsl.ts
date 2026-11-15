import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { doubleAsSingle } from '../../../../../math/src/wgsl/f32.ts'
import { rayBoxSpan, rayInverseDirection } from '../../../../../math/src/wgsl/geometry.ts'
import { eyeAsSingle } from '../../../geometry/dag/tree/treeWalkWgsl.ts'
import { MOVER_CLUSTERS, moverListRead } from '../../movers/moverListWgsl.ts'

/**
 * `spMoversReach(origin,d,end)`: where a ray of the screen probes from \`origin\` (from the eye, as the scene trace takes it) along \`d\`, which the
 * scene stage traces to \`end\` and the radiance cache answers past it, is to be traced to instead: past \`end\` to where it leaves the farthest
 * mover's cluster it crosses there (no further than the furthest a ray looks, \`spMaxTrace\`), the cache holding no mover; \`end\` where it crosses
 * none, and wherever the movers were not listed this image (\`SP_FLAG_MOVERS\`: no pose moved, a still world's rays the same). Its origin is taken
 * to the world in single precision from the eye, as the list's boxes are (\`eyeAsSingle\`). Cost, where the movers were listed: a word, then two
 * \`vec4u\` and a slab test a cluster held, \`MOVER_CLUSTERS\` at most. The list is the uniform at \`binding\` of group 0 (\`moverListRead\`, the
 * movers' list every reader shares, \`../../movers/moverList.ts\`); the program lists the scene trace (\`stParams\`) and the screen probes' common text.
 */
export const spMoversWgsl = (binding: number) =>
  wgslBlock(
    `spMovers(${binding})`,
    [moverListRead(binding), doubleAsSingle, rayInverseDirection, rayBoxSpan],
    `fn spMoversReach(origin:vec3f,d:vec3f,end:f32)->f32{
 if(!spFlag(SP_FLAG_MOVERS)){return end;}
 let start=${eyeAsSingle('stParams.eyeXY', 'stParams.eyeZ')}+origin;
 let inverse=rayInverseDirection(d);
 let most=spMaxTrace();
 var reached=end;
 var held=moverList.held.x;
 for(var k=0u;k<MOVER_CLUSTERS&&held!=0u;k++){
  let c=firstTrailingBit(held);
  held^=1u<<c;
  let span=rayBoxSpan(moverLow(c),moverHigh(c),start,inverse);
  if(span.x<=span.y&&span.y>end&&span.x<most){reached=max(reached,min(span.y,most));}
 }
 return reached;
}`,
  )
