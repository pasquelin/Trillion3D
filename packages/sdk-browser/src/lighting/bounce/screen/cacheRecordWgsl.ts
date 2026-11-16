import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'

/**
 * THE GATHER A SCREEN PROBE'S RAYS SHARE (#1598): a ray the near stages left reads the radiance cache through the eight world probes round
 * its probe's point, on the side of its surface (`spCacheGatherFacing`, `cacheReadWgsl.ts`), the same eight for every ray of a probe on a
 * surface — a leaf's excepted, whose rays leave by either face. The importance pass gathers them once for the probe (`genRays`, its
 * workgroup's lanes) and keeps them in two words of four (`spCacheRecordWords`): the eight slots plus one, the level held plus one in the
 * high byte of the last — the cell table holds a slot as a float, whole below 2^24 (`rgba32float`), so that byte is free. A ray makes the
 * gather again from them (`spCacheFromRecord`): the slots and the level as kept; the fractions, the probes' places and their move into the
 * surface's plane by the gather's own instructions on the same inputs (the probe's point and normal, the level), so `cacheNow` holds the
 * numbers the ray's own gather held, bit for bit. A ray reads two texels where its own gather read the table four or five times and walked
 * the levels. A program that names it declares the cache's read (`spCacheRead`).
 */
export const SP_CACHE_RECORD = wgslBlock(
  'SP_CACHE_RECORD',
  [],
  `fn spCacheRecordWords()->array<vec4u,2>{
 let c=cacheNow.corner;
 return array<vec4u,2>(vec4u(c[0],c[1],c[2],c[3]),vec4u(c[4],c[5],c[6],c[7]|(cacheNow.levelHeld<<24u)));
}
fn spCacheFromRecord(words:array<vec4u,2>,P:vec3f,N:vec3f){
 for(var lane=0u;lane<8u;lane++){cacheNow.corner[lane]=words[lane/4u][lane%4u]&0xffffffu;}
 cacheNow.levelHeld=words[1].w>>24u;
 if(cacheNow.levelHeld==0u){return;}
 let level=cacheNow.levelHeld-1u;
 let under=spCacheUnder(P,N);
 cacheNow.alpha=probeFraction(level,under);
 let spacing=bounce.levels[level].spacing;
 let bottom=probeBottomCell(level,under);
 for(var lane=0u;lane<8u;lane++){
  if(cacheNow.corner[lane]==0u){continue;}
  let place=probePosition(bottom+vec3i(vec3u(lane&1u,(lane>>1u)&1u,(lane>>2u)&1u)),spacing);
  cacheNow.place[lane]=place-N*dot(place-under,N);
 }
}`,
)
