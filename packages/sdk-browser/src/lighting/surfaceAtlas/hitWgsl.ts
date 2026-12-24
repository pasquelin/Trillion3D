import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { sinFromCosUnclamped } from '../../../../math/src/wgsl/geometry.ts'
import {
  WORLD_FIELD_OBJECT_GRID_IMPRINT_INTERPOLATION_RANGE_IN_VOXELS as IMPRINT_RANGE_IN_VOXELS,
  WORLD_FIELD_OBJECT_GRID_CELL_SIZE as GRID_CELL_SIZE,
} from '../../../../sdk-core/src/lighting/worldField.ts'
import { computeBufferEntry } from '../../gpu/core/computeBindings.ts'
import type { LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import { worldFieldTraceWgsl } from '../distanceField/globalTraceWgsl.ts'
import { STAND_IN_OBJECT } from '../distanceField/layout.ts'
import { HIT_INSTANCES_HEAD } from '../reflections/hitInstances.ts'
import { globalObjectGridReadWgsl } from '../distanceField/objectGridWgsl.ts'
import { globalReadLayoutEntries, type GlobalFieldRead } from '../distanceField/view.ts'
import { isLayerMode, VISUALIZE_MODE, visualizeLayersOf } from './visualizeModes.ts'
import {
  SURFACE_ATLAS_LAYER_AT as L,
  surfaceAtlasReadLayoutEntries,
  surfaceAtlasSampleWgsl,
} from './sampleWgsl.ts'

/**
 * THE LIGHT OF THE SURFACE A RAY MARCHED THROUGH THE WORLD FIELD MET (`scGlobalHit`), read in the surface atlas's final
 * lighting: the one hit read of the rays that bring light back — the view probes', the probe cache's, the world probes',
 * the cache's own radiosity's and the reflections'.
 *
 * The march's hit (`GdfTraceResult`, from the world point `origin` along `dir`) is a point of the world, where the field's gradient
 * (`gdfNormal`, the ray turned back where it vanishes) gives the surface's face. One voxel of that clipmap along the face, the
 * point finds, in the field's object grid, the cell of the objects near it — up to four, the nearest first (`gdfObjectGridCellOf`) —
 * and their imprints: the object's instance is the placement of the cache by `hitInstances` (the table of `../reflections/hitInstances.ts`,
 * at binding `instances`), whose mesh imprints (`scPlacementMeshImprints`) are read at the point (`scSampleMeshImprints`), the imprints' range
 * `IMPRINT_RANGE_IN_VOXELS` voxels of the clipmap, the footprint of the ray's cone at the hit (`spread`, the tangent of its half angle,
 * times the hit time) its radius — the finest page of an imprint in the atlas for a ray that asks it (`hiRes`). The objects are read in
 * turn until the weights the imprints gave reach 0.9; the light of the surface is the sums over their weight (`scEvaluate`, the final
 * layer's). The answer (`ScHitSurface`) holds that light, the surface's face and whether any imprint gave any weight: where none did the
 * hit is dark and `valid` is false, which a reader that has another answer for the ray (the reflections') takes up.
 *
 * A ray whose surface expands by its time (`fade`: `GdfTraceInput.expandByTime`) brings back none of its light for a hit nearer than
 * one and a half voxels, and all of it from two: it never reads its own surface, so that no light feeds back at once. A ray that
 * starts inside a surface (`hitTime <= startedInside`, a time under 0 for a ray that has no such rule) brings back none.
 *
 * Lengths are centimetres, the imprints' and the field's unit. The reads of the field (`worldFieldTraceWgsl`), its grid and
 * the cache's library (`surfaceAtlasSampleWgsl`, which writes the feedback — the finer page the ray's cone would have read — only for
 * a program whose bindings say so: `SurfaceHitBindings.feedback`, at the pixel `coord`) are read at the bindings of `SurfaceHitBindings`.
 *
 * The final layer is read in the format the atlases store their light in (`light`, `lightAtlasFormat`): a program, its layout and the final view
 * it is bound with are all made for the one.
 */

/** Where a program of group `group` binds what a hit reads: the global field's six bindings from `field`, its object grid, the cache's
 *  library from `imprints` (the tables, then the layers and the feedback buffer where `feedback`, at `SURFACE_ATLAS_LAYER_AT`), and the table from an object
 *  of the grid to its placement in the cache. */
export interface SurfaceHitBindings {
  readonly group: number
  readonly field: number
  readonly grid: number
  readonly imprints: number
  readonly instances: number
  readonly feedback?: boolean
  /** Whether the program's marches keep where they first came near a surface (`GdfTraceResult.nearTime`). */
  readonly near?: boolean
  /** Whether the hit gathers the surface (albedo, emission, normal: `scEvaluateMaterialImprints`) in place of its final light, so that the albedo, normal and emissive layers are bound
   *  beside the tables and the depth, at `SURFACE_ATLAS_LAYER_AT`, and the final layer is not (`SurfaceAtlasRead.material`). */
  readonly material?: boolean
  /** Whether the emission layer is a float texture (a compressed atlas) or a layer of words of light; read only by a material hit. */
  readonly compressed?: boolean
  /** The mode of the scene view the hit is made for (`SurfaceAtlasRead.visualize`): a layer mode binds the layers it reads (`visualizeLayersOf`) in place of the final light. */
  readonly visualize?: number
}

/** The bindings of a program that binds a hit's reads consecutively from `first`: its field, its grid, its imprints, its instances. */
export const surfaceHitBindingsFrom = (group: number, first: number): SurfaceHitBindings => ({
  group,
  field: first,
  grid: first + 6,
  imprints: first + 7,
  instances: first + 15,
})

/** The bindings, as offsets of `imprints`, of the layers the scene view's layer mode reads (`visualizeLayersOf`). */
const SURFACE_HIT_LAYER_AT = {
  albedo: L.albedo,
  normal: L.normal,
  emissive: L.emissive,
  direct: L.direct,
  indirect: L.indirect,
  frames: L.frames,
  factors: L.factors,
} as const

/** The offsets of `imprints` a hit at `b` binds past its tables and depth: the final light, a material hit's surface, or a layer mode's layers. */
const hitReadOf = (b: Pick<SurfaceHitBindings, 'material' | 'visualize'>) =>
  isLayerMode(b.visualize)
    ? visualizeLayersOf(b.visualize).map((layer) => SURFACE_HIT_LAYER_AT[layer])
    : b.material
      ? [L.albedo, L.normal, L.emissive]
      : [L.final]

/** What the library is asked to read at `b`, the final light stored in `light`: the emission, which a compressed atlas keeps as blocks, is no layer a hit reads. */
const readOf = (
  b: Pick<SurfaceHitBindings, 'feedback' | 'material' | 'compressed' | 'visualize'>,
  light: LightAtlasFormat,
) => ({
  feedback: !!b.feedback,
  compressed: (!!b.material || b.visualize === VISUALIZE_MODE.emissive) && !!b.compressed,
  light,
  material: !!b.material,
  visualize: b.visualize,
})

/** What a hit reads of the cache, as the bind group binds it: its tables, the depth and final layers, the feedback buffer, the field's
 *  object grid and the table of instances (`../reflections/hitImprints.ts`). */
export interface SurfaceHitResources {
  readonly tables: GPUBuffer
  readonly depth: GPUTextureView
  readonly final: GPUTextureView
  /** The layers a material hit reads (`SurfaceHitBindings.material`). */
  readonly albedo?: GPUTextureView
  readonly normal?: GPUTextureView
  readonly emissive?: GPUTextureView
  /** The layers a scene view's hit reads (`SurfaceHitBindings.visualize`): the direct and indirect light, the radiosity's frames, the direct light's shadow factors. */
  readonly direct?: GPUTextureView
  readonly indirect?: GPUTextureView
  readonly frames?: GPUTextureView
  readonly factors?: GPUBuffer
  readonly feedback: GPUBuffer
  readonly grid: GPUBuffer
  readonly instances: GPUBuffer
}

/** What a pass whose rays read the cache at their hits binds: the global field they are marched through and the cache's resources
 *  (`surfaceHitReads`, `frame.ts`). */
export interface SurfaceHitReads {
  field: GlobalFieldRead
  hit: SurfaceHitResources
}

/** The layout entries of what a hit reads of the cache at `b`, its final light stored in `light`: its tables, depth and final layers and its feedback buffer where `b` says
 *  (the library's other layers are left out of the stage's layout: it holds nothing of a binding it does not reach), the instances'. */
export function surfaceHitImprintsLayoutEntries(
  b: Pick<
    SurfaceHitBindings,
    'imprints' | 'instances' | 'feedback' | 'material' | 'compressed' | 'visualize'
  >,
  light: LightAtlasFormat,
): GPUBindGroupLayoutEntry[] {
  const read = [0, L.depth, ...hitReadOf(b)].map((at) => b.imprints + at)
  if (b.feedback) read.push(b.imprints + L.feedback)
  return [
    ...surfaceAtlasReadLayoutEntries(b.imprints, readOf(b, light)).filter(({ binding }) =>
      read.includes(binding),
    ),
    computeBufferEntry(b.instances, 'read-only-storage'),
  ]
}

/** The layout entries of a hit's reads at `b`: the field's, its grid's, then the cache's (`surfaceHitImprintsLayoutEntries`), its final light stored in `light`;
 *  `filterableMip` is whether the field's coarse mip is filtered by the hardware (`globalReadLayoutEntries`), as in the program's WGSL (`surfaceHitWgsl`). */
export function surfaceHitLayoutEntries(
  b: SurfaceHitBindings,
  light: LightAtlasFormat,
  filterableMip: boolean,
): GPUBindGroupLayoutEntry[] {
  return [
    ...globalReadLayoutEntries(b.field, filterableMip),
    computeBufferEntry(b.grid, 'read-only-storage'),
    ...surfaceHitImprintsLayoutEntries(b, light),
  ]
}

/** The resource a hit binds at the layer `at` (an offset of `imprints`) from `hit`. */
function hitLayerOf(hit: SurfaceHitResources, at: number): GPUBindingResource {
  switch (at) {
    case L.albedo:
      return hit.albedo!
    case L.normal:
      return hit.normal!
    case L.emissive:
      return hit.emissive!
    case L.direct:
      return hit.direct!
    case L.indirect:
      return hit.indirect!
    case L.frames:
      return hit.frames!
    case L.factors:
      return { buffer: hit.factors! }
    default:
      return hit.final
  }
}

/** The bind group entries of what a hit reads of the cache at `b`, over the cache's `hit` resources. */
export function surfaceHitImprintsEntries(
  b: Pick<SurfaceHitBindings, 'imprints' | 'instances' | 'feedback' | 'material' | 'visualize'>,
  hit: SurfaceHitResources,
): GPUBindGroupEntry[] {
  return [
    { binding: b.imprints, resource: { buffer: hit.tables } },
    { binding: b.imprints + L.depth, resource: hit.depth },
    ...hitReadOf(b).map((at) => ({ binding: b.imprints + at, resource: hitLayerOf(hit, at) })),
    ...(b.feedback
      ? [{ binding: b.imprints + L.feedback, resource: { buffer: hit.feedback } }]
      : []),
    { binding: b.instances, resource: { buffer: hit.instances } },
  ]
}

/** Writes into `next` from `at` what a group over a hit's reads names, for its identity (`createWebgpuBindIdentity`): each of the cache's
 *  resources `hit` holds, one by one — the object holding them is written in place each image (`hitImprints.ts`), so naming it alone keeps a
 *  group over tables the cache made again and destroyed once the image that replaced them was submitted, and the next submit naming them
 *  loses the device —, then, with `field`, the global field and the generation of its resources, which it makes again in place
 *  (`GlobalFieldRead.readGeneration`, #1599), the last names: `next` ends there. Returns its length. */
export function surfaceHitNames(
  next: unknown[],
  at: number,
  hit: SurfaceHitResources,
  field?: GlobalFieldRead,
): number {
  next[at++] = hit.tables
  next[at++] = hit.depth
  next[at++] = hit.final
  next[at++] = hit.albedo
  next[at++] = hit.normal
  next[at++] = hit.emissive
  next[at++] = hit.direct
  next[at++] = hit.indirect
  next[at++] = hit.frames
  next[at++] = hit.factors
  next[at++] = hit.feedback
  next[at++] = hit.grid
  next[at++] = hit.instances
  if (field) {
    next[at++] = field
    next[at++] = field.readGeneration
  }
  if (next.length !== at) next.length = at
  return at
}

/** The bind group entries of a hit's reads at `b`, over the global `field` and the cache's `hit` resources. */
export function surfaceHitEntries(
  b: SurfaceHitBindings,
  field: GlobalFieldRead,
  hit: SurfaceHitResources,
): GPUBindGroupEntry[] {
  return [
    ...field.readEntries(b.field),
    { binding: b.grid, resource: { buffer: hit.grid } },
    ...surfaceHitImprintsEntries(b, hit),
  ]
}

/** The placement of a hit and the cone of a ray, over the bindings `b`: the table from an instance (an object of the grid, or a
 *  placement of the scene trace's cut) to its placement in the cache, and the cache's read library the placement's mesh imprints are
 *  read with (`scPlacementMeshImprints`, `scEvaluateMeshImprints`), its final light stored in `light`. Nothing of the global field: a hit found without it reads this alone. */
export function surfaceHitImprintsWgsl(
  b: Pick<
    SurfaceHitBindings,
    'group' | 'imprints' | 'instances' | 'feedback' | 'material' | 'compressed' | 'visualize'
  >,
  light: LightAtlasFormat,
) {
  return wgslBlock(
    `SURFACE_HIT_IMPRINTS_WGSL(${b.group},${b.imprints},${b.instances},${!!b.feedback},${light}${b.material ? `,material,${!!b.compressed}` : ''}${b.visualize ? ',visualize' : ''})`,
    [surfaceAtlasSampleWgsl(b.group, b.imprints, readOf(b, light)), sinFromCosUnclamped],
    `@group(${b.group}) @binding(${b.instances}) var<storage,read> hitInstances:array<u32>;
/** The placement of the cache that the object of the grid named \`instance\` is — a rank of the roots, or an HLOD cell's stand-in by its own id
 *  (\`STAND_IN_OBJECT\`), in the table's second section (\`../reflections/hitInstances.ts\`) —, none for one past the table. */
fn scHitPlacement(instance:u32)->u32{
 if((instance&${STAND_IN_OBJECT}u)!=0u){
  let id=instance&~${STAND_IN_OBJECT}u;
  if(id>=hitInstances[1]){return SC_NONE;}
  return hitInstances[${HIT_INSTANCES_HEAD}u+hitInstances[0]+id];
 }
 if(instance>=hitInstances[0]){return SC_NONE;}
 return hitInstances[${HIT_INSTANCES_HEAD}u+instance];
}
/** The placement of the poses (\`placementMotionAtEye\`) that the object of the grid named \`instance\` moves by: a rank of the roots its own,
 *  an HLOD cell's stand-in the rank of the root it stands for, in the table's third section — a stand-in has no pose of its own, and its id
 *  is no index of the poses —, none for a stand-in past the table. */
fn scHitPose(instance:u32)->u32{
 if((instance&${STAND_IN_OBJECT}u)==0u){return instance;}
 let id=instance&~${STAND_IN_OBJECT}u;
 if(id>=hitInstances[1]){return SC_NONE;}
 return hitInstances[${HIT_INSTANCES_HEAD}u+hitInstances[0]+hitInstances[1]+id];
}
/** The tangent of the half angle of the cone of a ray that is one of \`side²\` that share the sphere's solid angle: \`acos(1 - 1 / side²)\`. */
fn scConeTangent(side:f32)->f32{
 let c=max(1.0-1.0/(side*side),0.05);
 return sinFromCosUnclamped(c)/c;
}
struct ScMeshSurface{radiance:vec3f,valid:bool,}
/** The light of the surface of the object \`instance\` of the meshes' fields at the world point \`world\` (centimetres), facing \`face\`: the imprints of its placement sampled over \`range\` centimetres
 *  at the footprint \`footprint\` of the ray's cone, and whether the cache gave any. */
fn scMeshHit(world:vec3f,face:vec3f,instance:u32,footprint:f32,range:f32,hiRes:bool,coord:vec2u)->ScMeshSurface{
 var taken=scAccumulator();
 scSampleMeshImprints(scPlacementMeshImprints(scHitPlacement(instance)),world,face,footprint,range,hiRes,&taken);
 let light=scEvaluate(taken,coord,hiRes);
 return ScMeshSurface(light.radiance,light.valid);
}`,
  )
}

/** The hit's read (`scGlobalHit`) over the bindings `b`, its final light stored in `light`, and the march (`gdfTrace`) it follows;
 *  `filterableMip` is whether the field's coarse mip is filtered by the hardware (`worldFieldReadWgsl`), as in the layout (`surfaceHitLayoutEntries`). */
export function surfaceHitWgsl(
  b: SurfaceHitBindings,
  light: LightAtlasFormat,
  filterableMip: boolean,
) {
  return wgslBlock(
    `SURFACE_HIT_WGSL(${b.group},${b.field},${b.grid},${b.imprints},${b.instances},${!!b.feedback},${b.near ? 'near,' : ''}${light},${filterableMip}${b.visualize ? ',visualize' : ''})`,
    [
      surfaceHitImprintsWgsl(b, light),
      worldFieldTraceWgsl(b.group, b.field, filterableMip, b.near),
      globalObjectGridReadWgsl(b.group, b.field, b.grid, filterableMip),
    ],
    `struct ScHitSurface{radiance:vec3f,face:vec3f,valid:bool,instance:u32,}
/** What the imprints of the objects round a hit gave before they are divided (\`scEvaluate\`): the accumulator, the hit's face, the object of the grid whose imprints gave the most weight, and the factor the light fades by. */
struct ScHitTaken{taken:ScAccum,face:vec3f,instance:u32,factor:f32,}
/** The imprints of the objects of the grid cell round the march \`hit\` of the ray from \`origin\` along \`dir\` sampled into one accumulator, until they gave the weight 0.9 (\`scGlobalHit\` divides it). */
fn scGlobalTaken(origin:vec3f,dir:vec3f,hit:GdfTraceResult,spread:f32,fade:bool,startedInside:f32,hiRes:bool)->ScHitTaken{
 let world=origin+dir*hit.hitTime;
 let translated=gdfTranslated(world);
 let face=gdfNormal(translated,hit.clipmap,-dir);
 let voxel=gdfView.centerExtent[hit.clipmap].w*gdfView.texel;
 var factor=select(1.0,smoothstep(1.5*voxel,2.0*voxel,hit.hitTime),fade);
 if(hit.hitTime<=startedInside){factor=0.0;}
 var out=ScHitTaken(scAccumulator(),face,0xffffffffu,factor);
 if(!(factor>0.0)){return out;}
 let cell=gdfObjectGridCellOf(translated+face*voxel,hit.clipmap);
 // The march's hit sits \`expand\` past the surface: the imprints are read half of it nearer.
 let imprintAt=world+dir*0.5*hit.expand;
 var best=0.0;
 for(var k=0u;k<${GRID_CELL_SIZE}u;k++){
  if(!gdfGridValid(cell[k])){break;}
  let own=gdfGridInstance(cell[k]);
  let before=out.taken.weightSum;
  scSampleMeshImprints(scPlacementMeshImprints(scHitPlacement(own)),imprintAt,face,spread*hit.hitTime,${IMPRINT_RANGE_IN_VOXELS}.0*voxel,hiRes,&out.taken);
  if(out.taken.weightSum-before>best){best=out.taken.weightSum-before;out.instance=own;}
  if(out.taken.weightSum>=0.9){break;}
 }
 return out;
}
/** The surface the march \`hit\` of the ray from the world point \`origin\` along \`dir\` met: its light, its face, whether the cache gave
 *  any, and the object of the grid whose imprints gave the most weight to it (all ones where none gave any), as the grid names it: the rank of the cut's placement, as a hit of the scene's triangles names it (\`StHit.object\`), or an HLOD cell's stand-in by its own id
 *  (\`STAND_IN_OBJECT\`). \`scHitPose\` gives the placement that carries the hit's speed. \`spread\` is the tangent of the angle of the ray's cone, \`hiRes\` whether the finest pages are read, \`coord\` the pixel the
 *  feedback is written for. */
fn scGlobalHit(origin:vec3f,dir:vec3f,hit:GdfTraceResult,spread:f32,fade:bool,startedInside:f32,hiRes:bool,coord:vec2u)->ScHitSurface{
 let found=scGlobalTaken(origin,dir,hit,spread,fade,startedInside,hiRes);
 if(!(found.factor>0.0)){return ScHitSurface(vec3f(0.0),found.face,false,0xffffffffu);}
 let light=scEvaluate(found.taken,coord,hiRes);
 return ScHitSurface(found.factor*light.radiance,found.face,light.valid,found.instance);
}`,
  )
}
