import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { hizDepthWgsl } from '../../visibility/hiz/gpu/pyramidTexture.ts'
import { REFLECTION_DEPTH_BINDING, REFLECTION_GROUP } from '../../lighting/rays/view/viewLayout.ts'
import { WATER_RAY_WGSL } from './waterRayWgsl.ts'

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
 var level=clamp(i32(firstLeadingBit(u32(max(across.x,across.y))))+1,1,top);
 // A level finer where the way crosses no more of its cells.
 level=select(level,level-1,level>1&&all(abs(floor(end/exp2(f32(level-1)))-floor(start/exp2(f32(level-1))))<=vec2f(1.0)));
 let cell=1.0/exp2(f32(level));
 let a=vec2i(floor(start*cell));
 let b=vec2i(floor(end*cell));
 var z=max(hizCellNearest(a,level),hizCellNearest(b,level));
 if(all(a!=b)){z=max(z,max(hizCellNearest(vec2i(a.x,b.y),level),hizCellNearest(vec2i(b.x,a.y),level)));}
 // Held inside the view, the ray leans back toward the eye's own, ever more along the way: no place of it is deeper than by one or the other.
 let deeper=max(dot(water.depthRow.xyz,ray.toward),dot(water.depthRow.xyz,aim.toward));
 return saturate((waterLinearDepth(end,e.size,z)-e.depth-along*deeper)/max((to-along)*deeper,1e-6));
}
`

/** The look at the depth pyramid a long way starts by: the ray goes on at once as far as nothing can stand before it. */
const WATER_LOOK_TEXT = `   if(!looked&&count>${LOOK_LEAST}.0){
    looked=true;
    along=mix(along,to,waterClear(e,ray,along,(e.uv+place)*e.size,to,waterWay(e,ray,to)));
    place=waterHeld(e.uv,waterBend(ray,along));
    sight=along;
    count=clamp(ceil(length((aim-place)*e.size)/stride),1.0,f32(left));
   }
