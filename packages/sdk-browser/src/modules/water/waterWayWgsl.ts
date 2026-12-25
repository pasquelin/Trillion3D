import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { hizDepthWgsl } from '../../visibility/hiz/gpu/pyramidTexture.ts'
import { REFLECTION_DEPTH_BINDING, REFLECTION_GROUP } from '../../lighting/rays/view/viewLayout.ts'
import { WATER_COMMON_WGSL } from './waterCommonWgsl.ts'

/** The fewest places of a way that make a look at the pyramid worth it: a look takes two cells of it on the mean. */
const LOOK_LEAST = 3

const WATER_CLEAR_TEXT = `// The share of the way from \`along\`, at \`start\`, to \`to\`, at \`end\` (both in pixels), over which the ray lies before the nearest thing the image
// shows about it: the depth pyramid's cells the way crosses, one to four of the first level whose cells are wider than it. No share of it where
// the pyramid holds the see-through surfaces too, the water among them, or where the way crosses the pixels hair strands may have
// drawn after it was built (\`water.strands\`).
fn waterClear(e:WaterEye,ray:WaterRay,along:f32,start:vec2f,to:f32,aim:WaterWay)->f32{
 let top=hizLevelCount()-1;
 if(top<1||hizLevels.count.y!=0u){return 0.0;}
 let end=(e.uv+aim.offset)*e.size;
 if(all(min(start,end)<=water.strands.zw)&&all(max(start,end)>=water.strands.xy)){return 0.0;}
 let across=abs(end-start);
 let level=clamp(i32(firstLeadingBit(u32(max(across.x,across.y))))+1,1,top);
 let a=vec2i(floor(start/exp2(f32(level))));
 let b=vec2i(floor(end/exp2(f32(level))));
 var z=hizCellNearest(a,level);
 if(any(a!=b)){z=max(z,hizCellNearest(b,level));}
 if(all(a!=b)){z=max(z,max(hizCellNearest(vec2i(a.x,b.y),level),hizCellNearest(vec2i(b.x,a.y),level)));}
 // Held inside the view, the ray leans back toward the eye's own, ever more along the way: no place of it is deeper than by one or the other.
 let deeper=max(dot(water.depthRow.xyz,ray.toward),dot(water.depthRow.xyz,aim.toward));
 return saturate((waterLinearDepth(end,e.size,z)-e.depth-along*deeper)/max((to-along)*deeper,1e-6));
}
`

const WATER_WALK_TEXT = `// The least part of a ray that goes along the view: one nearly across it would have a path without end.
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
// What a ray is shown, where from the pixel, the way to it, and, for the bed beside what hides the one aimed at, the way across the image, a
// pixel long, it was looked for along: none else.
struct WaterMet{behind:WaterBehind,offset:vec2f,toward:vec3f,beside:vec2f,}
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
fn waterShows(met:WaterMet)->bool{return any(met.behind.weights!=vec4f(0.0));}
// What the image shows at \`offset\` from the pixel to a ray \`depth\` deep there, gone by \`toward\`, its weights all zero where it is out of the
// ray's sight: above the water, whose level surface lies \`surface\` deep there, or nearer than the ray by more than \`thick\`.
fn waterSeen(e:WaterEye,offset:vec2f,surface:f32,depth:f32,toward:vec3f,thick:f32)->WaterMet{
 let held=clamp(e.uv+offset,water.bounds.xy,water.bounds.zw)-e.uv;
 var read=waterBehind(e.uv+held,surface,e.slope);
 if(read.depth<depth-thick){read.weights=vec4f(0.0);}
 return WaterMet(read,held,toward,vec2f(0.0));
}
// The same at the share \`share\` of the way \`way\` across the image.
fn waterSeenOn(e:WaterEye,way:WaterWay,share:f32,thick:f32)->WaterMet{
 return waterSeen(e,way.offset*share,mix(e.depth,way.surface,share),mix(e.depth,way.depth,share),mix(-e.V,way.toward,max(share,0.0)),thick);
}
// The bed beside what hides the end of the way \`way\`, on the side where it shows nearest that end, to half a pixel. Both sides are looked at,
// across the way, at the depth aimed at, \`reach\` pixels away at the most. No weights where neither shows. Two reads, eight at the most.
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
// The read where the way \`way\` ends out of the ray's sight. The bed there is hidden: another place of it stands for it.
// First the bed beside what hides it (\`waterAside\`), no farther than the way back along the ray would read, nor than \`WATER_ASIDE\`.
// Else the last place before what hides it, between \`sight\`, the last one in sight, and \`hidden\`, the first out of it since.
// From that place the read goes back over the bed by half of what is left. Where that is hidden too: what was met before.
fn waterBeside(e:WaterEye,own:WaterMet,way:WaterWay,sight:vec2f,hidden:vec2f,thick:f32)->WaterMet{
 let whole=max(dot(way.offset,way.offset),1e-20);
 var free=saturate(dot(sight,way.offset)/whole);
 let end=max(free,saturate(dot(hidden,way.offset)/whole));
 let back=1.5*(1.0-free)*length(way.offset*e.size);
 let reach=min(back,WATER_ASIDE*e.size.y);
 if(reach>0.5){
  var aside=waterAside(e,way,reach);
  if(waterShows(aside)){
   let aimed=way.offset*e.size;
   aside.beside=vec2f(-aimed.y,aimed.x)/max(length(aimed),1e-6);
   return aside;
  }
 }
 var met=own;
 var stride=0.5*(end-free);
 for(var left=5;left>0;left--){
  let seen=waterSeenOn(e,way,free+stride,thick);
  if(waterShows(seen)){met=seen;free+=stride;}
  stride*=0.5;
 }
 let over=waterSeenOn(e,way,1.5*free-0.5,thick);
 if(waterShows(over)){return over;}
 return met;
}
`

