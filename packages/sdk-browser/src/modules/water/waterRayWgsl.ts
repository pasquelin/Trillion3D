import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { WATER_COMMON_WGSL } from './waterCommonWgsl.ts'

/**
 * THE BENT RAY UNDER THE WATER, as the view shows it: its place in the image and its depth some metres on (`waterWay`), what the copy of the
 * scene shows there (`waterAt`), and what stands for the bed where an object hides the end of the way (`waterBeside`). `waterMet`
 * (`waterWayWgsl.ts`) follows it.
 */
export const WATER_RAY_WGSL = wgslBlock(
  'WATER_RAY_WGSL',
  [WATER_COMMON_WGSL],
  `// The least part of a ray that goes along the view: one nearly across it would have a path without end.
const WATER_SLANT=0.05;
// The depth from which nothing lies behind the water, in metres: under it by far is the least share a texel with no surface (\`WATER_FAR\`) weighs in a read.
const WATER_NO_BED=1e20;
// How near the ray what it met lies, a share of the depth under the surface.
const WATER_NEAR=0.01;
// How far beside what hides the bed it is looked for, a share of the view's height.
const WATER_ASIDE=24.0/1080.0;
// The pixel, its place in the view and the view's size; the surface's point, the way to the eye, its depth, the slope of it across the pixel,
// and the part of the eye's ray that goes along the view.
struct WaterEye{pixel:vec2f,uv:vec2f,size:vec2f,P:vec3f,V:vec3f,depth:f32,slope:f32,straight:f32,}
// The bent ray some metres on: its place from the pixel's, the way to it, its depth, the depth of the level surface at that place, and how far on
// the ray meets a level bed for each metre the bed's depth there passes that surface's.
struct WaterWay{offset:vec2f,toward:vec3f,depth:f32,surface:f32,reach:f32,}
struct WaterMet{behind:WaterBehind,offset:vec2f,toward:vec3f,}
// Where the bed beside what hides the one aimed at stands for it: the way across the image it was looked for along, a pixel long; else none.
var<private> waterAcross=vec2f(0.0);
// The bent ray \`r\` as far as the bed the eye's own ray meets a metre past the surface. No longer than the most slanted one under still water.
fn waterBentRay(V:vec3f,r:vec4f,ior:f32)->vec3f{return r.xyz*(V.y/max(-r.y,max(sqrt(max(0.0,1.0-1.0/(ior*ior))),1e-4)));}
// The bent ray \`toward\` as the view shows it from the pixel's point, a metre on: how far across, a fraction of the view, before the division
// by the clip coordinate w, and that w at the point and what a metre adds to it. Worked out once for all the places of the way.
struct WaterRay{toward:vec3f,across:vec2f,w:f32,gain:f32,}
fn waterRay(e:WaterEye,bent:vec3f)->WaterRay{
 let moved=uni.viewProj*vec4f(bent,0.0);
 return WaterRay(bent,(moved.xy-waterNdc(e.pixel,e.size)*moved.w)*vec2f(0.5,-0.5),dot(uni.clipW,vec4f(e.P,1.0)),moved.w);
}
// How far in the view, a fraction of it, the ray is \`along\` metres on.
fn waterBend(ray:WaterRay,along:f32)->vec2f{
 let w=ray.w+along*ray.gain;
 if(w<=0.0){return vec2f(0.0);}
 return ray.across*(along/w);
}
// \`offset\` held inside the view: whole up to half the room left toward the edge, then ever less, up to three quarters of it. The place read
// still moves on with the pixel, up to the edge.
fn waterHeld(uv:vec2f,offset:vec2f)->vec2f{
 let room=select(uv-water.bounds.xy,water.bounds.zw-uv,offset>vec2f(0.0));
 let share=min(abs(offset)/max(room,vec2f(1e-6)),vec2f(1e6));
 let over=max(share-0.5,vec2f(0.0))*4.0;
 return sign(offset)*room*(min(share,vec2f(0.5))+0.25*over/(1.0+over));
}
fn waterWay(e:WaterEye,ray:WaterRay,along:f32)->WaterWay{
 let offset=waterBend(ray,along);
 let held=waterHeld(e.uv,offset);
 // The way to what is read: between the eye's own ray and the bent one, by the share of the offset kept.
 let toward=mix(-e.V,ray.toward,max(dot(held,offset),0.0)/max(dot(offset,offset),1e-20));
 let depth=e.depth+along*dot(water.depthRow.xyz,toward);
 // The view's rays part from the eye, or run side by side in an orthographic view.
 if(water.eye.w==0.0){return WaterWay(held,toward,depth,depth-along*e.straight,1.0/e.straight);}
 let far=e.depth/e.straight;
 return WaterWay(held,toward,depth,depth*far/(along+far),(along+far)/max(depth,1e-6));
}
fn waterShows(met:WaterMet)->bool{return met.behind.found;}
// What the image shows at \`offset\` from the pixel to a ray \`depth\` deep there, gone by \`toward\`, found nothing where it is out of the
// ray's sight: above the water, whose level surface lies \`surface\` deep there, or nearer than the ray by more than \`thick\`.
fn waterSeen(e:WaterEye,offset:vec2f,surface:f32,depth:f32,toward:vec3f,thick:f32)->WaterMet{
 let held=clamp(e.uv+offset,water.bounds.xy,water.bounds.zw)-e.uv;
 var read=waterBehind(e.uv+held,surface,e.slope);
 if(read.depth<depth-thick){read.found=false;}
 return WaterMet(read,held,toward);
}
// The same at the share \`share\` of the way \`way\` across the image.
fn waterSeenOn(e:WaterEye,way:WaterWay,share:f32,thick:f32)->WaterMet{
 return waterSeen(e,way.offset*share,mix(e.depth,way.surface,share),mix(e.depth,way.depth,share),mix(-e.V,way.toward,max(share,0.0)),thick);
}
// The bed beside what hides the end of the way \`way\`, on the side where it shows nearest that end, to half a pixel. Both sides are looked at,
// across the way, at the depth aimed at, \`reach\` pixels away at the most. Nothing found where neither shows. Two reads, eight at the most.
fn waterAside(e:WaterEye,way:WaterWay,reach:f32)->WaterMet{
 // The bed lies about as deep as the depth aimed at, told by another place of it: nine tenths of that depth under the surface at the least.
 let thick=0.1*(way.depth-way.surface);
 let aimed=way.offset*e.size;
 let across=vec2f(-aimed.y,aimed.x)/(max(length(aimed),1e-6)*e.size);
 var met=waterSeen(e,way.offset+across*reach,way.surface,way.depth,way.toward,thick);
 let opposite=waterSeen(e,way.offset-across*reach,way.surface,way.depth,way.toward,thick);
 var side=1.0;
 var both=waterShows(met)&&waterShows(opposite);
 if(!waterShows(met)){met=opposite;side=-1.0;}
 if(!waterShows(met)){return met;}
 // Hidden \`near\` pixels away, in sight \`wide\` away: on the side \`side\`, or on both.
 var near=0.0;
 var wide=reach;
 // A hair under half a pixel: a gap of just that is halved once more, however it rounds.
 for(var left=6;left>0&&wide-near>0.499;left--){
  let place=0.5*(near+wide);
  let one=waterSeen(e,way.offset+across*(side*place),way.surface,way.depth,way.toward,thick);
  var shows=waterShows(one);
  if(shows){met=one;}
  if(both){
   let other=waterSeen(e,way.offset-across*place,way.surface,way.depth,way.toward,thick);
   left--;
   both=waterShows(other)==shows;
   if(!both&&!shows){met=other;side=-1.0;shows=true;}
  }
  if(shows){wide=place;}else{near=place;}
 }
 return met;
}
// What the image shows where the ray lies \`along\` metres on.
fn waterAt(e:WaterEye,ray:WaterRay,along:f32)->WaterMet{
 let way=waterWay(e,ray,along);
 return WaterMet(waterBehind(e.uv+way.offset,way.surface,e.slope),way.offset,way.toward);
}
// The read where the way \`way\` ends out of the ray's sight. The bed there is hidden: another place of it stands for it.
// First the bed beside what hides it (\`waterAside\`), no farther than the way back along the ray would read, nor than \`WATER_ASIDE\`.
// Else the last place before what hides it, between \`sight\`, the last one in sight, and \`hidden\`, the first out of it since.
// From that place the read goes back over the bed by half of what is left. Where that is hidden too: what was met before, nothing where nothing was.
fn waterBeside(e:WaterEye,ray:WaterRay,way:WaterWay,sight:f32,hidden:f32,thick:f32)->WaterMet{
 let whole=max(dot(way.offset,way.offset),1e-20);
 var free=saturate(dot(waterHeld(e.uv,waterBend(ray,sight)),way.offset)/whole);
 let end=max(free,saturate(dot(waterHeld(e.uv,waterBend(ray,hidden)),way.offset)/whole));
 let back=1.5*(1.0-free)*length(way.offset*e.size);
 let reach=min(back,WATER_ASIDE*e.size.y);
 if(reach>0.5){
  let aside=waterAside(e,way,reach);
  if(waterShows(aside)){
   let aimed=way.offset*e.size;
   waterAcross=vec2f(-aimed.y,aimed.x)/max(length(aimed),1e-6);
   return aside;
  }
 }
 var stride=0.5*(end-free);
 var met=WaterMet(WaterBehind(0.0,vec4f(0.0),false),vec2f(0.0),way.toward);
 for(var left=5;left>0;left--){
  let seen=waterSeenOn(e,way,free+stride,thick);
  if(waterShows(seen)){met=seen;free+=stride;}
  stride*=0.5;
 }
 let over=waterSeenOn(e,way,1.5*free-0.5,thick);
 if(waterShows(over)){return over;}
 return met;
}
`,
)
