import { wgslBlock, wgslFn, wgslVariants } from '../../../../math/src/wgsl/decl.ts'
import { ndcToPixel } from '../../../../math/src/wgsl/projection.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'

/** The march's reads of the scene's depth along a ray, evenly spaced to its reach. */
const CONTACT_STEPS = 8
/** How far a ray reaches, in rays' lengths, the march's and the wavefront's (`bendWgsl.ts`): a sixteenth past the ray, where its far
 *  end has faded to nothing. The far end fades over the eighth before it, as the mean of a last step dithered over that eighth falls
 *  (`contactFade`). */
export const CONTACT_REACH = 17 / 16
const CONTACT_FADE_RATE = 8
/** The margin a ray meets what it passes behind within, in steps' depth (`contactTolerance`): twice a step. */
const COMPARE_TOLERANCE_SCALE = 2
/** The halvings that find where a ray first goes behind the depth, at most: a step's span brought to a pixel (`contactRay`). */
const CONTACT_MAX_HALVINGS = 6
/** The places a ray goes behind the depth that the march weighs, at most: past them it meets nothing. */
const CONTACT_MAX_CROSSINGS = 2
/** The nearest a hit is told, in rays' lengths: a distance of 0 says none (`HIT_OCCLUSION`). */
const NEAREST_HIT = 1 / 16
/** The ray, in the screen's half heights at the pixel's depth, of a hair pixel under a light with no dynamic shadow and of a
 *  surface whose material asks (`ContactRays`). */
export const SCREEN_RAY = 0.2
/** Two depths are of one surface where they differ by no more than this share of the depth left to the far plane, the reference's
 *  edge threshold: what the march carries a surface across a pixel by, and tells a caster's edge by (the wavefront tells both by the
 *  plane its neighbours lie on, `bendWgsl.ts`). */
const SURFACE_EDGE = 0.02

/** The share of a hit's occlusion at fraction `t` of the ray: whole to fifteen sixteenths, none at the reach (`CONTACT_REACH`), the far
 *  end of either method's ray. */
export const contactFade = wgslFn(
  'contactFade',
  [],
  `fn contactFade(t:f32)->f32{return saturate((${wgslF32(CONTACT_REACH)}-t)*${wgslF32(CONTACT_FADE_RATE)});}`,
)

/**
 * WHAT THE RAYS OF A PIXEL SHARE, AND THE MARCH OF ONE: the pixel's clip point, own texel and depth, and the ray through the scene's
 * depth, which the pass gives (`contactSceneDepth`, `contactSceneFlags`). Asked, the margin of the one ray every light casts is worked
 * out with the pixel's. No noise: the answer of a pixel is the geometry's alone, the same in every image.
 *
 * The march reads the depth at `CONTACT_STEPS` even fractions of its reach. Where a read shows the ray behind what the depth holds and
 * the read before it did not, the ray went behind something between them: the bracket is halved down to a pixel
 * (`ceil(log2(pixels a step spans))` reads, `CONTACT_MAX_HALVINGS` at most). Where the ray went through a surface, it is met at the
 * crossing, interpolated within the last bracket by the depths on both sides; where it went behind a caster's edge (a jump toward the
 * eye past `SURFACE_EDGE`), where it comes into the caster's first pixel — the depth image's edge, not wherever the halvings stopped. It
 * meets the thing there if it is no deeper behind it than the margin (four steps' depth: twice the reference's tolerance, its window)
 * and the thing still holds it a whole step further, the surface under that point carried across its pixel (`contactGapUnder`) — a
 * ray that passes far behind an object, or behind one thinner along it than a step, meets nothing: a caster the march can step over is
 * never told, wherever its reads fall, so that no answer is a pattern of where they fall; the exact answer for thin casters is the
 * wavefront's (`contactShadowMethod` 1, `bendWgsl.ts`). Its occlusion fades from fifteen sixteenths of the ray to its reach
 * (`contactFade`). Past `CONTACT_MAX_CROSSINGS` places weighed, the ray meets nothing.
 */
