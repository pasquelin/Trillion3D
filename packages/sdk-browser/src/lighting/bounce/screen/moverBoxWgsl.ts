import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { doubleAsSingle } from '../../../../../math/src/wgsl/f32.ts'
import { rayInverseDirection } from '../../../../../math/src/wgsl/geometry.ts'
import { wgslF32 } from '../../../../../math/src/wgsl/number.ts'
import { eyeAsSingle } from '../../../geometry/dag/tree/treeWalkWgsl.ts'
import { MOVER_FACE_WORDS, MOVER_FACES, spMoversList } from './moversWgsl.ts'

/** The share of a box's extent, and the least, by which a point on its faces stands outside it (`spMoverInside`): the ground under a car is
 *  not in the car. */
const MOVER_INSET = 0.01,
  MOVER_INSET_LEAST = 0.002
/** The share of where a ray leaves a box by which its hit may lie outside the box's span and still be the mover's (`spMoverHolds`): the
 *  ray starts a bias off the probe's point, the box was grown past its rounding. */
const MOVER_SLACK = 0.05

/**
 * THE MOVERS' BOXES AS THE SCREEN PROBES SEE THEM (#1598), over the list at `binding` (`spMoversList`): the world box of a cluster taken to the
 * probes' frame (`spMoverBox`, by `spMoverShift`: the eye in single precision, as the culling's boxes are, less the eye the probes' points are
 * kept from, `view.display.yzw`), whether a probe's point stands inside one (`spMoverInside`: its faces inset by a hundredth of its extent and
 * two millimetres — a point of the mover itself, or a still one its box holds besides, whose light the box cannot tell), where a ray from a
 * point enters and leaves it and by which face (`spBoxEntry`: the axis whose slab it enters last, twice, plus one where it goes down that
 * axis — face 0 is the low x face a ray going up x enters by), whether a hit at a distance is within that span (`spMoverHolds`), and how far a
 * point stands from it (`spMoverDistance`). The closed forms of the box and the direction: nothing in them is drawn.
 */
export const spMoverBoxes = (binding: number) =>
  wgslBlock(
    `spMoverBoxes(${binding})`,
    [spMoversList(binding), doubleAsSingle, rayInverseDirection],
    `${wgslConsts({ MOVER_FACES, MOVER_FACE_WORDS })}
const SP_MOVER_INSET:f32=${wgslF32(MOVER_INSET)};
const SP_MOVER_INSET_LEAST:f32=${wgslF32(MOVER_INSET_LEAST)};
const SP_MOVER_SLACK:f32=${wgslF32(MOVER_SLACK)};
struct SpBox{low:vec3f,high:vec3f,}
fn spMoverShift()->vec3f{return view.display.yzw-${eyeAsSingle('sp.eyeXY', 'sp.eyeZ.xy')};}
fn spMoverBox(c:u32,shift:vec3f)->SpBox{return SpBox(spMoverLow(c)+shift,spMoverHigh(c)+shift);}
fn spMoverInside(b:SpBox,P:vec3f)->bool{
 let inset=(b.high-b.low)*SP_MOVER_INSET+vec3f(SP_MOVER_INSET_LEAST);
 return all(P>b.low+inset)&&all(P<b.high-inset);
}
fn spBoxEntry(b:SpBox,P:vec3f,d:vec3f)->vec3f{
 let inverse=rayInverseDirection(d);
 let first=(b.low-P)*inverse;
 let second=(b.high-P)*inverse;
 let near=min(first,second);
 let far=max(first,second);
 var axis=0u;
 if(near.y>near.x){axis=1u;}
 if(near.z>near[axis]){axis=2u;}
 let face=axis*2u+select(1u,0u,d[axis]>0.0);
 return vec3f(max(near[axis],0.0),min(min(far.x,far.y),far.z),f32(face));
}
fn spMoverHolds(span:vec3f,distance:f32)->bool{
 let slack=SP_MOVER_SLACK*span.y+SP_MOVER_INSET_LEAST;
 return span.x<=span.y&&distance>=span.x-slack&&distance<=span.y+slack;
}
fn spMoverDistance(b:SpBox,P:vec3f)->f32{return length(max(max(b.low-P,P-b.high),vec3f(0.0)));}`,
  )
