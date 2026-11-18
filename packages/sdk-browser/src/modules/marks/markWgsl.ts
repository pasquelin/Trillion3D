import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { pixelToNdc, unprojectPoint } from '../../../../math/src/wgsl/projection.ts'
import { TREAD_PERIOD } from '../../../../sdk-core/src/modules/marks/ring/markLayout.ts'
import { NO_MARKS_SURFACE_FLAG } from '../../materials/surface/surfaceModel.ts'
import { SURFACE_MODEL_MASK } from '../../materials/surface/surfaceModelWord.ts'

/**
 * THE TYRE MARKS' PROGRAM (`../../../../sdk-core/src/modules/marks/`): one instance a segment of a
 * strip, from a node's previous one to it — the ring's nodes first, then the heads under way —, a
 * box along the segment, as wide as the strip and `marksThickness` above and below it, drawn by its
 * back faces alone, so a pixel it covers is drawn once whether the camera stands outside it or in
 * it. Each fragment reads the scene's depth, finds the opaque surface's point and keeps it where it
 * lies in the segment: past the plane at the segment's start — perpendicular to the travel at its
 * first node, the direction that reached it — and short of the one at its end, so two segments that
 * meet share one plane and lay no part of the strip twice; within its half width (an edge softened
 * over the pixel's size, which never shimmers) and its thickness; on a surface whose normal is
 * within `marksMaxSurfaceAngle` of the ground's — the tyre's own tread and the underbody left bare —
 * and that takes marks (`NO_MARKS_SURFACE_FLAG`). A strip's first node and a head reach half the
 * contact ahead and behind, softened too. Its cover fades by its age, by its rank in the ring past
 * the last sixteenth, and is held to `marksMaxOpacity`. It lays the rubber: the base colour pulled
 * toward the rubber's, the metalness toward 0 and the roughness toward the rubber's — by blend
 * constants, so marks laid over one another compose as layers of one colour do, drawn in one fixed
 * order (`markGpu.ts`, `BASE`) —;
 * and the print: the ground's base colour darkened, by a tyre's chevrons or a track's links along
 * the strip. The normal is never written.
 */

/** The bindings of the pass's one group: the view, the ring's nodes, the heads, the scene's depth,
 *  the surfaces' flags. */
export const MARK_BINDINGS = { view: 0, nodes: 1, heads: 2, depth: 3, flags: 4 } as const

/** The words of the view's uniform: the view-projection the scene was drawn with and its inverse,
 *  the eye, the drawn size (then its inverse), the fade (now, the lifetime, the fade time, the
 *  most cover), the shape (the thickness, the cosine of the most surface angle), and the ring's
 *  whole words: its capacity, its nodes, the index the next is written at, the nodes its oldest
 *  share fades over. */
export const MARK_VIEW = {
  viewProj: 0,
  inverseViewProj: 16,
  eye: 32,
  viewport: 36,
  fade: 40,
  shape: 44,
  ring: 48,
  words: 52,
} as const

/** The vertices of a box's faces: six faces of two triangles. */
export const MARK_BOX_VERTICES = 36

