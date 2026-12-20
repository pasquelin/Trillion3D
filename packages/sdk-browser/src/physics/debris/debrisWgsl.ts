/**
 * The pass that places flying debris where the frame draws them: each body's world, from the records
 * the GPU driver steps, into the composition's parents (`../../placement/compose/gpuComposeWgsl.ts`),
 * which move the row drawn under it as any parent does. A body is drawn at the fraction `t` of a step
 * between its previous pose and its pose, as Jolt's are (`../drawnPoses.ts`): its place on the line
 * between the two, its turn on the arc. The place is exact: whole metres of the origin, as doubles,
 * plus the record's.
 */
import { MATRIX_VALUES } from '../../../../math/src/batch/strides.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { dAdd } from '../../../../math/src/wgsl/double.ts'
import { fromF32 } from '../../../../math/src/wgsl/f32.ts'
import { quaternionRows } from '../../../../math/src/wgsl/quaternion.ts'
import {
  DEBRIS_AT,
  DEBRIS_BODY_FLOATS,
} from '../../../../physics-jolt-wasm/drivers/debris-gpu/index.ts'

/** The threads of one workgroup of the pass. */
export const DEBRIS_PLACE_THREADS = 64

/** The bytes of the pass's parameters: the bodies drawn, the fraction, then the origin's three
 *  doubles, one a `vec4u`. */
export const DEBRIS_PLACE_PARAMS = 64

/** The turn at `t` of the way from `a` to `b`, the shorter way round; a line where the arc is so short
 *  that a single's sine no longer tells it from one. */
const ARC_WGSL = wgslBlock(
  'ARC_WGSL',
  [],
  `fn turnAt(a:vec4f,b:vec4f,t:f32)->vec4f{
 let side=dot(a,b);
 let to=select(b,-b,side<0.0);
 let near=min(abs(side),1.0);
 if(near>0.9999){return normalize(mix(a,to,t));}
 let angle=acos(near);
 return normalize(sin((1.0-t)*angle)*a+sin(t*angle)*to);
}`,
)

export const DEBRIS_PLACE_WGSL = wgslProgram(
  `struct Placing{count:u32,t:f32,pad0:u32,pad1:u32,origin:array<vec4u,3>,}
@group(0) @binding(0) var<uniform> placing:Placing;
@group(0) @binding(1) var<storage,read> records:array<f32>;
@group(0) @binding(2) var<storage,read> flying:array<vec2u>;
@group(0) @binding(3) var<storage,read_write> parents:array<vec2u>;
fn three(at:u32)->vec3f{return vec3f(records[at],records[at+1u],records[at+2u]);}
fn four(at:u32)->vec4f{return vec4f(three(at),records[at+3u]);}
fn wide(value:f32)->vec2u{return fromF32(bitcast<u32>(value));}
@compute @workgroup_size(${DEBRIS_PLACE_THREADS}) fn placeDebris(@builtin(global_invocation_id) id:vec3u){
 if(id.x>=placing.count){return;}
 let one=flying[id.x];
 let record=one.x*${DEBRIS_BODY_FLOATS}u;
 let into=one.y*${MATRIX_VALUES}u;
 let place=mix(three(record+${DEBRIS_AT.previousPosition}u),three(record+${DEBRIS_AT.position}u),placing.t);
 let rows=quaternionRows(turnAt(four(record+${DEBRIS_AT.previousRotation}u),four(record+${DEBRIS_AT.rotation}u),placing.t));
 for(var column=0u;column<3u;column++){
  for(var row=0u;row<3u;row++){parents[into+4u*column+row]=wide(rows[row][column]);}
  parents[into+4u*column+3u]=wide(0.0);
  parents[into+12u+column]=dAdd(placing.origin[column].xy,wide(place[column]));
 }
 parents[into+15u]=wide(1.0);
}`,
  [ARC_WGSL, quaternionRows, fromF32, dAdd],
)
