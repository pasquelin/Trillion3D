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
// The pixel, its place in the view and the view's size; the surface's point, the way to the eye, its depth, the slope of it across the pixel,
// and the part of the eye's ray that goes along the view.
struct WaterEye{pixel:vec2f,uv:vec2f,size:vec2f,P:vec3f,V:vec3f,depth:f32,slope:f32,straight:f32,}
// The bent ray some metres on: its place from the pixel's, the way to it, its depth, the depth of the level surface at that place, and how far on
// the ray meets a level bed for each metre the bed's depth there passes that surface's.
struct WaterWay{offset:vec2f,toward:vec3f,depth:f32,surface:f32,reach:f32,}
struct WaterMet{behind:WaterBehind,offset:vec2f,toward:vec3f,}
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
// What the share \`share\` of the way \`way\` across the image shows, its weights all zero where it is out of the ray's sight: above the water,
// or nearer than the ray by more than \`thick\`.
fn waterSeen(e:WaterEye,way:WaterWay,share:f32,thick:f32)->WaterMet{
 let offset=clamp(e.uv+way.offset*share,water.bounds.xy,water.bounds.zw)-e.uv;
 var read=waterBehind(e.uv+offset,mix(e.depth,way.surface,share),e.slope);
 if(read.depth<mix(e.depth,way.depth,share)-thick){read.weights=vec4f(0.0);}
 return WaterMet(read,offset,mix(-e.V,way.toward,max(share,0.0)));
}
// The read where the way \`way\` ends out of the ray's sight: the last place before what hides it, then back over the bed by half of what
// is left. On the pixel's side of it the bed goes on up to it: no read can give the bed it hides. Where something hides that place too,
// the last one before the first, the pixel's own read \`own\` at the least.
fn waterBeside(e:WaterEye,own:WaterMet,way:WaterWay,thick:f32)->WaterMet{
 var met=own;
 var free=0.0;
 for(var stride=0.5;stride>0.005;stride*=0.5){
  let seen=waterSeen(e,way,free+stride,thick);
  if(any(seen.behind.weights!=vec4f(0.0))){met=seen;free+=stride;}
 }
 let back=waterSeen(e,way,1.5*free-0.5,thick);
 if(any(back.behind.weights!=vec4f(0.0))){return back;}
 return met;
}
`

const waterMetText = (
  pyramid: boolean,
) => `// Where the ray \`bent\` meets the scene, \`own\` what the pixel itself shows, which lies deeper than the surface.
fn waterMet(e:WaterEye,bent:vec3f,own:WaterBehind)->WaterMet{
 let ray=waterRay(e,bent);
 let still=WaterMet(own,vec2f(0.0),-e.V);
 var met=still;
 var along=0.0;
 var place=vec2f(0.0);
 var before=own.depth-e.depth;
 var last=0.0;
 let stride=e.size.y*water.refraction.x;
${pyramid ? ' var looked=false;\n' : ''} var hidden=false;
 var to=before/e.straight;
 for(var left=u32(water.refraction.y);left>0u;left--){
  let aim=waterHeld(e.uv,waterBend(ray,to));
  ${pyramid ? 'var' : 'let'} count=clamp(ceil(length((aim-place)*e.size)/stride),1.0,f32(left));
${
  pyramid
    ? `  if(!looked&&count>${LOOK_LEAST}.0){
   looked=true;
   let clear=waterClear(e,ray,along,(e.uv+place)*e.size,to,waterWay(e,ray,to));
   along=mix(along,to,clear);
   place=waterHeld(e.uv,waterBend(ray,along));
   count=clamp(ceil(length((aim-place)*e.size)/stride),1.0,f32(left));
  }
`
    : ''
}  let next=select(to,along+(to-along)/count,count>1.0);
  let way=waterWay(e,ray,next);
  let read=waterBehind(e.uv+way.offset,way.surface,e.slope);
  let past=way.depth-read.depth;
  let near=WATER_NEAR*(way.depth-way.surface);
  let thick=max((next-along)*dot(water.depthRow.xyz,way.toward),near);
  hidden=!any(read.weights!=vec4f(0.0))||past>select(thick,near,hidden);
  if(hidden){
   if(count<=1.0){return waterBeside(e,still,way,thick);}
  }else{
   met=WaterMet(read,way.offset,way.toward);
   // Past the end of the bed there is no depth to aim by: the ray goes on as far as it was going, and shows what lies there.
   if(read.depth>=WATER_NO_BED){if(count<=1.0){return met;}}
   else{
    if(abs(past)<=near){return met;}
    if(past>0.0){
     let finer=waterWay(e,ray,max(along,mix(last,next,before/(before+past))));
     let again=waterBehind(e.uv+finer.offset,finer.surface,e.slope);
     if(any(again.weights!=vec4f(0.0))&&abs(finer.depth-again.depth)<past){met=WaterMet(again,finer.offset,finer.toward);}
     return met;
    }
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
 *  - what it shows lies just before the ray: it was met since the last place, and one more read refines where. An object standing in
 *    the water is so shown once, bent from the surface on. One read as far as the bed drew it twice: its own pixels found it near and
 *    left it in place, those beside it found the bed deep and read the object from afar;
 *  - what it shows is out of the ray's sight, an object the ray passes well behind or one above the water: the ray goes on past it.
 * With `pyramid` (a device that grants the forward programs the depth pyramid, `grantsTranslucentReflection`), a way of more than
 * `LOOK_LEAST` places first looks at the pyramid's nearest depths about it (`waterClear`): the ray goes at once as far as nothing can stand
 * before it. The pyramid holds the opaque scene of this image, no water, and is no nearer than what it bounds: no object is lost by it.
 * Where the image shows nothing (`WATER_NO_BED`) there is no depth to aim by: the ray goes on to the place it was aimed at and no farther.
 * What stands above the water is told by the depth of the level surface at the place read (`WaterWay.surface`), not at the pixel: an
 * object farther than the pixel, but nearer than the water behind it, is out of the water and is never shown through it.
 * Where the way ends out of sight, the read turns back (`waterBeside`). Every place is held inside the view (`waterHeld`).
 */
export const WATER_WAY_WGSL = (pyramid: boolean) =>
  wgslBlock(
    `WATER_WAY_WGSL(${pyramid})`,
    pyramid
      ? [WATER_COMMON_WGSL, hizDepthWgsl(REFLECTION_GROUP, REFLECTION_DEPTH_BINDING)]
      : [WATER_COMMON_WGSL],
    `${WATER_WALK_TEXT}${pyramid ? WATER_CLEAR_TEXT : ''}${waterMetText(pyramid)}`,
  )