const SCENE = `struct MarkView{viewProj:mat4x4f,inverseViewProj:mat4x4f,eye:vec4f,viewport:vec4f,fade:vec4f,shape:vec4f,ring:vec4u,}
@group(0) @binding(${MARK_BINDINGS.view}) var<uniform> markView:MarkView;
@group(0) @binding(${MARK_BINDINGS.nodes}) var<storage,read> markNodes:array<vec4f>;
@group(0) @binding(${MARK_BINDINGS.heads}) var<storage,read> markHeads:array<vec4f>;
@group(0) @binding(${MARK_BINDINGS.depth}) var markDepth:texture_depth_2d;
@group(0) @binding(${MARK_BINDINGS.flags}) var markFlags:texture_2d<u32>;
const MARK_TREAD_PERIOD=${TREAD_PERIOD}.0;
/** A node of the ring or a head (\`MARK_NODE\`): three vec4f. */
struct MarkNode{point:vec3f,normal:vec3f,halfWidth:f32,rubber:f32,print:f32,birth:f32,tread:f32,previous:i32,}
fn markNodeOf(a:vec4f,b:vec4f,c:vec4f)->MarkNode{return MarkNode(a.xyz,vec3f(a.w,b.x,b.y),b.z,b.w,c.x,c.y,c.z,i32(c.w));}
/** The ring's node at ring index \`slot\`. */
fn markNode(slot:u32)->MarkNode{return markNodeOf(markNodes[slot*3u],markNodes[slot*3u+1u],markNodes[slot*3u+2u]);}
/** The \`k\`th head. */
fn markHead(k:u32)->MarkNode{return markNodeOf(markHeads[k*3u],markHeads[k*3u+1u],markHeads[k*3u+2u]);}
/** The rank of ring index \`slot\` from the newest node, 0, up. */
fn markRank(slot:u32)->u32{let cap=markView.ring.x;return (markView.ring.z+cap-1u-slot)%cap;}
/** The direction from \`origin\` to \`toward\`, none where they meet: the travel at a node. */
fn markTravel(origin:vec3f,toward:vec3f)->vec3f{let d=toward-origin;let l=length(d);return select(vec3f(0.0),d/l,l>1e-6);}
/** A direction across the normal \`n\`: the axis of a segment of no length. */
fn markAcross(n:vec3f)->vec3f{return normalize(cross(n,select(vec3f(1.0,0.0,0.0),vec3f(0.0,0.0,1.0),abs(n.x)>0.9)));}
/** A segment's axis for its \`travel\` over the ground of normal \`n\`, and 1 where the travel gives
 *  it a side (\`w\`): a travel of no length, or one that runs along the normal (a contact that
 *  trembled up and down), has none of its own — the axis is then across the normal, its side
 *  never the normalised cross of two parallel directions. */
fn markAxis(n:vec3f,travel:vec3f)->vec4f{
 let c=cross(n,travel);
 if(dot(c,c)>1e-6){return vec4f(travel,1.0);}
 return vec4f(markAcross(n),0.0);
}
/** A segment as its fragments read it, the same in all of them: its first node's point and its
 *  length, its last node's point and the first's cap (below 0: none, a plane), its axis and the
 *  last's cap, the travel at its first node and its half width there, its side and its half width
 *  at its last, its up and its fade by rank, the shares of rubber then of print at both ends, the
 *  births then the tread's phases at both ends. */
struct MarkSegment{
 @builtin(position) at:vec4f,
 @location(0) @interpolate(flat) a:vec4f,
 @location(1) @interpolate(flat) b:vec4f,
 @location(2) @interpolate(flat) axis:vec4f,
 @location(3) @interpolate(flat) start:vec4f,
 @location(4) @interpolate(flat) side:vec4f,
 @location(5) @interpolate(flat) up:vec4f,
 @location(6) @interpolate(flat) shares:vec4f,
 @location(7) @interpolate(flat) times:vec4f,
}`

/** The vertex stage: the segment of instance \`i\` — the ring's \`i\`th node, or past the ring's
 *  nodes the \`i − count\`th head —, none where its node starts a strip, its previous one was written
 *  over, both are past their lifetime, or a ring node's travel gives it no side (\`markAxis\`); its
 *  box's back faces. A travel that gives no side is no plane either: the segment after it caps its
 *  start. */
