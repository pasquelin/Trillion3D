import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { SP_HISTORY_TILE } from './historyTileWgsl.ts'

/**
 * THE MOVER'S LEVEL (#1598): the light a mover gives or hides at a probe of a still surface, over what the probe's directions held before
 * it came — measured each image, spread over the probes round it (`moverLevelSpreadWgsl.ts`), and carried into the pixels' history this
 * image and out of it the next (the temporal pass). No history is shortened and none ever holds a draw of the mover's few rays for
 * longer than the image it was drawn: the carry adds this image's level and takes the last image's out again.
 *
 * - MEASURED where a pose moved this image (`SP_FLAG_POSES_MOVING`) and the history is read (`SP_FLAG_MOVING_HISTORY`), by every uniform
 *   probe on a lit surface that does not stand on a mover itself (`spHitMoving` of none) — and not under the setting's history of every
 *   probe, which blends the mover's directions too (`SP_FLAG_PROBE_TEMPORAL`). A probe none of whose rays met a mover measures a level of
 *   none: a measure, which the spread counts.
 * - THE RECORD, `PROBE_LEVEL_WORDS` words a uniform probe, a buffer a turn (`ScreenProbeResources.levels`): its stamp (the view's frame
 *   index plus two, doubled — what tells this image's records from the last's and from stale ones —, bit 0 the spread's: its level is not
 *   none), its point, the nearest hit of its texels whose hit moves (`SP_LEVEL_FAR` where none), the mean light of its texels whose hit
 *   does not move (`still`: the background of a direction no history knows), the light gained and the light lost in its directions that
 *   meet the mover against their background (two sums in `SP_LEVEL_ONE`-ths of the brightest ray, a texel's share of the sphere times
 *   its cosine to the probe's normal, `spLevelFixed`), and its level once spread (three floats, in the units of the pixels' light).
 * - THE BACKGROUND of a direction: a texel some ray of which met a mover (the composite's code, negative) writes into the probes' radiance
 *   history what stood there before the mover came, never the mover's light (`spLevelBackground`), so that a direction the mover covers
 *   keeps it image after image, and gives it back at once where the mover leaves.
 */
export const PROBE_LEVEL_WORDS = 17

/** The words of the record: its stamp, point, nearest moving hit, still light, the light gained and lost, and its spread level. */
const RECORD = {
  point: 1,
  nearest: 4,
  still: 5,
  gained: 8,
  lost: 11,
  level: 14,
} as const

/** The record's layout, the stamp of an image's records (`spLevelStampOf`) and whether a record is this image's, which every program
 *  that reads one shares. */
export const SP_LEVEL_WORDS = wgslBlock(
  'SP_LEVEL_WORDS',
  [],
  `${wgslConsts({
    SP_LEVEL_WORDS: PROBE_LEVEL_WORDS,
    SP_LEVEL_AT_POINT: RECORD.point,
    SP_LEVEL_AT_NEAREST: RECORD.nearest,
    SP_LEVEL_AT_STILL: RECORD.still,
    SP_LEVEL_AT_GAINED: RECORD.gained,
    SP_LEVEL_AT_LOST: RECORD.lost,
    SP_LEVEL_AT_LEVEL: RECORD.level,
    // The greatest finite float's bits: the nearest moving hit of a probe none of whose hits moves.
    SP_LEVEL_FAR: 0x7f7fffff,
  })}
const SP_LEVEL_ONE:f32=16777216.0;
fn spLevelStampOf(frame:u32)->u32{return (frame+2u)<<1u;}
fn spLevelOf(stamp:u32,frame:u32)->bool{return (stamp>>1u)==(spLevelStampOf(frame)>>1u);}`,
)

/**
 * THE COMPOSITE'S PART (`levels` this turn's records), a group a probe: `spLevelHeld` says whether the light of the probe's surface is
 * carried this image — a still lit surface at an image where a pose moved —, its share of moving rays then held at none (no fast update,
 * no strong spatial filter, no moving probes' history: the rest's way, whose history the level's carry keeps right), unless every trace is
 * forced to move (`SP_FLAG_FORCE_MOVING`); `spLevelMeasures` whether the probe measures a level, a uniform one of those; `spLevelBegin`
 * empties the group's sums; each texel of a probe that measures gives its part (`spLevelTexel`: a texel whose hit
 * moves its nearest hit, one that does not and received a ray its light, the group's fixed-point words of it, and one to the count);
 * then the group's first thread writes the record (`spLevelWrite`): its stamp, point, nearest moving hit and mean still light, none gained
 * nor lost yet. A probe that measures none writes nothing: its record keeps a stamp of another image.
 */
