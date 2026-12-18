import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { pixelToNdc, unprojectPoint } from '../../../../math/src/wgsl/projection.ts'
import { PREVIEW_LAYOUT_NAMES } from '../../../../sdk-core/src/texture/previewFormat.ts'
import type { AtlasBindings } from '../../gpu/bind/bindLayout.ts'
import type { CompiledGraph } from '../../materials/graph/compile.ts'
import { outputCall } from '../../materials/graph/outputsOf.ts'
import {
  GRAPH_CONTEXT,
  VIEW_FOCAL_WGSL,
  VIEW_FORWARD_WGSL,
} from '../../materials/graph/programText.ts'
import { colorSampleWgsl, tileDeclarations, tilePoolWgsl } from '../../materials/virtual/wgsl.ts'

/**
 * THE DECAL PASS'S PROGRAM (`../../../../sdk-core/src/world/material/decalMaterial.ts`): the box
 * of a decal drawn by its back faces alone — a pixel the box covers is drawn once whether the
 * camera stands outside it or in it —, each of its fragments reading the scene's depth there, the
 * point of the opaque surface it finds placed in the box's unit space (`decalPoint`), and kept
 * only inside it. Three fragment stages share it: `decalFade`, which multiplies the surface's targets by
 * one minus the decal's opacity, then `decalLay`, which adds its outputs times its opacity (as they
 * are, for a premultiplied decal) — together the decal laid over the surface, a write mask a
 * target keeping what the decal does not write —, and `decalEmit`, which adds its emission to the
 * lit image. The graph's outputs are evaluated before any fragment is discarded: their texture
 * reads take the screen's derivatives in uniform control flow.
 */

/** The bindings of the pass's one group: the view, the decal's uniform, the scene's depth, then the
 *  colour atlas and its sampler, which a graph that reads a texture binds alone. */
export const DECAL_BINDINGS = { view: 0, given: 1, depth: 2 } as const
export const DECAL_MAPS: AtlasBindings = {
  lanes: PREVIEW_LAYOUT_NAMES.map((_, lane) => 3 + lane),
  pages: 3 + PREVIEW_LAYOUT_NAMES.length,
}
export const DECAL_SAMPLER = DECAL_MAPS.pages + 1

/** The words of the view's uniform: the view-projection the scene was drawn with and its inverse,
 *  the eye, the camera as one homogeneous point (`EngineCamera.viewPoint`), the drawn size, then
 *  the clocks, the pre-exposure and the level offset of the camera's texture reads. */
export const DECAL_VIEW = {
  viewProj: 0,
  inverseViewProj: 16,
  eye: 32,
  toward: 36,
  viewport: 40,
  clock: 44,
  words: 48,
} as const

/** The words of a decal's uniform before its graph's values: the unit cube to the world, the world
 *  to the unit cube, its plain colour and opacity, its plain emission. */
export const DECAL_GIVEN = { toWorld: 0, toUnit: 16, colour: 32, emissive: 36, words: 40 } as const

/** The colour atlas read at the camera's level offset, the view's (`clock.w`). */
export const DECAL_COLOR_SAMPLE = colorSampleWgsl(tilePoolWgsl('decalView.clock.w'))

const SCENE = `struct DecalView{viewProj:mat4x4f,inverseViewProj:mat4x4f,eye:vec4f,toward:vec4f,viewport:vec4f,clock:vec4f,}
@group(0) @binding(${DECAL_BINDINGS.view}) var<uniform> decalView:DecalView;
@group(0) @binding(${DECAL_BINDINGS.depth}) var decalDepth:texture_depth_2d;
/** Vertex \`i\` of the box's back faces, a face six of them: a front face, which the camera sees
 *  from outside, leaves the clip volume. A face is back where the camera, in the unit space, is not
 *  past its plane. */
@vertex fn decalVs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
 let face=i/6u;let axis=face/2u;let far=(face&1u)==1u;let k=i%6u;
 var unit=vec3f(0.0);
 unit[axis]=select(0.0,1.0,far);
 unit[(axis+1u)%3u]=select(0.0,1.0,k==1u||k==2u||k==4u);
 unit[(axis+2u)%3u]=select(0.0,1.0,k==2u||k==4u||k==5u);
 let eye=decalGiven.toUnit*decalView.toward;
 if(!select(eye[axis]>0.0,eye[axis]<eye.w,far)){return vec4f(0.0,0.0,2.0,1.0);}
 return decalView.viewProj*(decalGiven.toWorld*vec4f(unit,1.0));
}
/** The point of the opaque surface under the fragment, in the world and in the box's unit space,
 *  and whether it lies in the box: the background (a depth of 0) never does. */
struct DecalPoint{world:vec3f,unit:vec3f,inside:bool,}
fn decalPoint(at:vec4f)->DecalPoint{
 let z=textureLoad(decalDepth,vec2i(at.xy),0);
 let world=unprojectPoint(decalView.inverseViewProj,vec3f(pixelToNdc(at.xy,decalView.viewport.xy),z));
 let unit=(decalGiven.toUnit*vec4f(world,1.0)).xyz;
 return DecalPoint(world,unit,z>0.0&&all(unit>=vec3f(0.0))&&all(unit<=vec3f(1.0)));
}
/** What a decal lays at a point: its outputs held to their ranges, its normal in the world. */
struct DecalValues{base:vec3f,metal:f32,normal:vec3f,rough:f32,emissive:vec3f,opacity:f32,}
/** The world's direction of a normal in the box's axes: \`x\` right, \`y\` up, \`z\` out of the
 *  surface. */
fn decalNormal(n:vec3f)->vec3f{
 let w=decalGiven.toWorld;
 let N=normalize(w[0].xyz)*n.x+normalize(w[1].xyz)*n.y+normalize(w[2].xyz)*n.z;
 return select(normalize(w[2].xyz),normalize(N),dot(N,N)>0.0);
}`