const VERTEX = `fn markOff()->MarkSegment{var s:MarkSegment;s.at=vec4f(0.0,0.0,2.0,1.0);return s;}
fn markOlder(slot:i32,than:u32)->bool{if(slot<0){return false;}let r=markRank(u32(slot));return r<markView.ring.y&&r>than;}
@vertex fn markVs(@builtin(vertex_index) v:u32,@builtin(instance_index) i:u32)->MarkSegment{
 let ring=markView.ring;let head=i>=ring.y;
 var nb:MarkNode;
 if(head){nb=markHead(i-ring.y);}else{nb=markNode(i);}
 if(nb.previous<0){return markOff();}
 let rankA=markRank(u32(nb.previous));
 // A ring node's previous one is older than it and still held; a head's is still held.
 if(rankA>=ring.y||(!head&&rankA<=markRank(i))){return markOff();}
 let na=markNode(u32(nb.previous));
 if(markView.fade.x-nb.birth>=markView.fade.y){return markOff();}
 let n=normalize(select(nb.normal,na.normal+nb.normal,dot(na.normal+nb.normal,na.normal+nb.normal)>1e-6));
 let along=markAxis(n,markTravel(na.point,nb.point));
 if(along.w==0.0&&!head){return markOff();}
 // A head whose travel gives no side is one of no length: its patch about its first node.
 let len=select(0.0,distance(na.point,nb.point),along.w==1.0);
 // The node before its first read only where it opens the segment: a strip's own, still held.
 var opened=false;var travelA=vec3f(0.0);
 if(markOlder(na.previous,rankA)){
  let before=markAxis(n,markTravel(markNode(u32(na.previous)).point,na.point));
  opened=before.w==1.0;travelA=select(vec3f(0.0),before.xyz,opened);
 }
 let axis=along.xyz;
 let side=normalize(cross(n,axis));let up=cross(axis,side);
 let capA=select(na.halfWidth,-1.0,opened);let capB=select(-1.0,nb.halfWidth,head);
 let w=max(na.halfWidth,nb.halfWidth);let t=markView.shape.x;
 let lo=-max(capA,0.0)-w;let hi=len+max(capB,0.0)+w;
 let face=v/6u;let at=face/2u;let far=(face&1u)==1u;let k=v%6u;
 var unit=vec3f(0.0);
 unit[at]=select(0.0,1.0,far);
 unit[(at+1u)%3u]=select(0.0,1.0,k==1u||k==2u||k==4u);
 unit[(at+2u)%3u]=select(0.0,1.0,k==2u||k==4u||k==5u);
 let e=markView.eye.xyz-na.point;
 let eye=vec3f((dot(e,axis)-lo)/(hi-lo),(dot(e,side)+w)/(2.0*w),(dot(e,up)+t)/(2.0*t));
 // A face the camera stands past is a front face: the back ones alone are drawn.
 if(!select(eye[at]>0.0,eye[at]<1.0,far)){return markOff();}
 let world=na.point+axis*(lo+unit.x*(hi-lo))+side*(unit.y*2.0-1.0)*w+up*(unit.z*2.0-1.0)*t;
 var s:MarkSegment;
 s.at=markView.viewProj*vec4f(world,1.0);
 s.a=vec4f(na.point,len);s.b=vec4f(nb.point,capA);s.axis=vec4f(axis,capB);
 s.start=vec4f(travelA,na.halfWidth);s.side=vec4f(side,nb.halfWidth);
 let fadeNodes=f32(max(ring.w,1u));
 s.up=vec4f(up,saturate(f32(ring.x-rankA)/fadeNodes));
 s.shares=vec4f(na.rubber,nb.rubber,na.print,nb.print);
 let tb=select(nb.tread,nb.tread+MARK_TREAD_PERIOD,nb.tread<na.tread);
 s.times=vec4f(na.birth,nb.birth,na.tread,tb);
 return s;
}`

/** The fragment stage's helpers: the surface's point, its normal and the pixel's size from the
 *  depths around it, the segment's cover of a point, the tread's pattern. */
