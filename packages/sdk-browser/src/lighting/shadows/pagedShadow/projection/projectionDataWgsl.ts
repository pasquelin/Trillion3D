/**
 * The projection shader data (the host twin is in `projectionData.ts`) and the projection-side
 * page sampling helpers.
 *
 * `PagedShadowProjectionRecord` is the exact memory record (`PAGED_SHADOW_PROJECTION_RECORD_BYTES`) — offsets in
 * `projectionData.ts`. Matrices are the engine's column-major ones, WGSL's mat4x4f: `M * v`
 * transforms a column vector and `M[i][j]` is column i, row j.
 *
 * Declarations:
 * - `PAGED_SHADOW_PROJECTION_RECORD_WGSL`: the raw struct alone, which a stage that reads the record by a
 *   binding of its own (the software raster's, `renderSoftwareWgsl.ts`) lists without the handle.
 * - `PAGED_SHADOW_PROJECTION_DATA_WGSL`: the raw and decoded structs and the decode (no bindings), and the
 *   helpers every pass shares, each the one text of its maths: the clipmap level and distance, the
 *   cube face, a view's depth from device depth, a pixel's world size and a local map's pixel
 *   footprint, a sun's back face and a local light's (`../facesAwayWgsl.ts`).
 * - `PAGED_SHADOW_PROJECTION_DATA_READ_WGSL`: `pagedShadowProjectionOf(handle)`, through the module's
 *   `pagedShadowProjectionData` binding.
 * The page sampling is `projectionSampleWgsl.ts`'s.
 */
import { PAGED_SHADOW_CONSTANTS_WGSL } from '../constants.ts'
import { pagedShadowFacesAwayFromLocal } from '../facesAwayWgsl.ts'
import { PAGED_SHADOW_HANDLE_WGSL } from '../pageTableWgsl.ts'
import { wgslBlock, wgslFn } from '../../../../../../math/src/wgsl/decl.ts'

/** The fields of a map's record (`PagedShadowProjectionRecord`), in memory order, as `name:type`: the one
 *  list the record's struct, the decoded struct's first members and the decode's copy are made from
 *  (`projectionData.ts` lays the same words). */
const RECORD_FIELDS = (
  'lightKind:u32 emitterSize:f32 finestMip:u32 mapLevel:i32 lightViewToClip:mat4x4f ' +
  'lightDirection:vec3f levelsLeft:i32 planesToMapUv:mat4x4f shiftedToMapUv:mat4x4f ' +
  'originShiftHigh:vec3f flags:u32 originShiftLow:vec3f levelBias:f32 clipmapOrigin:vec3f ' +
  'ditherTexels:f32 cornerSteps:vec2i lightRange:f32 tableOrigin:u32 wpoThreshold:f32 ' +
  'prevMapId:u32 prevTableOrigin:u32 prevShiftedToClip:mat4x4f prevClipDepth:vec4f prevFinestMip:u32 viewSlot:u32 dynamicDepthCullRange:vec2f'
).split(' ')
const recordMembers = RECORD_FIELDS.map((field) => ` ${field},`).join('\n')
const recordCopy = RECORD_FIELDS.map((field) => {
  const [name] = field.split(':')
  return ` r.${name}=raw.${name};`
}).join('\n')

export const PAGED_SHADOW_PROJECTION_RECORD_WGSL = wgslBlock(
  'PAGED_SHADOW_PROJECTION_RECORD_WGSL',
  [],
  `
struct PagedShadowProjectionRecord{
${recordMembers}
}
`,
)

/** The shifted-to-clip matrix of a map, from its record's shiftedToMapUv
 *  (the clip-to-UV scale and bias inverted: x = 2u − w, y = w − 2v, z and w kept). */
export const pagedShadowShiftedToClip = wgslFn(
  'pagedShadowShiftedToClip',
  [],
  `fn pagedShadowShiftedToClip(uv:mat4x4f)->mat4x4f{
 var m:mat4x4f;
 for(var k=0u;k<4u;k++){
  let c=uv[k];
  m[k]=vec4f(2.0*c.x-c.w,c.w-2.0*c.y,c.z,c.w);
 }
 return m;
}`,
)

/** The view depth of a device depth (reverse-Z), from a view's transform words `t` (`pagedShadowWriteDepthFromDeviceZ`). */
export const pagedShadowViewDepthOfDeviceZ = wgslFn(
  'pagedShadowViewDepthOfDeviceZ',
  [],
  'fn pagedShadowViewDepthOfDeviceZ(deviceZ:f32,t:vec4f)->f32{return deviceZ*t.x+t.y+1.0/(deviceZ*t.z-t.w);}',
)