/** The look at the depth pyramid a long way starts by: the ray goes on at once as far as nothing can stand before it. */
const WATER_LOOK_TEXT = `  if(!looked&&count>${LOOK_LEAST}.0){
   looked=true;
   let clear=waterClear(e,ray,along,(e.uv+place)*e.size,to,waterWay(e,ray,to));
   along=mix(along,to,clear);
   place=waterHeld(e.uv,waterBend(ray,along));
   sight=place;
   count=clamp(ceil(length((aim-place)*e.size)/stride),1.0,f32(left));
  }
`

/** How many reads tell what the ray met from what it passed behind, and how many times the depth gone since the last place it may lie behind for it to
 *  be in doubt: farther behind, it was passed. */
const EDGE_READS = 4
const EDGE_NEAR = 2

const WATER_EDGE_TEXT = `// The ray, before all it was shown \`span.x\` metres on, lies \`past\` behind what \`met\` shows \`span.y\` metres on. Met on the way: that thing, where the ray
// meets it. Passed behind, beyond its edge: no weights. The way between is halved until the two are told apart, first at \`first\`, where a level bed is met.
fn waterEdge(e:WaterEye,ray:WaterRay,met:WaterMet,span:vec2f,first:f32,past:f32)->WaterMet{
 var before=span.x;
 var beyond=span.y;
 var behind=past;
 var shown=met;
 var at=max(before,first);
 for(var left=${EDGE_READS};left>0;left--){
  let way=waterWay(e,ray,at);
  let read=waterBehind(e.uv+way.offset,way.surface,e.slope);
  if(!any(read.weights!=vec4f(0.0))){break;}
  let gap=way.depth-read.depth;
  if(gap>=0.0){shown=WaterMet(read,way.offset,way.toward,vec2f(0.0));beyond=at;behind=gap;}else{before=at;}
  if(abs(gap)<=WATER_NEAR*(way.depth-way.surface)){return WaterMet(read,way.offset,way.toward,vec2f(0.0));}
  at=0.5*(before+beyond);
 }
 if(behind>(beyond-before)*dot(water.depthRow.xyz,shown.toward)+WATER_NEAR*beyond){shown.behind.weights=vec4f(0.0);}
 return shown;
}
`