export const contactRaysWgsl = wgslVariants((asked: boolean) =>
  wgslBlock(
    `CONTACT_RAYS_WGSL(${asked})`,
    [ndcToPixel, contactFade],
    `
struct ContactHit{distance:f32,pixel:vec2i,fade:f32,}
struct ContactSample{gap:f32,pixel:vec2i,depth:f32,}
var<private> contactHeld:bool=false;
var<private> contactPoint:vec3f;
var<private> contactStart:vec4f;
var<private> contactOrigin:vec3f;
var<private> contactOwn:vec2i;
var<private> contactDepth:f32;
var<private> contactScale:f32;${asked ? '\nvar<private> contactAskedTolerance:f32;' : ''}
fn contactPixel(ndc:vec2f)->vec2i{
 return clamp(vec2i(ndcToPixel(ndc,view.viewport.xy)),vec2i(0),vec2i(view.viewport.xy)-vec2i(1));
}
/** The margin a ray of length \`ray\` meets within: its depth span along the view at the pixel, in steps' depth, twice. */
fn contactTolerance(ray:f32)->f32{
 let deeper=contactStart+view.viewProjection*vec4f(view.contact.xyz*ray,0.0);
 return abs(deeper.z/deeper.w-contactOrigin.z)*${wgslF32(COMPARE_TOLERANCE_SCALE / CONTACT_STEPS)};
}
/** What the rays of a pixel share, taken at the first ray: the clip point of \`P\`, its own pixel and depth and the world length of a
 *  screen unit there (an orthographic camera's is 1)${asked ? ', and the margin of the asked ray, the same for every light' : ''}. */
fn contactHold(P:vec3f){
 if(contactHeld&&all(contactPoint==P)){return;}
 contactHeld=true;
 contactPoint=P;
 contactStart=view.viewProjection*vec4f(P,1.0);
 contactOrigin=contactStart.xyz/contactStart.w;
 contactOwn=contactPixel(contactOrigin.xy);
 contactDepth=contactSceneDepth(contactOwn);
 contactScale=select(view.contact.w*dot(P-view.camera.xyz,view.contact.xyz),1.0,view.camera.w==0.0);${asked ? `\n contactAskedTolerance=contactTolerance(${wgslF32(SCREEN_RAY)}*contactScale);` : ''}
}
/** The ray at fraction \`t\` of its device span \`along\`: how far behind what its pixel shows the ray's point is — the depth seen less
 *  the point's, the device depth reversed: above 0 behind —, that pixel and its depth. A pixel of the start's own depth is the surface
 *  the ray leaves (an exact compare: point reads of one texture), never behind, but for a hair's ray that passes what shares its depth. */
fn contactSampleAt(along:vec3f,t:f32,hairNoShadow:bool)->ContactSample{
 let at=contactOrigin+along*t;
 let pixel=contactPixel(at.xy);
 let seen=contactSceneDepth(pixel);
 return ContactSample(select(0.0,seen-at.z,seen!=contactDepth||hairNoShadow),pixel,seen);
}
/** How far behind the surface under its point at fraction \`t\` the ray is, as \`contactSampleAt\` tells it: the pixel's depth carried to
 *  the point along the plane through it and its neighbours toward the point, on each axis where that neighbour is of its surface
 *  (\`SURFACE_EDGE\`) — exact on a plane wherever in the pixel the point lies; the pixel's own across an edge. */
fn contactGapUnder(along:vec3f,t:f32,hairNoShadow:bool)->f32{
 let at=contactOrigin+along*t;
 let pixel=contactPixel(at.xy);
 let seen=contactSceneDepth(pixel);
 if(seen==contactDepth&&!hairNoShadow){return 0.0;}
 let off=clamp(ndcToPixel(at.xy,view.viewport.xy)-vec2f(pixel)-0.5,vec2f(-0.5),vec2f(0.5));
 let last=vec2i(view.viewport.xy)-vec2i(1);
 let toward=vec2i(select(vec2f(-1.0),vec2f(1.0),off>vec2f(0.0)));
 let besideX=contactSceneDepth(clamp(pixel+vec2i(toward.x,0),vec2i(0),last));
 let besideY=contactSceneDepth(clamp(pixel+vec2i(0,toward.y),vec2i(0),last));
 let edge=abs(seen)*${wgslF32(SURFACE_EDGE)};
 let alongX=select(0.0,(besideX-seen)*abs(off.x),abs(besideX-seen)<=edge);
 let alongY=select(0.0,(besideY-seen)*abs(off.y),abs(besideY-seen)<=edge);
 return seen+alongX+alongY-at.z;
}
/** Where the ray, as a fraction of its device span \`along\`, comes into the pixel \`pixel\`: through the side of the pixel's square it
 *  moves from, on each axis, the later of the two. */
fn contactEntryInto(along:vec3f,pixel:vec2i)->f32{
 let start=ndcToPixel(contactOrigin.xy,view.viewport.xy);
 let span=ndcToPixel(contactOrigin.xy+along.xy,view.viewport.xy)-start;
 let side=vec2f(pixel)+select(vec2f(1.0),vec2f(0.0),span>vec2f(0.0));
 let t=(side-start)/span;
 return max(select(-1e30,t.x,span.x!=0.0),select(-1e30,t.y,span.y!=0.0));
}
fn contactRay(L:vec3f,ray:f32,hairNoShadow:bool)->ContactHit{
 let end=contactStart+view.viewProjection*vec4f(L*ray,0.0);
 let along=end.xyz/end.w-contactOrigin;
 let thickness=2.0*${asked ? 'contactAskedTolerance' : 'contactTolerance(ray)'};
 let stride=${wgslF32(CONTACT_REACH / CONTACT_STEPS)};
 let halvings=u32(min(ceil(log2(max(length(along.xy*view.viewport.xy)*(0.5*stride),1.0))),${wgslF32(CONTACT_MAX_HALVINGS)}));
 var lo=0.0;
 var gapLo=0.0;
 var depthLo=contactDepth;
 var behind=false;
 var crossings=0u;
 for(var i=1;i<=${CONTACT_STEPS};i++){
  let t=f32(i)*stride;
  let s=contactSampleAt(along,t,hairNoShadow);
  if(s.gap<=0.0){lo=t;gapLo=s.gap;depthLo=s.depth;behind=false;continue;}
  if(behind){continue;}
  behind=true;
  var a=lo;
  var gapA=gapLo;
  var depthA=depthLo;
  var b=t;
  var first=s;
  for(var h=0u;h<halvings;h++){
   let m=0.5*(a+b);
   let q=contactSampleAt(along,m,hairNoShadow);
   if(q.gap>0.0){b=m;first=q;}else{a=m;gapA=q.gap;depthA=q.depth;}
  }
  // Over a caster's edge — what the ray went behind nearer than what it was in front of by more than an edge's jump —, it is met
  // where it comes into the caster's first pixel, the depth image's edge, whatever bracket the halvings left; through a surface, where
  // it crosses it.
  let edge=first.depth-depthA>abs(depthA)*${wgslF32(SURFACE_EDGE)};
  let entry=select(mix(a,b,gapA/(gapA-first.gap)),clamp(contactEntryInto(along,first.pixel),a,b),edge);
  let gap=select(first.gap,first.depth-(contactOrigin.z+along.z*entry),edge);
  if(gap<thickness&&contactGapUnder(along,entry+stride,hairNoShadow)>0.0){
   let at=contactOrigin+along*entry;
   return ContactHit(select(-1.0,ray*max(entry,${wgslF32(NEAREST_HIT)}),all(abs(at.xy)<vec2f(1.0))),first.pixel,contactFade(entry));
  }
  crossings++;
  if(crossings>=${CONTACT_MAX_CROSSINGS}u){break;}
 }
 return ContactHit(-1.0,contactOwn,0.0);
}`,
  ),
)