export const PAGED_SHADOW_PROJECTION_DATA_WGSL = wgslBlock(
  'PAGED_SHADOW_PROJECTION_DATA_WGSL',
  [
    pagedShadowViewDepthOfDeviceZ,
    PAGED_SHADOW_CONSTANTS_WGSL,
    PAGED_SHADOW_HANDLE_WGSL,
    PAGED_SHADOW_PROJECTION_RECORD_WGSL,
    pagedShadowFacesAwayFromLocal,
    pagedShadowShiftedToClip,
  ],
  `
struct PagedShadowProjectionData{
${recordMembers}
 handle:PagedShadowHandle,
 uncached:bool,
 lightUnseen:bool,
 coarseLevel:bool,
 useCover:bool,
 coarseDynamicCached:bool,
 firstPerson:bool,
 distant:bool,
}
/** Decodes the raw record into the projection data struct. */
fn pagedShadowUnpackProjection(raw:PagedShadowProjectionRecord,h:PagedShadowHandle)->PagedShadowProjectionData{
 var r:PagedShadowProjectionData;
 r.handle=h;
${recordCopy}
 r.uncached=(r.flags&PAGED_SHADOW_MAP_UNCACHED)!=0u;
 r.lightUnseen=(r.flags&PAGED_SHADOW_MAP_UNSEEN)!=0u;
 r.coarseLevel=(r.flags&PAGED_SHADOW_MAP_COARSE)!=0u;
 r.useCover=(r.flags&PAGED_SHADOW_MAP_COVERAGE)!=0u;
 r.coarseDynamicCached=(r.flags&PAGED_SHADOW_MAP_COARSE_KEEPS_DYNAMIC)!=0u;
 r.firstPerson=(r.flags&PAGED_SHADOW_MAP_FIRST_PERSON)!=0u;
 r.distant=(r.flags&PAGED_SHADOW_MAP_DISTANT)!=0u;
 return r;
}
/** The difference of two high/low pairs, demoted to f32: the high parts subtract, the low parts are added. */
fn pagedShadowSubtractHighLow(aHigh:vec3f,aLow:vec3f,bHigh:vec3f,bLow:vec3f)->vec3f{
 let h=aHigh-bHigh;
 let l=aLow-bLow;
 return h+l;
}
/** A point given as a high and a low part (\`high\`, \`low\`), in the shifted space of map \`pd\`: the high parts add,
 *  the low parts are added. */
fn pagedShadowShiftedCentre(high:vec3f,low:vec3f,pd:PagedShadowProjectionData)->vec3f{
 return (high+pd.originShiftHigh)+(low+pd.originShiftLow);
}
/** The clipmap level of a distance (squared, in world units², converted to cm²). */
fn pagedShadowLevelOfDistanceSq(distSqToOrigin:f32)->f32{
 return log2(distSqToOrigin*(PAGED_SHADOW_CM_PER_UNIT*PAGED_SHADOW_CM_PER_UNIT))*0.5;
}
/** The level a receiver's distance asks before its map's own bias, \`extraBias\` levels coarser (the depth of
 *  field's): the one sum of the marking and of the read, in one order, so that a mark is never a rounding
 *  finer than the read that follows it. */
fn pagedShadowStartLevel(distSqToOrigin:f32,extraBias:f32)->f32{return pagedShadowLevelOfDistanceSq(distSqToOrigin)+extraBias;}
/** The index, from the first map of a clipmap whose first level is \`mapLevel\`, of the map the biased level
 *  \`level\` falls in: the first for a level before it. */
fn pagedShadowClipmapIndexOfLevel(mapLevel:i32,level:f32)->i32{return i32(max(0.0,level-f32(mapLevel)));}
/** viewOriginShift* is the view's origin shift (high/low). */
fn pagedShadowDistanceSqToOrigin(base:PagedShadowProjectionData,shiftedPosition:vec3f,viewOriginShiftHigh:vec3f,viewOriginShiftLow:vec3f)->f32{
 let toMapShift=pagedShadowSubtractHighLow(base.originShiftHigh,base.originShiftLow,viewOriginShiftHigh,viewOriginShiftLow);
 let shiftedOrigin=-base.clipmapOrigin+toMapShift;
 let d=shiftedPosition+shiftedOrigin;
 return dot(d,d);
}
/** The cube face: the largest axis. */
fn pagedShadowCubeFace(d:vec3f)->u32{
 if(abs(d.x)>=abs(d.y)&&abs(d.x)>=abs(d.z)){return select(1u,0u,d.x>0.0);}
 else if(abs(d.y)>abs(d.z)){return select(3u,2u,d.y>0.0);}
 return select(5u,4u,d.z>0.0);
}
/** The world size of a pixel at a view depth, the narrower of its two spans, for a view of
 *  \`viewToClip\` (looking down +z) drawn at \`viewSize\` pixels. */
fn pagedShadowPixelWorldSize(sceneDepth:f32,viewToClip:mat4x4f,viewSize:vec2f)->f32{
 let pixelSpan=1.0/(viewSize*vec2f(viewToClip[0][0],viewToClip[1][1]));
 let pixelSpanMin=min(pixelSpan.x,pixelSpan.y);
 let depthToSpan=sceneDepth*viewToClip[2][3]+viewToClip[3][3];
 return depthToSpan*pixelSpanMin;
}
/** The footprint of a pixel in a local light's map, for a view of \`viewToClip\` (looking down
 *  +z) drawn at \`viewSize\` pixels. */
fn pagedShadowLocalPixelFootprint(pd:PagedShadowProjectionData,pointInMap:vec3f,sceneDepth:f32,viewToClip:mat4x4f,viewSize:vec2f)->f32{
 let pixelWorld=pagedShadowPixelWorldSize(sceneDepth,viewToClip,viewSize);
 let mapUvz=pd.shiftedToMapUv*vec4f(pointInMap,1.0);
 let pixelClip4=pd.lightViewToClip*vec4f(pixelWorld,0.0,mapUvz.w,1.0);
 let pixelClip=abs(pixelClip4.x/pixelClip4.w);
 return pixelClip*f32(2u*PAGED_SHADOW_LEVEL0_TEXELS);
}
/** Whether the normal faces away from a sun of this angular radius. */
fn pagedShadowFacesAwayFromSun(normal:vec3f,lightDirection:vec3f,emitterSize:f32)->bool{
 // Declared: the least margin past the sun's terminator, sin α = 0.1 (5.7°), before a point counts
 // as facing away: a normal smoothed across the terminator is not culled.
 let terminatorSin=0.1;
 let emitterSin=max(abs(emitterSize),terminatorSin);
 return dot(normal,lightDirection)< -emitterSin;
}
`,
)