const POINT = `fn markPoint(at:vec2f,z:f32)->vec3f{return unprojectPoint(markView.inverseViewProj,vec3f(pixelToNdc(at,markView.viewport.xy),z));}
/** The step to the neighbour of \`xy\` along \`by\` whose surface is nearest \`p\`'s, either side. */
fn markStep(xy:vec2i,by:vec2i,p:vec3f)->vec3f{
 let most=vec2i(markView.viewport.xy)-1;
 let q0=clamp(xy+by,vec2i(0),most);let q1=clamp(xy-by,vec2i(0),most);
 let a=markPoint(vec2f(q0)+0.5,textureLoad(markDepth,q0,0))-p;
 let b=p-markPoint(vec2f(q1)+0.5,textureLoad(markDepth,q1,0));
 return select(b,a,dot(a,a)>0.0&&(dot(a,a)<=dot(b,b)||dot(b,b)==0.0));
}
/** Whether \`p\` lies within the segment's hard bounds, which need no pixel's size: its thickness,
 *  and the planes at its ends where they are planes (no cap). */
fn markInside(s:MarkSegment,p:vec3f)->bool{
 let q=p-s.a.xyz;
 if(abs(dot(q,s.up.xyz))>markView.shape.x){return false;}
 if(s.b.w<0.0&&dot(q,s.start.xyz)<0.0){return false;}
 return !(s.axis.w<0.0&&dot(p-s.b.xyz,s.axis.xyz)>=0.0);
}
/** How much of the segment covers \`p\`, a point \`pix\` metres across on its surface, and how far
 *  along it, 0 to 1: the planes at its ends hard (\`markInside\`), its caps, sides and edges softened
 *  by the pixel. */
fn markCover(s:MarkSegment,p:vec3f,pix:f32)->vec2f{
 if(!markInside(s,p)){return vec2f(0.0);}
 let q=p-s.a.xyz;let len=s.a.w;
 let along=dot(q,s.axis.xyz);let lateral=dot(q,s.side.xyz);
 var cover=1.0;
 if(!(s.b.w<0.0)){cover*=saturate((along+s.b.w)/pix+0.5);}
 if(!(s.axis.w<0.0)){cover*=saturate((len+s.axis.w-along)/pix+0.5);}
 let t=select(0.0,saturate(along/len),len>1e-6);
 let w=mix(s.start.w,s.side.w,t);
 cover*=saturate((w-abs(lateral))/pix+0.5);
 return vec2f(cover,t);
}
/** The tread's pattern at its \`phase\` (pitches along the strip), \`across\` it (−1 to 1), \`step\`
 *  the pitches a pixel spans: a tyre's blocks in chevrons, a track's links straight across, each
 *  pressing 1 and its grooves less, the pattern's mean where a pixel spans a pitch. */
fn markTread(phase:f32,across:f32,step:f32,links:bool)->f32{
 let band=abs(fract(phase+select(abs(across)*0.5,0.0,links))-0.5);
 let edge=select(0.3,0.4,links);let groove=select(0.45,0.25,links);
 let block=saturate((edge-band)/max(step,1e-4)+0.5);
 let shown=mix(groove,1.0,block);let mean=mix(groove,1.0,2.0*edge);
 return mix(shown,mean,saturate(step*2.0-0.5));
}`

/** The fragment stage: the rubber laid and the print pressed (\`MarkOut\`, blended by the pass). */
const FRAGMENT = `struct MarkOut{@location(0) base:vec4f,@location(1) rough:vec4f,}
@fragment fn markLay(s:MarkSegment)->MarkOut{
 let xy=vec2i(s.at.xy);
 let z=textureLoad(markDepth,xy,0);let flags=textureLoad(markFlags,xy,0).x;
 if(z<=0.0||(flags&${SURFACE_MODEL_MASK}u)==0u||(flags&${NO_MARKS_SURFACE_FLAG}u)!=0u){discard;}
 let p=markPoint(s.at.xy,z);
 // The bounds that need no neighbour first: most of a box's pixels lie past them.
 if(!markInside(s,p)){discard;}
 let dx=markStep(xy,vec2i(1,0),p);let dy=markStep(xy,vec2i(0,1),p);
 var normal=normalize(cross(dx,dy));
 normal=select(normal,-normal,dot(normal,markView.eye.xyz-p)<0.0);
 if(dot(normal,s.up.xyz)<markView.shape.y){discard;}
 let pix=max(max(length(dx),length(dy)),1e-6);
 let c=markCover(s,p,pix);
 if(c.x<=0.0){discard;}
 let t=c.y;
 let age=markView.fade.x-mix(s.times.x,s.times.y,t);
 let alive=saturate((markView.fade.y-max(age,0.0))/max(markView.fade.z,1e-4));
 let k=c.x*alive*s.up.w*markView.fade.w;
 let print=mix(s.shares.z,s.shares.w,t);
 let len=s.a.w;let w=mix(s.start.w,s.side.w,t);
 let step=select(0.0,pix*(s.times.w-s.times.z)/len,len>1e-6);
 let across=dot(p-s.a.xyz,s.side.xyz)/max(w,1e-6);
 let tread=markTread(mix(s.times.z,s.times.w,t),across,step,print<0.0);
 let a=saturate(mix(s.shares.x,s.shares.y,t)*k);let d=saturate(abs(print)*tread*k);
 return MarkOut(vec4f(vec3f(a),1.0-(1.0-a)*(1.0-d)),vec4f(0.0,0.0,0.0,a));
}`

/** The marks' program: its vertex stage `markVs`, its fragment stage `markLay`. */
export const markWgsl = () =>
  wgslProgram(`${SCENE}\n${VERTEX}\n${POINT}\n${FRAGMENT}`, [pixelToNdc, unprojectPoint])
