import { wgslBlock, wgslFn } from '../../../../../math/src/wgsl/decl.ts'
import { octBytesDecode, octEncode } from '../../../../../math/src/wgsl/octahedral.ts'
import { PIXEL_MODEL, pixelModelOf } from '../../../materials/surface/pixelModel.ts'
import { SUBSURFACE_FLAG } from '../../../materials/surface/subsurface.ts'
import { SURFACE_MODEL_MASK, MODEL_FLAG } from '../../../materials/surface/surfaceModelWord.ts'
import { WORLD_AT_WGSL } from '../../../lighting/deferred/worldAtWgsl.ts'
import { CACHE_WORDS_WGSL } from '../../../lighting/bounce/cache/cacheWordsWgsl.ts'
import { CACHE_DITHER_MOST } from '../../../lighting/bounce/gridWgsl.ts'
import {
  PDF_BALL_WORD,
  PDF_LOBE_WORDS,
  VIEW_PROBE_FORMATS as F,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'

/**
 * THE WAY FROM A PIXEL TO A PROBE ON SCREEN (#1598): whether a probe stands on the pixel's surface as the image shows it, which the
 * plane test (`spWeights`) cannot tell — it weighs a distance to the pixel's plane, never the way to it. The image's surface is read at
 * `SP_WAY_POINTS` points along the way from the pixel to the probe's pixel, the probe's own point last (`spOnSurfaceOnScreen`): a
 * probe stands on it where that surface moves off the pixel's plane by no more from one point to the next than `SP_WAY_SLOPE` of the
 * pixel's footprints a pixel of the way (a surface turned under some 63° from the pixel's plane) and the way crosses no sky. A probe
 * behind a step — a car's wheel under its bumper for a pixel of its rear face, a recess, an object behind — is not on it, however near
 * its plane. Only a probe off the pixel's plane by more than one step's most can be behind one (`spWayCanFail`): where many probes are
 * tested (`spCoversSample`), the way is read past that test alone — and past the same test on the image's own plane (`spDepthNormal`,
 * the depth's normal): the shading normal of a surface with a relief map, or of one seen at a slant, puts a probe on that very surface
 * off its plane, and a slant of a few degrees past the walk's own on a road seen far off failed it — the probes of the road taken for
 * ones behind a step, its samples given adaptive probes up to the atlas's room. The integration walks no way but the lone probe's
 * (`spPickProbes`): the probes behind its surface weigh less by their plane weight (`spBehind`, the image's normal turned to the eye,
 * `spEyeNormal`). Reads the depth (`hizOpaqueDepth`) and the points (`worldAt`) the kernel binds.
 */
export const spWay = wgslBlock(
  'spWay',
  [WORLD_AT_WGSL],
  `const SP_WAY_POINTS:u32=16u;
const SP_WAY_SLOPE:f32=2.0;
/** The way from the pixel \`pixel\` (its point \`P\` at the device depth \`z\`) to the pixel \`to\`: its length in pixels, and the most the
 *  surface may move off the pixel's plane from one of its points to the next — the pixel's footprint is the world's size of a pixel beside it. */
struct SpWay{pixels:f32,most:f32,}
fn spWayTo(pixel:vec2u,P:vec3f,z:f32,to:vec2u)->SpWay{
 let pixels=length(vec2f(to)-vec2f(pixel));
 let footprint=distance(worldAt(vec2f(pixel)+vec2f(1.5,0.5),z),P);
 return SpWay(pixels,SP_WAY_SLOPE*footprint*pixels/f32(SP_WAY_POINTS));
}
/** Whether the probe at \`Q\` could lie behind a step on the way \`way\` from the pixel at \`P\` (normal \`N\`): off its plane by more than one step's most. */
fn spWayCanFail(way:SpWay,P:vec3f,N:vec3f,Q:vec3f)->bool{
 return way.pixels>=1.0&&!(abs(dot(Q-P,N))<=way.most);
}
/** The normal of the image's surface at the pixel \`pixel\` (point \`P\`, device depth \`z\`): the cross of its two tangents, each toward the
 *  neighbour along its axis whose depth lies nearer the pixel's (the one on its surface), turned to the side of the shading normal \`N\`;
 *  \`N\` itself where the depth gives none (the image's edge, the sky on both sides). */
fn spDepthNormal(pixel:vec2u,P:vec3f,z:f32,N:vec3f)->vec3f{
 let p=vec2i(pixel);
 let right=hizOpaqueDepth(p+vec2i(1,0));
 let left=hizOpaqueDepth(p-vec2i(1,0));
 let down=hizOpaqueDepth(p+vec2i(0,1));
 let up=hizOpaqueDepth(p-vec2i(0,1));
 let x=select(-1.0,1.0,abs(right-z)<=abs(left-z));
 let y=select(-1.0,1.0,abs(down-z)<=abs(up-z));
 let alongX=(worldAt(vec2f(pixel)+vec2f(0.5+x,0.5),select(left,right,x>0.0))-P)*x;
 let alongY=(worldAt(vec2f(pixel)+vec2f(0.5,0.5+y),select(up,down,y>0.0))-P)*y;
 let n=cross(alongX,alongY);
 let squared=dot(n,n);
 if(!(squared>0.0)||!(squared<3.0e38)){return N;}
 let g=n*inverseSqrt(squared);
 return select(g,-g,dot(g,N)<0.0);
}
/** The image's own normal at the pixel \`pixel\` (\`spDepthNormal\`) turned to the eye: the side of its surface the image shows, which the plane
 *  weight's term for a probe behind it reads (\`spBehind\`). */
fn spEyeNormal(pixel:vec2u,P:vec3f,z:f32,N:vec3f)->vec3f{
 let n=spDepthNormal(pixel,P,z,N);
 return select(n,-n,dot(n,viewToEye(P))<0.0);
}
/** Whether the probe at \`Q\` could lie behind a step on the way \`way\` from the pixel \`pixel\` at \`P\` (shading normal \`N\`, device depth \`z\`): off
 *  the shading plane by more than one step's most (\`spWayCanFail\`), and off the image's own plane as well (\`spDepthNormal\`, read only past the first). */
fn spWayCanFailSeen(way:SpWay,pixel:vec2u,P:vec3f,N:vec3f,z:f32,Q:vec3f)->bool{
 return spWayCanFail(way,P,N,Q)&&spWayCanFail(way,P,spDepthNormal(pixel,P,z,N),Q);
}
/** Whether the probe at the pixel \`to\` and the point \`Q\` stands on the surface of the pixel \`pixel\` (point \`P\`, normal \`N\`, device depth \`z\`) as the image shows it. */
fn spOnSurfaceOnScreen(pixel:vec2u,P:vec3f,N:vec3f,z:f32,to:vec2u,Q:vec3f)->bool{
 let way=spWayTo(pixel,P,z,to);
 if(way.pixels<1.0){return true;}
 let here=vec2f(pixel);
 let along=vec2f(to)-here;
 let plane=dot(P,N);
 let probe=dot(Q,N)-plane;
 var before=0.0;
 var last=vec2f(-1.0);
 for(var k=1u;k<=SP_WAY_POINTS;k++){
  var off=probe;
  if(k<SP_WAY_POINTS){
   let texel=floor(here+along*(f32(k)/f32(SP_WAY_POINTS)));
   // A point on the texel of the one before it reads the same surface: a step of nothing, not read again.
   if(all(texel==last)){continue;}
   last=texel;
   let depth=hizOpaqueDepth(vec2i(texel));
   if(!(depth>0.0)){return false;}
   off=dot(worldAt(texel+vec2f(0.5),depth),N)-plane;
  }
  if(!(abs(off-before)<=way.most)){return false;}
  before=off;
 }
 return true;
}`,
)

/**
 * THE WEIGHTS OF THE PROBES ROUND A PIXEL: bilinear between the four probes' pixels — the pixel's place cut to a whole pixel once the
 * tile's jitter is in —, each corner's by how near its plane the pixel's point lies
 * — `exp2(scale · (distance / depth)²)`, the scale the parameters'. A kernel that reads them names the uniform probes it
 * reads (`spCornerProbe(tile)`: a record, or the surface's own where the record is not made yet) beside this block.
 */
export const spWeights = wgslBlock(
  'spWeights',
  [],
  `/** The scale of the depth weight of a pixel: the foliage's where it has backface diffuse light, else the plane's. */
fn spDepthWeight(foliage:bool)->f32{return select(sp.weights.x,sp.foliage.z,foliage);}
/**
 * THE PROBE BEHIND THE PIXEL'S SURFACE (#1598): the plane weight's term more for a probe at \`Q\` behind the surface of the pixel at \`P\` (view
 * depth \`depth\`) along the view — on the far side of the image's own plane there, \`seen\` its normal turned to the eye (\`spEyeNormal\`) — by
 * more than \`SP_BEHIND_TOLERANCE\` of the depth: \`SP_BEHIND_SCALE\` times the square of what it lies past it, over the depth, added to the
 * plane's own (\`spInterpolation\`, \`spAdaptiveWeight\`, times the plane's scale). A van's rear face at 47 m read the probe of its wheel
 * 47 cm behind it under the bumper at about half the weight of its own (a hundredth of the depth off its plane): with the term, at 2^-9 of it.
 * A probe in front of the plane — a wall over the floor, the face's probe for a pixel of the wheel — or on it, a slanted road's or a
 * relief-mapped face's own (the image's plane, not the shading normal's), or behind it by no more than the tolerance — a gently rounded
 * body — weighs as before; one behind a convex edge, past the tolerance, weighs less, as the wheel's. \`seen\` none: no term (a sheet's
 * pixel, lit from its back; the placement's samples).
 */
const SP_BEHIND_TOLERANCE:f32=0.005;
const SP_BEHIND_SCALE:f32=32.0;
fn spBehind(Q:vec3f,P:vec3f,seen:vec3f,depth:f32)->f32{
 let past=max(-dot(Q-P,seen)/depth-SP_BEHIND_TOLERANCE,0.0);
 return SP_BEHIND_SCALE*past*past;
}
/** The weights of the four uniform probes of the tile round a pixel: \`w\`, each by its plane, its place among them and,
 *  where \`seen\` is the image's normal, how far behind the pixel's surface it lies (\`spBehind\`); \`fallback\`, by a gentler
 *  plane alone, for a pixel the first leaves bare; \`near\`, by its place alone, each probe on a lit surface, for a pixel both
 *  leave bare (\`spPickProbes\`); \`blend\`, the place alone, whatever the probe; \`tile\`, the first probe's tile. The place is
 *  bilinear between the probes' own pixels (the tile's corner past its jitter): a probe weighs whole at its pixel and
 *  nothing at its neighbours', so that a pixel's light, read from them alone, is continuous across every tile's border
 *  wherever the probes on its plane hold its border. */
struct SpWeights{w:vec4f,fallback:vec4f,near:vec4f,blend:vec4f,tile:vec2u,}
fn spInterpolation(pixel:vec2u,P:vec3f,N:vec3f,depth:f32,foliage:bool,seen:vec3f)->SpWeights{
 let size=vec2f(sp.size.xy);
 let full=floor(clamp(vec2f(pixel)-vec2f(spTileJitter(sp.mode.x)),vec2f(0.0),size-vec2f(1.0)));
 let last=max(sp.grid.xy,vec2u(2u))-vec2u(2u);
 let tile=min(vec2u(full/f32(sp.size.z)),last);
 let bilinear=saturate((full-vec2f(tile*sp.size.z))/f32(sp.size.z));
 let edge=sp.grid.xy-vec2u(1u);
 let a=spCornerProbe(tile);
 let b=spCornerProbe(min(tile+vec2u(1u,0u),edge));
 let c=spCornerProbe(min(tile+vec2u(0u,1u),edge));
 let e=spCornerProbe(min(tile+vec2u(1u,1u),edge));
 let plane=dot(P,N);
 let away=vec4f(abs(dot(a.P,N)-plane),abs(dot(b.P,N)-plane),abs(dot(c.P,N)-plane),abs(dot(e.P,N)-plane))/depth;
 let relative=away*away;
 let behind=vec4f(spBehind(a.P,P,seen,depth),spBehind(b.P,P,seen,depth),spBehind(c.P,P,seen,depth),spBehind(e.P,P,seen,depth));
 let valid=vec4<bool>(a.depth>0.0,b.depth>0.0,c.depth>0.0,e.depth>0.0);
 let blend=vec4f(
  (1.0-bilinear.y)*(1.0-bilinear.x),(1.0-bilinear.y)*bilinear.x,
  bilinear.y*(1.0-bilinear.x),bilinear.y*bilinear.x);
 let depthWeights=select(vec4f(0.0),exp2(spDepthWeight(foliage)*(relative+behind)),valid);
 let fallbackWeights=select(vec4f(0.0),exp2(sp.weights.y*relative),valid);
 return SpWeights(blend*depthWeights,blend*fallbackWeights,select(vec4f(0.0),blend,valid),blend,tile);
}
/** The weights of a probe of world point \`probe\` by the plane alone, for a pixel: its plane's and how far behind the pixel's surface it
 *  lies (\`spBehind\`, where \`seen\` is the image's normal), as the uniform ones'; the fallback's, by the gentler plane alone, in \`y\`. */
fn spPlaneWeights(P:vec3f,N:vec3f,depth:f32,foliage:bool,probe:vec3f,seen:vec3f)->vec2f{
 let away=abs(dot(probe,N)-dot(P,N))/depth;
 let relative=away*away;
 return vec2f(exp2(spDepthWeight(foliage)*(relative+spBehind(probe,P,seen,depth))),exp2(sp.weights.y*relative));
}
/** The weight of an adaptive probe at pixel \`probePixel\`, of world point \`probe\`, for a pixel: by its plane (\`spPlaneWeights\`) and its
 *  nearness along the nearer axis of the tile's side — what the placement covers a sample by. */
fn spAdaptiveWeight(pixel:vec2u,P:vec3f,N:vec3f,depth:f32,foliage:bool,probePixel:vec2u,probe:vec3f,seen:vec3f)->vec2f{
 let across=abs(vec2f(probePixel)-vec2f(pixel));
 let corner=1.0-saturate(min(across.x,across.y)/f32(sp.size.z));
 return spPlaneWeights(P,N,depth,foliage,probe,seen)*corner;
}`,
)

/**
 * The surface a pixel shows, as every view-probe kernel reads it: the image's depth through the depth
 * pyramid's first level (`hizOpaqueDepth`), the normal and the surface flags at `normals` and `flags`
 * of group 0. A pixel is lit when a surface was drawn there (a depth above zero: reverse-Z) of a model that
 * the light reaches — the physical, diffuse and toon ones — and its normal is one. `z` is its device depth; `hair` whether its
 * shading model is the hair's; `foliage` whether it has backface diffuse light (a thin double-sided sheet or a subsurface material), which
 * sets its depth weights, its pdf lobe and its history apart; `backface` whether it gathers that light (a sheet, where the setting asks).
 */
export const spSurface = (normals: number, flags: number) =>
  wgslBlock(
    `spSurface(${normals}, ${flags})`,
    [WORLD_AT_WGSL, pixelModelOf],
    `@group(0) @binding(${normals}) var sceneNormals:texture_2d<f32>;
@group(0) @binding(${flags}) var sceneFlags:texture_2d<u32>;
struct SpSurface{lit:bool,P:vec3f,N:vec3f,z:f32,hair:bool,foliage:bool,backface:bool,}
fn spSurfaceAt(pix:vec2u)->SpSurface{
 let coord=vec2i(pix);
 let z=hizOpaqueDepth(coord);
 let flags=textureLoad(sceneFlags,coord,0).r;
 let model=flags&${SURFACE_MODEL_MASK}u;
 let n=textureLoad(sceneNormals,coord,0).xyz;
 let facing=dot(n,n)>0.5;
 // A pixel with light through its back: a thin double-sided sheet, or a subsurface surface whatever its colour.
 let foliage=(flags&${SUBSURFACE_FLAG}u)!=0u||pixelModelOf(flags)==${PIXEL_MODEL.subsurface}u;
 let lit=z>0.0&&facing&&(model==${MODEL_FLAG.physical}u||model==${MODEL_FLAG.diffuse}u);
 return SpSurface(
  lit,worldAt(vec2f(pix)+vec2f(0.5),z),select(vec3f(0.0,0.0,1.0),normalize(n),facing),z,
  pixelModelOf(flags)==${PIXEL_MODEL.hair}u,foliage,spFlag(SP_FLAG_BACKFACE_DIFFUSE)&&foliage);
}`,
  )

/** The word of a probe's normal, speed and kind (`VIEW_PROBE_FORMATS.normal`): the normal as the octahedral pair `n · ½ + ½` on a byte each,
 *  rounded to the nearest of 255 steps as an 8-bit normalised write is, then the speed as a half float in the high half, without its sign
 *  and the last bit of its mantissa: the sign bit holds whether the surface has backface diffuse light, the last bit whether it is hair. */
export const spProbeWord = wgslFn(
  'spProbeWord',
  [octEncode],
  `fn spProbeWord(n:vec3f,speed:f32,foliage:bool,hair:bool)->u32{
 let q=vec2u(floor(clamp(octEncode(n)*0.5+0.5,vec2f(0.0),vec2f(1.0))*255.0+0.5));
 let kind=(pack2x16float(vec2f(speed,0.0))&0x7ffeu)|select(0u,0x8000u,foliage)|select(0u,1u,hair);
 return q.x|(q.y<<8u)|(kind<<16u);
}`,
)

/** The normal of a probe's word (`spProbeWord`): the pair of bytes back to `[-1, 1]` and unfolded, the unit vector. */
const spProbeNormal = wgslFn(
  'spProbeNormal',
  [octBytesDecode],
  'fn spProbeNormal(word:u32)->vec3f{return octBytesDecode(word,0u);}',
)

/** The speed of a probe's word (`spProbeWord`). */
const spProbeSpeed = wgslFn(
  'spProbeSpeed',
  [],
  'fn spProbeSpeed(word:u32)->f32{return unpack2x16float((word>>16u)&0x7ffeu).x;}',
)

/** The coefficients of the directions the pixels of a probe face, as a kernel reads them from the storage `brdfSh` at `binding`: the
 *  coefficient `k` of the probe `index` (`spPdfCoefficient`) is a half float of its group of words (`PDF_LOBE_WORDS`), two to a word.
 *  `spPdfWanted`: whether a pixel the probe stands for asks light along `d` — `d` above the horizon of one of their normals, as the
 *  ball round them tells (`PDF_BALL_WORD`): every normal lies within its radius of its centre, so `d` lies below the horizon of every
 *  one where it lies that far below the centre's plane (`d·c + r ≤ 0`). On a flat face the ball is its normal and the horizon is
 *  cut exactly, to the halves the record holds; across an edge or on a curve it keeps more, never less. */
export const spPdfLobes = (binding: number) =>
  wgslBlock(
    `spPdfLobes(${binding})`,
    [],
    `@group(0) @binding(${binding}) var<storage,read> brdfSh:array<u32>;
fn spPdfCoefficient(index:u32,k:u32)->f32{
 let pair=unpack2x16float(brdfSh[index*${PDF_LOBE_WORDS}u+(k>>1u)]);
 return select(pair.x,pair.y,(k&1u)==1u);
}
fn spPdfWanted(index:u32,d:vec3f)->bool{
 let centre=unpack2x16float(brdfSh[index*${PDF_LOBE_WORDS}u+${PDF_BALL_WORD}u]);
 let rest=unpack2x16float(brdfSh[index*${PDF_LOBE_WORDS}u+${PDF_BALL_WORD + 1}u]);
 return dot(d,vec3f(centre,rest.x))+rest.y>0.0;
}`,
  )

/** The probes' records as a kernel reads them: the world point and signed depth, the normal, speed and kind (`spReadProbe`). The
 *  points are a sampled texture, or, where `stored`, a texture read as the storage it is written through: none of the stage's
 *  sixteen sampled textures spent on it. */
export const spProbeRecords = (info: number, normal: number, stored = false) =>
  wgslBlock(
    `spProbeRecords(${info}, ${normal}, ${stored})`,
    [spProbeNormal, spProbeSpeed],
    `@group(0) @binding(${info}) var probeInfo:${stored ? `texture_storage_2d<${F.info},read>` : 'texture_2d<f32>'};
@group(0) @binding(${normal}) var probeNormal:texture_2d<u32>;
fn spReadProbe(atlas:vec2u)->SpProbe{
 let a=${stored ? 'textureLoad(probeInfo,vec2i(atlas))' : 'textureLoad(probeInfo,vec2i(atlas),0)'};
 let word=textureLoad(probeNormal,vec2i(atlas),0).x;
 return SpProbe(a.xyz,a.w,spProbeNormal(word),spProbeSpeed(word),(word>>31u)!=0u,((word>>16u)&1u)!=0u);
}
/** Whether what a ray of \`probe\` met moves against it, the one test of a moving ray, every stage's (\`speed\` the vectors' at a hit of the
 *  screen, the placement's at one of the field, a mesh or the triangles): their speeds differ by more than the setting's share of the probe's
 *  depth, a metre at least (\`sp.motion.x\`, \`viewProbeRelativeSpeedThreshold\`). */
fn spHitMoving(probe:SpProbe,speed:f32)->bool{return abs(probe.speed-speed)/max(probe.depth,1.0)>sp.motion.x;}`,
  )

/**
 * THE LIST OF THE PROBES ON A LIT SURFACE (`probeCounts`, at the binding `counts`): the adaptive probes placed, the probes listed, then the
 * index of each in the atlas, in the order the placement's threads reached the list (`spWriteProbe`). The kernels over the probes are
 * dispatched over its rows (`probeArgs`): the group or the texels at the place `place` stand for the probe the list holds there
 * (`spListedAtlas`), none past its end (`spListed`) — a test the same for a whole group. No kernel draws anything at a place of the list:
 * every noise, every write is at the probe's own place in the atlas, so the order the list was made in changes nothing.
 */
export const spListed = (counts: number) =>
  wgslBlock(
    `spListed(${counts})`,
    [],
    `@group(0) @binding(${counts}) var<storage,read> probeCounts:array<u32>;
fn spListed(place:vec2u)->bool{return place.x<sp.grid.x&&spIndexOf(place)<probeCounts[1];}
fn spListedAtlas(place:vec2u)->vec2u{return spAtlasOf(probeCounts[2u+spIndexOf(place)]);}`,
  )

/** The probes' records and `probeCounts` the adaptive probes placed (`spProbeLive`), and the record of a probe placed or an
 *  empty one where the index is past them (`spProbeOrDead`); the list of the probes on a lit surface (`spListed`). */
export const spProbes = (info: number, normal: number, counts: number) =>
  wgslBlock(
    `spProbes(${info}, ${normal}, ${counts})`,
    [spProbeRecords(info, normal), spListed(counts)],
    `fn spProbeLive(index:u32)->bool{
 return index<sp.counts.y+min(probeCounts[0],sp.grid.w);
}
fn spProbeOrDead(atlas:vec2u)->SpProbe{
 if(spProbeLive(spIndexOf(atlas))){return spReadProbe(atlas);}
 return SpProbe(vec3f(0.0),-1.0,vec3f(0.0),0.0,false,false);
}`,
  )

/**
 * THE RANGE THE SCREEN IS TRUSTED TO, and the scene is traced over: the distance the probe cache asks to be traced before it
 * is read (`spLocalReachBiased`, `CacheCoverage.minTrace`: twice the diagonal of the cell of the level that covers the point, drawn
 * by `random` where two levels share it: a probe's rays draw it with `spCacheDither`),
 * or the scene's limit where the cache is not read or covers none. A kernel names the bounce grid (`bounce`) beside this block.
 */
export const spReach = wgslBlock(
  'spReach',
  [CACHE_WORDS_WGSL],
  `fn spLocalReachBiased(P:vec3f,bias:u32,random:f32)->f32{
 if(!spFlag(SP_FLAG_CACHE)){return spMaxTrace();}
 let cover=cacheCoverageBiased(P,bias,random);
 return select(spMaxTrace(),min(spMaxTrace(),cover.minTrace),cover.valid);
}`,
)

/**
 * THE NUMBER THE PROBE CACHE'S LEVEL OF A PROBE IS DRAWN WITH this image (`spCacheDither`, the `random` of `cacheCoverage`): the
 * scalar blue noise of the tile the probe stands in (`spProbeTile`), one for all its rays — the reach they trace before the cache
 * (`spLocalReachBiased`), the cache they read (`spCacheGatherFacing`, `spCacheGather`) and the lobes they leave in it —, so that where two
 * levels share the answer (a level's edge, fading over a cell) each image's probes take one or the other by its share and the
 * pixels' history averages them. Drawn at nothing, a probe took the finer level up to its very edge and the coarser past it: at
 * the edge its rays traced twice as far and read cells twice as wide, a line of light round the eye at each level's edge, moving
 * with it. Held under `SP_CACHE_DITHER_MOST` (the mask holds one): a level whole inside the cube is always read, and the cells a probe may
 * read are the ones it marks (`MARK_PROBES_SHADER`: drawn at nothing and at that most). A kernel names the probes' pixels (`probePixels`)
 * and the blue noise beside it.
 */
export const SP_CACHE_DITHER = wgslBlock(
  'SP_CACHE_DITHER',
  [],
  `const SP_CACHE_DITHER_MOST:f32=${CACHE_DITHER_MOST};
fn spCacheDither(index:u32)->f32{return min(blueNoiseScalar(spProbeTile(index,probePixels[index]),sp.mode.w),SP_CACHE_DITHER_MOST);}`,
)