export const spLevelRecord = (levels: number) =>
  wgslBlock(
    `spLevelRecord(${levels})`,
    [SP_LEVEL_WORDS],
    `@group(0) @binding(${levels}) var<storage,read_write> probeLevels:array<u32>;
var<workgroup> levelStill:array<atomic<u32>,4>;
var<workgroup> levelNearest:atomic<u32>;
fn spLevelStill(probe:SpProbe)->bool{
 let gated=spFlag(SP_FLAG_POSES_MOVING)&&spFlag(SP_FLAG_MOVING_HISTORY)&&!spFlag(SP_FLAG_PROBE_TEMPORAL);
 return gated&&probe.depth>0.0&&!spHitMoving(probe,0.0);
}
fn spLevelHeld(probe:SpProbe)->bool{return spLevelStill(probe)&&!spFlag(SP_FLAG_FORCE_MOVING);}
fn spLevelMeasures(probe:SpProbe,index:u32)->bool{return index<sp.counts.y&&spLevelStill(probe);}
fn spLevelBegin(lane:u32){
 if(lane<4u){atomicStore(&levelStill[lane],0u);}
 if(lane==4u){atomicStore(&levelNearest,SP_LEVEL_FAR);}
}
fn spLevelTexel(moves:bool,nearest:f32,sums:vec3u,received:bool){
 if(moves){
  atomicMin(&levelNearest,bitcast<u32>(max(nearest,0.0)));
  return;
 }
 if(!received){return;}
 atomicAdd(&levelStill[0],sums.x);
 atomicAdd(&levelStill[1],sums.y);
 atomicAdd(&levelStill[2],sums.z);
 atomicAdd(&levelStill[3],1u);
}
fn spLevelWrite(index:u32,probe:SpProbe){
 let at=index*SP_LEVEL_WORDS;
 let count=f32(atomicLoad(&levelStill[3]));
 let unscale=spMaxRay()*(f32(SP_RAYS)/4294967295.0)/max(count,1.0);
 let still=vec3f(f32(atomicLoad(&levelStill[0])),f32(atomicLoad(&levelStill[1])),f32(atomicLoad(&levelStill[2])))*unscale;
 probeLevels[at]=spLevelStampOf(sp.size.w);
 probeLevels[at+SP_LEVEL_AT_NEAREST]=atomicLoad(&levelNearest);
 for(var k=0u;k<3u;k++){
  probeLevels[at+SP_LEVEL_AT_POINT+k]=bitcast<u32>(probe.P[k]);
  probeLevels[at+SP_LEVEL_AT_STILL+k]=bitcast<u32>(still[k]);
  probeLevels[at+SP_LEVEL_AT_GAINED+k]=0u;
  probeLevels[at+SP_LEVEL_AT_LOST+k]=0u;
 }
}`,
  )

/**
 * THE TEMPORAL FILTER OF THE PROBES' PART (`levels` this turn's records): `spLevelMeasured` says whether probe `index` measures this image
 * (its record this image's); `spLevelBackground` is the background of texel `t` of `probe` (standing on pixel `pixel`) whose rays met a
 * mover at the code `code`: the mean of the last image's probes on its plane round where it stood whose texel's hit lay elsewhere than
 * the mover's (`spHitsAgree` false: they saw what stands behind or beside it), with the farthest of their codes; where none did — no
 * history, or every one saw the mover itself, as at the first image it moves — the probe's still light, the code 255. `spLevelAdd` adds
 * what the texel shows less that background to the probe's light gained or lost, along its normal. A program that names it declares the
 * probes' history (`historyRadiance`), its plane test (`spHistoryOnPlane`) and the hits' agreement (`spHitsAgree`).
 */
export const spLevelMeasure = (levels: number) =>
  wgslBlock(
    `spLevelMeasure(${levels})`,
    [SP_LEVEL_WORDS, SP_HISTORY_TILE],
    `@group(0) @binding(${levels}) var<storage,read_write> probeLevels:array<atomic<u32>>;
fn spLevelMeasured(index:u32)->bool{
 return index<sp.counts.y&&spLevelOf(atomicLoad(&probeLevels[index*SP_LEVEL_WORDS]),sp.size.w);
}
fn spLevelBackground(probe:SpProbe,pixel:vec2u,t:vec2u,code:f32,index:u32)->vec4f{
 var sum=vec3f(0.0);
 var total=0.0;
 var farthest=0.0;
 let tile=spHistoryTile(probe,pixel);
 for(var i=0u;i<4u&&tile.z>0.0;i++){
  let neighbour=spHistoryNeighbour(tile.xy,i);
  if(!spHistoryOnPlane(probe,neighbour)){continue;}
  let texel=textureLoad(historyRadiance,vec2i(neighbour*SP_GATHER+t),0);
  let word=u32(max(texel.w,0.0));
  let was=f32(word>>3u);
  if((word&7u)>0u&&was>0.0&&!spHitsAgree(was,code)){
   sum+=texel.rgb;
   total+=1.0;
   farthest=max(farthest,was);
  }
 }
 if(total>0.0){return vec4f(sum/total,farthest);}
 let at=index*SP_LEVEL_WORDS+SP_LEVEL_AT_STILL;
 let still=vec3u(atomicLoad(&probeLevels[at]),atomicLoad(&probeLevels[at+1u]),atomicLoad(&probeLevels[at+2u]));
 return vec4f(bitcast<vec3f>(still),255.0);
}
fn spLevelFixed(light:vec3f,cosine:f32)->vec3u{
 return vec3u(round(light/spMaxRay()*(cosine/f32(SP_GATHER*SP_GATHER))*SP_LEVEL_ONE));
}
fn spLevelAdd(index:u32,N:vec3f,t:vec2u,shown:vec3f,behind:vec3f){
 let at=index*SP_LEVEL_WORDS;
 let cosine=max(dot(equalAreaDecode((vec2f(t)+vec2f(0.5))/f32(SP_GATHER)),N),0.0);
 let gained=spLevelFixed(max(shown-behind,vec3f(0.0)),cosine);
 let lost=spLevelFixed(max(behind-shown,vec3f(0.0)),cosine);
 for(var k=0u;k<3u;k++){
  if(gained[k]>0u){atomicAdd(&probeLevels[at+SP_LEVEL_AT_GAINED+k],gained[k]);}
  if(lost[k]>0u){atomicAdd(&probeLevels[at+SP_LEVEL_AT_LOST+k],lost[k]);}
 }
}`,
  )