/** Reads a map's projection data, through the module's `pagedShadowProjectionData` binding. */
export const PAGED_SHADOW_PROJECTION_DATA_READ_WGSL = wgslBlock(
  'PAGED_SHADOW_PROJECTION_DATA_READ_WGSL',
  [PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_HANDLE_WGSL, PAGED_SHADOW_PROJECTION_DATA_WGSL],
  `
fn pagedShadowProjectionOf(h:PagedShadowHandle)->PagedShadowProjectionData{return pagedShadowUnpackProjection(pagedShadowProjectionData[h.id],h);}
/** The resolution bias of the map of \`base\`'s clipmap that the biased level \`level\` falls in, read from
 *  that map's record alone; \`base\`'s own past the levels the clipmap holds. */
fn pagedShadowClipmapLevelBias(base:PagedShadowProjectionData,level:f32)->f32{
 let clipmapIndex=pagedShadowClipmapIndexOfLevel(base.mapLevel,level);
 if(clipmapIndex<base.levelsLeft){return pagedShadowProjectionData[u32(i32(base.handle.id)+clipmapIndex)].levelBias;}
 return base.levelBias;
}
`,
)

/** The cell of the level `hop` coarser than a clipmap level that covers its level-0 page `page`: the
 *  page less the first level's corner (`firstSteps`, the `cornerSteps` of its record, a quarter of the
 *  level-0 pages each), plus the coarser level's, scaled by `hop` levels, then shifted down by `shift`
 *  (the cell in pages when it is `hop`, in halves of a page when it is `hop` less one). Negative
 *  where the page lies off the coarser level, whose shift keeps the sign. */
export const PAGED_SHADOW_COARSER_LEVEL_CELL_WGSL = wgslFn(
  'pagedShadowCoarserLevelCell',
  [PAGED_SHADOW_CONSTANTS_WGSL],
  `fn pagedShadowCoarserLevelCell(page:vec2i,firstSteps:vec2i,levelSteps:vec2i,hop:u32,shift:u32)->vec2i{
 let quarterPages=i32(PAGED_SHADOW_LEVEL0_PAGES>>2u);
 return (page-quarterPages*firstSteps+((quarterPages*levelSteps)<<vec2u(hop)))>>vec2u(shift);
}`,
)