`

/** How many reads tell what the ray met from what it passed behind, and how many times the depth gone since the last place it may lie behind for it to
 *  be in doubt: farther behind, it was passed. */
const EDGE_READS = 4
const EDGE_NEAR = 2

const WATER_ROOM_TEXT = `// How far behind the ray, \`along\` metres on, all four texels about it lie, below zero how far before it, beyond the reach of an edge
// (\`waterMet\`), the places \`step\` metres apart. Zero where the ray may meet one of them, or one shows no bed: the place is then read whole.
fn waterRoom(e:WaterEye,ray:WaterRay,along:f32,step:f32)->f32{
 let way=waterWay(e,ray,along);
 let d4=waterDepths(e.uv+way.offset);
 let nearest=min(min(d4.x,d4.y),min(d4.z,d4.w))-way.depth;
 let farthest=max(max(d4.x,d4.y),max(d4.z,d4.w));
 let near=WATER_NEAR*(way.depth-way.surface);
 let behind=select(0.0,nearest,nearest>near&&farthest<WATER_NO_BED);
 return select(behind,farthest-way.depth,farthest-way.depth<-${EDGE_NEAR}.0*max(step*dot(water.depthRow.xyz,way.toward),near));
}
`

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
  if(gap>=0.0){shown=WaterMet(read,way.offset,way.toward);beyond=at;behind=gap;}else{before=at;}
  if(abs(gap)<=WATER_NEAR*(way.depth-way.surface)){return WaterMet(read,way.offset,way.toward);}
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
 let stride=e.size.y*water.refraction.x;
 // The last place read, metres of the ray on, the last one in its sight, how far behind it the scene lies there, and the first one out of it since.
 var along=0.0;
 var sight=0.0;
 var before=own.depth-e.depth;
 var lost=0.0;
 var hidden=false;
 // One edge is judged at the most: the reads stay bounded behind however many thin things.
 var judged=false;
${pyramid ? ' var looked=false;\n' : ''} var to=before/e.straight;
 // The places left up to \`to\`, how far apart they lie, and what \`ready\` of the next ones showed, read together (\`waterRoom\`).
 var count=1.0;
 var step=to;
 var ready=0u;
 var rooms=vec4f(0.0);
 for(var left=u32(water.refraction.y);left>0u;left--){
  if(ready>0u){ready--;rooms=vec4f(rooms.yzw,0.0);count-=1.0;}
  if(ready==0u){
   to=max(to,along);
   let aim=waterHeld(e.uv,waterBend(ray,to));
   ${pyramid ? 'var' : 'let'} place=waterHeld(e.uv,waterBend(ray,along));
   count=clamp(ceil(length((aim-place)*e.size)/stride),1.0,f32(left));
${pyramid ? WATER_LOOK_TEXT : ''}   step=(to-along)/count;
   // Four places at once, no read waits for another.
   if(count>4.0&&water.modes.y==0u){
    ready=4u;
    rooms=vec4f(waterRoom(e,ray,along+step,step),waterRoom(e,ray,along+2.0*step,step),waterRoom(e,ray,along+3.0*step,step),waterRoom(e,ray,along+4.0*step,step));
   }
  }
  let next=select(to,along+step,count>1.0);
  if(ready>0u&&rooms.x!=0.0){
   if(rooms.x>0.0){sight=next;before=rooms.x;}else if(!hidden){lost=next;}
   hidden=rooms.x<0.0;
   along=next;
   continue;
  }
  // The whole read of a place of the four is one more of the way's, but for those the others and the end want.
  if(ready>0u){left=max(left-1u,ready+1u);}
  let way=waterWay(e,ray,next);
  let read=waterBehind(e.uv+way.offset,way.surface,e.slope);
  let past=way.depth-read.depth;
  let near=WATER_NEAR*(way.depth-way.surface);
  let none=!any(read.weights!=vec4f(0.0));
  let thick=max((next-along)*dot(water.depthRow.xyz,way.toward),near);
  if(judged&&!none&&!hidden&&past>near&&past<=thick){return WaterMet(read,way.offset,way.toward);}
  if(!judged&&!none&&!hidden&&past>near&&past<=${EDGE_NEAR}.0*thick){
   judged=true;
   let edge=waterEdge(e,ray,WaterMet(read,way.offset,way.toward),vec2f(along,next),mix(sight,next,before/(before+past)),past);
   if(waterShows(edge)){return edge;}
  }
  let out=none||past>near;
  if(out&&!hidden){lost=next;}
  hidden=out;
  if(hidden){
   if(count<=1.0){return waterBeside(e,ray,way,sight,lost,thick);}
  }else{
   sight=next;
   // Past the end of the bed there is no depth to aim by: the ray goes on as far as it was going, and shows what lies there.
   if(read.depth>=WATER_NO_BED){if(count<=1.0){return WaterMet(read,way.offset,way.toward);}}
   else{
    if(past>=-near){return WaterMet(read,way.offset,way.toward);}
    before=-past;
    to=max(next,(read.depth-way.surface)*way.reach);
   }
  }
  along=next;
 }
 return waterAt(e,ray,sight);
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
 * A way of more than four places still reads its next four at once (`waterRoom`), the nearest or the farthest of the depths about each against the
 * ray: the card waits for the four together, not for one after the other. Those the ray surely passes are gone by; the others are read whole, in their order.
 * Where the image shows nothing (`WATER_NO_BED`) there is no depth to aim by: the ray goes on to the place it was aimed at and no farther.
 * What stands above the water is told by the depth of the level surface at the place read (`WaterWay.surface`), not at the pixel: an
 * object farther than the pixel, but nearer than the water behind it, is out of the water and is never shown through it.
 * Where the way ends out of sight, the bed beside stands for it, else the bed back along the way (`waterBeside`). Every place is held inside the view (`waterHeld`).
 */
export const WATER_WAY_WGSL = (pyramid: boolean) =>
  wgslBlock(
    `WATER_WAY_WGSL(${pyramid})`,
    pyramid
      ? [WATER_RAY_WGSL, hizDepthWgsl(REFLECTION_GROUP, REFLECTION_DEPTH_BINDING)]
      : [WATER_RAY_WGSL],
    `${pyramid ? WATER_CLEAR_TEXT : ''}${WATER_ROOM_TEXT}${WATER_EDGE_TEXT}${waterMetText(pyramid)}`,
  )