/** The stages: the fade, the lay and the emission, `composite` for a premultiplied decal. */
const stages = (composite: boolean) => `const DECAL_COMPOSITE=${composite};
struct DecalOut{@location(0) base:vec4f,@location(1) normal:vec4f,}
@fragment fn decalFade(@builtin(position) at:vec4f)->DecalOut{
 let p=decalPoint(at);let a=decalOpacityAt(p);
 if(!p.inside){discard;}
 let keep=vec4f(vec3f(0.0),1.0-a);
 return DecalOut(keep,keep);
}
@fragment fn decalLay(@builtin(position) at:vec4f)->DecalOut{
 let p=decalPoint(at);let v=decalValuesAt(p);
 if(!p.inside){discard;}
 let w=select(v.opacity,1.0,DECAL_COMPOSITE);
 return DecalOut(vec4f(v.base,v.metal)*w,vec4f(v.normal,v.rough)*w);
}
@fragment fn decalEmit(@builtin(position) at:vec4f)->@location(0) vec4f{
 let p=decalPoint(at);let e=decalEmissionAt(p);
 if(!p.inside){discard;}
 return vec4f(e.rgb*select(e.a,1.0,DECAL_COMPOSITE)*decalView.clock.z,0.0);
}`

/** A decal with no graph: its plain colour, opacity and emission, no metalness, roughness or normal
 *  of its own (its write masks leave the surface's). */
const PLAIN = `struct DecalGiven{toWorld:mat4x4f,toUnit:mat4x4f,colour:vec4f,emissive:vec4f,}
@group(0) @binding(${DECAL_BINDINGS.given}) var<uniform> decalGiven:DecalGiven;
fn decalOpacityAt(p:DecalPoint)->f32{return decalGiven.colour.a;}
fn decalValuesAt(p:DecalPoint)->DecalValues{
 return DecalValues(decalGiven.colour.rgb,0.0,decalNormal(vec3f(0.0,0.0,1.0)),1.0,decalGiven.emissive.rgb,decalGiven.colour.a);
}
fn decalEmissionAt(p:DecalPoint)->vec4f{return vec4f(decalGiven.emissive.rgb,decalGiven.colour.a);}`

/** A decal's graph: its context at the point — the coordinate the box's `x` and `y` across it, the
 *  world, the camera, the box's centre and the clocks —, and its outputs held as the surfaces hold
 *  theirs; one that is not wired takes its fallback. */
function graphed(g: CompiledGraph) {
  const call = outputCall(g, 'ctx,decalGiven.values')
  const textures = g.uses.textures
    ? `${tileDeclarations(DECAL_MAPS, 'color')}\n@group(0) @binding(${DECAL_SAMPLER}) var mapsSampler:sampler;\n`
    : ''
  return `struct DecalGiven{toWorld:mat4x4f,toUnit:mat4x4f,colour:vec4f,emissive:vec4f,values:${g.values},}
@group(0) @binding(${DECAL_BINDINGS.given}) var<uniform> decalGiven:DecalGiven;
${textures}fn decalContext(p:DecalPoint)->MgContext{
 var ctx:MgContext;
 let uv=p.unit.xy;
 ctx.uvs=array<vec2f,8>(uv,uv,uv,uv,uv,uv,uv,uv);
 ctx.world=p.world;ctx.eye=decalView.eye.xyz;ctx.origin=(decalGiven.toWorld*vec4f(0.5,0.5,0.5,1.0)).xyz;
 ctx.viewForward=mgViewForward(decalView.viewProj,decalView.eye.xyz,p.world);
 ctx.viewFocal=mgViewFocal(decalView.viewProj,decalView.viewport.y);
 ctx.time=decalView.clock.x;ctx.realTime=decalView.clock.y;
 return ctx;
}
fn decalOpacityAt(p:DecalPoint)->f32{let ctx=decalContext(p);return saturate(${call('opacity')});}
fn decalValuesAt(p:DecalPoint)->DecalValues{
 let ctx=decalContext(p);
 return DecalValues(saturate(${call('baseColor')}),saturate(${call('metallic')}),decalNormal(${call('normal')}),saturate(${call('roughness')}),max(${call('emissive')},vec3f(0.0)),saturate(${call('opacity')}));
}
fn decalEmissionAt(p:DecalPoint)->vec4f{let ctx=decalContext(p);return vec4f(max(${call('emissive')},vec3f(0.0)),saturate(${call('opacity')}));}`
}

/** The program of a decal: its graph's (`graph`), or the plain one; `composite` for a premultiplied
 *  decal. */
export function decalWgsl(graph: CompiledGraph | undefined, composite: boolean) {
  return wgslProgram(`${SCENE}\n${graph ? graphed(graph) : PLAIN}\n${stages(composite)}`, [
    pixelToNdc,
    unprojectPoint,
    ...(graph ? [GRAPH_CONTEXT, VIEW_FORWARD_WGSL, VIEW_FOCAL_WGSL, graph.wgsl] : []),
  ])
}