const waterMetText = (
  pyramid: boolean,
) => `// Where the ray \`bent\` meets the scene, \`own\` what the pixel itself shows, which lies deeper than the surface.
fn waterMet(e:WaterEye,bent:vec3f,own:WaterBehind)->WaterMet{
 let ray=waterRay(e,bent);
 let still=WaterMet(own,vec2f(0.0),-e.V,vec2f(0.0));
 var met=still;
 var along=0.0;
 var place=vec2f(0.0);
 var before=own.depth-e.depth;
 var last=0.0;
 let stride=e.size.y*water.refraction.x;
 // The last place in the ray's sight, and the first out of it since.
 var sight=vec2f(0.0);
 var lost=vec2f(0.0);
${pyramid ? ' var looked=false;\n' : ''} var hidden=false;
 // One edge is judged at the most: the reads stay bounded behind however many thin things.
 var judged=false;
 var to=before/e.straight;
 for(var left=u32(water.refraction.y);left>0u;left--){
  let aim=waterHeld(e.uv,waterBend(ray,to));
  ${pyramid ? 'var' : 'let'} count=clamp(ceil(length((aim-place)*e.size)/stride),1.0,f32(left));
${pyramid ? WATER_LOOK_TEXT : ''}  let next=select(to,along+(to-along)/count,count>1.0);
  let way=waterWay(e,ray,next);
  let read=waterBehind(e.uv+way.offset,way.surface,e.slope);
  let past=way.depth-read.depth;
  let near=WATER_NEAR*(way.depth-way.surface);
  let none=!any(read.weights!=vec4f(0.0));
  let thick=max((next-along)*dot(water.depthRow.xyz,way.toward),near);
  if(judged&&!none&&!hidden&&past>near&&past<=thick){return WaterMet(read,way.offset,way.toward,vec2f(0.0));}
  if(!judged&&!none&&!hidden&&past>near&&past<=${EDGE_NEAR}.0*thick){
   judged=true;
   let edge=waterEdge(e,ray,WaterMet(read,way.offset,way.toward,vec2f(0.0)),vec2f(along,next),mix(last,next,before/(before+past)),past);
   if(waterShows(edge)){return edge;}
  }
  let out=none||past>near;
  if(out&&!hidden){lost=way.offset;}
  hidden=out;
  if(hidden){
   if(count<=1.0){return waterBeside(e,met,way,sight,lost,thick);}
  }else{
   sight=way.offset;
   met=WaterMet(read,way.offset,way.toward,vec2f(0.0));
   // Past the end of the bed there is no depth to aim by: the ray goes on as far as it was going, and shows what lies there.
   if(read.depth>=WATER_NO_BED){if(count<=1.0){return met;}}
   else{
    if(past>=-near){return met;}
    before=-past;
    last=next;
    to=max(next,(read.depth-way.surface)*way.reach);
   }
  }
  along=next;
  place=way.offset;
 }
 return met;
}
`

/**
 * WHERE THE BENT RAY MEETS WHAT LIES UNDER THE WATER (`waterMet`), found on the copy of the scene's depth.
 *
 * The ray leaves the surface at the pixel's point and is followed under it, place after place of the image (`waterWay`), at most
 * `thinWaterRefractionReads` of them, `thinWaterRefractionStride` apart where that many allow it (`WaterParams.refraction`). It first aims at a level bed as deep as
 * the pixel's own read, then as deep as each place it reads: over a level bed, a shift of a stride at most takes one read.
 * A place answers in one of three ways:
 *  - what it shows lies farther than the ray, which goes on;
 *  - what it shows lies just before the ray: it was met since the last place, or passed behind close to its edge. A few more reads
 *    tell which, and where (`waterEdge`): taken as met at once, a pixel of it stood alone beside its edge. An object standing in
 *    the water is so shown once, bent from the surface on. One read as far as the bed drew it twice: its own pixels found it near and
 *    left it in place, those beside it found the bed deep and read the object from afar;
 *  - what it shows is out of the ray's sight, an object the ray passes well behind or one above the water: the ray goes on past it.
 * With `pyramid` (a device that grants the forward programs the depth pyramid, `grantsTranslucentReflection`), a way of more than
 * `LOOK_LEAST` places first looks at the pyramid's nearest depths about it (`waterClear`): the ray goes at once as far as nothing can stand
 * before it. The pyramid holds the opaque scene of this image, no water, and is no nearer than what it bounds: no object is lost by it.
 * Where the image shows nothing (`WATER_NO_BED`) there is no depth to aim by: the ray goes on to the place it was aimed at and no farther.
 * What stands above the water is told by the depth of the level surface at the place read (`WaterWay.surface`), not at the pixel: an
 * object farther than the pixel, but nearer than the water behind it, is out of the water and is never shown through it.
 * Where the way ends out of sight, the bed beside stands for it, else the bed back along the way (`waterBeside`). Every place is held inside the view (`waterHeld`).
 */
export const WATER_WAY_WGSL = (pyramid: boolean) =>
  wgslBlock(
    `WATER_WAY_WGSL(${pyramid})`,
    pyramid
      ? [WATER_COMMON_WGSL, hizDepthWgsl(REFLECTION_GROUP, REFLECTION_DEPTH_BINDING)]
      : [WATER_COMMON_WGSL],
    `${WATER_WALK_TEXT}${pyramid ? WATER_CLEAR_TEXT : ''}${WATER_EDGE_TEXT}${waterMetText(pyramid)}`,
  )
