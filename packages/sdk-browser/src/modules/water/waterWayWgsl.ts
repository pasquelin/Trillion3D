import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { hizDepthWgsl } from '../../visibility/hiz/gpu/pyramidTexture.ts'
import { REFLECTION_DEPTH_BINDING, REFLECTION_GROUP } from '../../lighting/rays/view/viewLayout.ts'
import { WATER_RAY_WGSL } from './waterRayWgsl.ts'

/** The strides of a way that make a look at the pyramid worth it: a look works as much as that many places gone by (`waterFree`). A way of more
 *  strides than it may still read is looked at too, however few they are: its places lie farther apart than a stride. */
const LOOK_LEAST = 8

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
const WATER_LOOK_TEXT = `  if(!looked&&strides>min(${LOOK_LEAST}.0,f32(left))){
   looked=true;
   let clear=waterClear(e,ray,along,(e.uv+place)*e.size,to,end);
   along=mix(along,to,clear);
   before*=1.0-clear;
   place=waterHeld(e.uv,waterBend(ray,along));
   sight=along;
   count=clamp(ceil(length((end.offset-place)*e.size)/stride),1.0,f32(left));
  }
`

/** The places a way starts by that the ray surely passes, gone by at once; `depths` are then those about the next one, where `known`. */
const WATER_SKIP_TEXT = `  // The places before the end the ray surely passes are gone by at once, where it is held nowhere up to there. What the mask
  // leaves out of the refraction is asked where the ray ends, as nothing is shown of a place gone by.
  var known=false;
  var depths=vec4f(0.0);
  if(count>1.0&&!hidden&&all(abs(end.offset-waterBend(ray,to))*e.size<vec2f(0.01))){
   // Two of the reads left are whole ones: a long way else stops where it was first aimed, whatever its end shows.
   let most=min(count-1.0,f32(left)-2.0);
   let free=waterFree(e,ray,along,step,most);
   known=free.count<most;
   depths=free.next;
   count-=free.count;
   if(free.count>0.0){
    along+=free.count*step;
    sight=along;
    before=free.room;
    left-=u32(free.count);
   }
  }
`

/** How many reads tell what the ray met from what it passed behind, and how many times the depth gone since the last place it may lie behind for it to
 *  be in doubt: farther behind, it was passed. */
const EDGE_READS = 4
const EDGE_NEAR = 2

const WATER_FREE_TEXT = `// The places of the way the ray surely passes before all four texels about them: how many, how far behind it the nearest of those of the last one lies,
// and the depths about the place after it.
struct WaterFree{count:f32,room:f32,next:vec4f,}
// Those from \`along\`, \`step\` metres apart, \`most\` at the most. The way there is held nowhere: its places lie on a line of the image and its depth goes evenly.
// A thing the ray could meet before the next place is aimed at: the place that shows it is not passed. The last place over a level bed lies a whole step
// before it, and is passed: hence the share of a step (\`WATER_FREE_STEP\`).
const WATER_FREE_STEP=0.75;
fn waterFree(e:WaterEye,ray:WaterRay,along:f32,step:f32,most:f32)->WaterFree{
 let start=waterGatherAt(e.uv);
 let across=ray.across*water.scene.xy*water.scene.zw;
 let deeper=dot(water.depthRow.xyz,ray.toward);
 let sunk=WATER_FREE_STEP*step*deeper;
 var free=WaterFree(0.0,0.0,vec4f(0.0));
 while(free.count<most){
  let at=along+(free.count+1.0)*step;
  free.next=min(textureGather(0,waterDepth,waterPoint,start+across*(at/(ray.w+at*ray.gain))),vec4f(WATER_FAR));
  let room=min(min(free.next.x,free.next.y),min(free.next.z,free.next.w))-e.depth-at*deeper;
  if(room<=sunk){break;}
  free.count+=1.0;
  free.room=room;
 }
 return free;
}
`

