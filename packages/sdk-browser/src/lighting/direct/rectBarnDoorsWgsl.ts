import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'

/**
 * A RECTANGLE'S BARN DOORS (`SceneLight.barnDoorAngle`, `barnDoorLength`): four flaps hinged on its edges, opened at an angle from its normal.
 * A point sees, along each of the face's axes, the part of the face no door stands between it and (`rectBarnDoors`): the rectangle it is lit
 * by, and the one a sampled ray aims at. Each axis is shaded by its two doors alone, as if they were as wide as the face is long.
 */
export const RECT_BARN_DOORS_WGSL = wgslBlock(
  'RECT_BARN_DOORS_WGSL',
  [],
  `
/** The span of one axis of a rectangle's face the barn doors leave a point, the face's half side \`e\` along it: the point at \`s\` along
 *  the axis and \`sz\` in front of the face, the doors' tips \`h\` in front of it and \`d\` out past its edges. Between the doors and
 *  below their tips the point sees the whole axis, outside them none; above them, each door hides what lies past the line from the point
 *  through its tip. An empty span is one of no width. */
fn barnDoorSpan(s:f32,e:f32,sz:f32,h:f32,d:f32)->vec2f{
 var span=vec2f(-e,e);
 if(sz<=h){
  if(abs(s)*h>e*h+sz*d){span=vec2f(e);}
 }else{
  let k=1.0/(sz-h);
  span=vec2f(max(-e,-((e+d)*sz+s*h)*k),min(e,((e+d)*sz-s*h)*k));
 }
 return vec2f(span.x,max(span.y,span.x));
}
/** The part of a rectangle's face (centre at \`o\` from the point, emitting along \`n\`, half axes \`U\` and \`W\`) its barn doors leave the
 *  point, the doors \`doors.y\` metres long at \`doors.x\` the cosine of their angle from \`n\`: from (x, y) to (z, w), in shares of the half
 *  axes, -1 to 1. Each axis is shaded by its two doors alone. */
fn rectBarnDoors(o:vec3f,n:vec3f,U:vec3f,W:vec3f,doors:vec2f)->vec4f{
 let a=length(U);let b=length(W);
 let sz=-dot(o,n);
 let h=doors.y*doors.x;let d=doors.y*sqrt(max(1.0-doors.x*doors.x,0.0));
 let x=barnDoorSpan(-dot(o,U)/a,a,sz,h,d)/a;
 let y=barnDoorSpan(-dot(o,W)/b,b,sz,h,d)/b;
 return vec4f(x.x,y.x,x.y,y.y);
}
/** The part of the face a sampled ray aims at from the point, in metres along the half axes \`U\` and \`W\`: the offset of its centre from the
 *  face's (x, y) and its half sides (z, w); the whole face where the doors shade nothing (\`doors.x\` 0), half sides of no length where they
 *  hide it all. */
fn rectShownSpan(o:vec3f,n:vec3f,U:vec3f,W:vec3f,doors:vec2f)->vec4f{
 let a=length(U);let b=length(W);
 if(!(doors.x>0.0)){return vec4f(0.0,0.0,a,b);}
 let s=rectBarnDoors(o,n,U,W,doors);
 return vec4f(0.5*(s.x+s.z)*a,0.5*(s.y+s.w)*b,0.5*(s.z-s.x)*a,0.5*(s.w-s.y)*b);
}`,
)
