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
 *  edge threshold: what either method carries a surface across a pixel by, and tells a caster's edge by. */
export const SURFACE_EDGE = 0.02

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
 * (`ceil(log2(pixels a step spans))` reads, `CONTACT_MAX_HALVINGS` at most), and the first point behind decides. The ray meets what it
 * went behind where it is no deeper behind it than the margin there (twice a step's depth, the reference's thickness) and that thing
 * still holds it a whole step further — a ray that passes far behind an object, or behind one thinner along it than a step, meets
 * nothing: a thing the march can step over is never told, wherever its reads fall, so that no answer is a pattern of where they fall.
 * The hit is at the crossing, interpolated within the last bracket by the depths on both sides, and its occlusion fades from
 * fifteen sixteenths of the ray to its reach (`contactFade`). Past `CONTACT_MAX_CROSSINGS` places weighed, the ray meets nothing.
 */
export const contactRaysWgsl = wgslVariants((asked: boolean) =>
  wgslBlock(
    `CONTACT_RAYS_WGSL(${asked})`,
    [ndcToPixel, contactFade],
    `
struct ContactHit{distance:f32,pixel:vec2i,fade:f32,}
struct ContactSample{gap:f32,pixel:vec2i,}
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
 *  the point's, the device depth reversed: above 0 behind —, and that pixel. A pixel of the start's own depth is the surface the ray
 *  leaves (an exact compare: point reads of one texture), never behind, but for a hair's ray that passes what shares its depth. */
fn contactSampleAt(along:vec3f,t:f32,hairNoShadow:bool)->ContactSample{
 let at=contactOrigin+along*t;
 let pixel=contactPixel(at.xy);
 let seen=contactSceneDepth(pixel);
 return ContactSample(select(0.0,seen-at.z,seen!=contactDepth||hairNoShadow),pixel);
}
fn contactRay(L:vec3f,ray:f32,hairNoShadow:bool)->ContactHit{
 let end=contactStart+view.viewProjection*vec4f(L*ray,0.0);
 let along=end.xyz/end.w-contactOrigin;
 let thickness=2.0*${asked ? 'contactAskedTolerance' : 'contactTolerance(ray)'};
 let stride=${wgslF32(CONTACT_REACH / CONTACT_STEPS)};
 let halvings=u32(min(ceil(log2(max(length(along.xy*view.viewport.xy)*(0.5*stride),1.0))),${wgslF32(CONTACT_MAX_HALVINGS)}));
 var lo=0.0;
 var gapLo=0.0;
 var behind=false;
 var crossings=0u;
 for(var i=1;i<=${CONTACT_STEPS};i++){
  let t=f32(i)*stride;
  let s=contactSampleAt(along,t,hairNoShadow);
  if(s.gap<=0.0){lo=t;gapLo=s.gap;behind=false;continue;}
  if(behind){continue;}
  behind=true;
  var a=lo;
  var gapA=gapLo;
  var b=t;
  var first=s;
  for(var h=0u;h<halvings;h++){
   let m=0.5*(a+b);
   let q=contactSampleAt(along,m,hairNoShadow);
   if(q.gap>0.0){b=m;first=q;}else{a=m;gapA=q.gap;}
  }
  if(first.gap<thickness){
   let entry=mix(a,b,gapA/(gapA-first.gap));
   if(contactSampleAt(along,entry+stride,hairNoShadow).gap>0.0){
    let at=contactOrigin+along*entry;
    return ContactHit(select(-1.0,ray*max(entry,${wgslF32(NEAREST_HIT)}),all(abs(at.xy)<vec2f(1.0))),first.pixel,contactFade(entry));
   }
  }
  crossings++;
  if(crossings>=${CONTACT_MAX_CROSSINGS}u){break;}
 }
 return ContactHit(-1.0,contactOwn,0.0);
}`,
  ),
)