const WATER_EDGE_TEXT = `// The ray, before all it was shown \`span.x\` metres on, lies \`past\` behind what is shown \`span.y\` metres on. Met on the way: how many metres on the ray
// meets that thing. Passed behind, beyond its edge: below zero. The way between is halved until the two are told apart, first at \`first\`, where a level bed is met.
fn waterEdge(e:WaterEye,ray:WaterRay,span:vec2f,first:f32,past:f32)->f32{
 var before=span.x;
 var beyond=span.y;
 var behind=past;
 var at=max(before,first);
 for(var left=${EDGE_READS};left>0;left--){
  let way=waterWay(e,ray,at);
  let read=waterBehind(e.uv+way.offset,way.surface,e.slope);
  if(!read.found){break;}
  let gap=way.depth-read.depth;
  if(abs(gap)<=WATER_NEAR*(way.depth-way.surface)){return at;}
  if(gap>=0.0){beyond=at;behind=gap;}else{before=at;}
  at=0.5*(before+beyond);
 }
 let deeper=dot(water.depthRow.xyz,waterWay(e,ray,beyond).toward);
 return select(beyond,-1.0,behind>(beyond-before)*deeper+WATER_NEAR*beyond);
}
`

/** What the ray reads at last: where it met something, or what stands for a way that ended out of its sight. */
const WATER_END_TEXT = ` // The rare cases read here, once out of the loop: written inside it, every pixel of the water paid for them.
 if(missed){
  let beside=waterBeside(e,ray,waterWay(e,ray,to),sight,lost,thick);
  if(waterShows(beside)){return beside;}
 }
 return waterAt(e,ray,sight);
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
 var place=vec2f(0.0);
 var sight=0.0;
 var before=own.depth-e.depth;
 var lost=0.0;
 var hidden=false;
 // One edge is judged at the most: the reads stay bounded behind however many thin things.
 var judged=false;
 // The way ends out of the ray's sight, by more than \`thick\`.
 var missed=false;
 var thick=0.0;
${pyramid ? ' var looked=false;\n' : ''} // First as far as a bed as deep as the pixel's own: a ray cut short (\`waterBentRay\`) goes on up to twice its length.
 var to=before/e.straight*clamp(e.V.y/max(-bent.y,1e-4),1.0,2.0);
 for(var left=u32(water.refraction.y);left>0u;left--){
  let end=waterWay(e,ray,to);
  let strides=length((end.offset-place)*e.size)/stride;
  var count=clamp(ceil(strides),1.0,f32(left));
${pyramid ? WATER_LOOK_TEXT : ''}  let step=(to-along)/count;
${WATER_SKIP_TEXT}  let next=select(to,along+step,count>1.0);
  var way=end;
  if(count>1.0){way=waterWay(e,ray,next);}
  if(!known){depths=waterDepths(e.uv+way.offset);}
  let read=waterWeighed(depths,e.uv+way.offset,way.surface,e.slope);
  let past=way.depth-read.depth;
  let near=WATER_NEAR*(way.depth-way.surface);
  let none=!read.found;
  thick=max((next-along)*dot(water.depthRow.xyz,way.toward),near);
  if(judged&&!none&&!hidden&&past>near&&past<=thick){return WaterMet(read,way.offset,way.toward);}
  if(!judged&&!none&&!hidden&&past>near&&past<=${EDGE_NEAR}.0*thick){
   judged=true;
   let edge=waterEdge(e,ray,vec2f(along,next),mix(sight,next,before/(before+past)),past);
   if(edge>=0.0){sight=edge;break;}
  }
  let out=none||past>near;
  if(out&&!hidden){lost=next;}
  hidden=out;
  if(hidden){
   if(count<=1.0){missed=true;break;}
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
  place=way.offset;
 }
${WATER_END_TEXT}`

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
 * `LOOK_LEAST` strides, or than the places left to read, first looks at the pyramid's nearest depths about it (`waterClear`): the ray goes at once as far as nothing can stand
 * before it. The pyramid holds the opaque scene of this image, no water, and is no nearer than what it bounds: no object is lost by it.
 * Most places are gone by without a whole read (`waterFree`): on the image the way is a line, and a place whose four depths all lie behind the ray, by more than
 * most of what it sinks up to the next place, is passed whatever they weigh. Nearer, the ray is aimed at what the place shows, which a thin object needs to be met. A whole read, its surface's depth and its weights, is of the first place that is not so, and of the end alone.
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
    `${pyramid ? WATER_CLEAR_TEXT : ''}${WATER_FREE_TEXT}${WATER_EDGE_TEXT}${waterMetText(pyramid)}`,
  )
