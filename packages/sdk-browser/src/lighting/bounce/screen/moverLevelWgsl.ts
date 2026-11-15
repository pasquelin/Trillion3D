import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { SP_HISTORY_TILE } from './historyTileWgsl.ts'
import { spMoverCover } from './moverCoverWgsl.ts'

/**
 * THE MOVER'S LEVEL (#1598): the light a mover gives or hides at a probe of a still surface, over what the probe's directions held before
 * it came — measured each image a pose moves, spread over the probes round it (`moverLevelSpreadWgsl.ts`), and carried into the pixels'
 * history this image and out of it the next (the temporal pass). No history is shortened and none holds a draw of the mover's few rays.
 *
 * - WHERE: at an image the flag `SP_FLAG_MOVER_LEVEL` is up (`moverLevelMeasured`: a pose moved, the movers' clusters were listed this
 *   image, the history is read, neither the history of every probe nor every trace forced to move is asked). A probe on a lit surface that
 *   does not move (`spLevelHeld`: its speed none — a surface with no motion of its own, or one that did not move at all this image; never a
 *   share of its depth) has the light of the boxes it does not stand in carried by the level; the uniform ones among them measure it
 *   (`spLevelMeasures`). A mover's own surface, whatever its speed, keeps the fast update its rays against the room give it.
 * - THE RECORD, `PROBE_LEVEL_WORDS` words a uniform probe, a buffer a turn (`ScreenProbeResources.levels`): its stamp (the view's frame
 *   index plus two, doubled — what tells this image's records from the last's and from stale ones —, bit 0 the spread's: its level is not
 *   none), its point, the distance from it to the nearest mover's box (`SP_LEVEL_FAR` where none), the mean light of its rays that met no
 *   mover (`still`: the background of a direction no history knows), the light gained and the light lost in its directions a mover's box
 *   covers against their background (two sums in `SP_LEVEL_ONE`-ths of the brightest ray, a texel's share of the sphere times its cosine
 *   to the probe's normal, `spLevelFixed`), and its level once spread (three floats, in the units of the pixels' light).
 */
export const PROBE_LEVEL_WORDS = 17

/** The words of the record: its stamp, point, nearest mover, still light, the light gained and lost, and its spread level. */
const RECORD = {
  point: 1,
  nearest: 4,
  still: 5,
  gained: 8,
  lost: 11,
  level: 14,
} as const

/** The record's layout, the stamp of an image's records (`spLevelStampOf`), whether a record is this image's, and the gates of the probes
 *  the level holds and measures, which every program that writes or reads one shares. */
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
    // The greatest finite float's bits: the nearest mover of a probe no box is near.
    SP_LEVEL_FAR: 0x7f7fffff,
  })}
const SP_LEVEL_ONE:f32=16777216.0;
fn spLevelStampOf(frame:u32)->u32{return (frame+2u)<<1u;}
fn spLevelOf(stamp:u32,frame:u32)->bool{return (stamp>>1u)==(spLevelStampOf(frame)>>1u);}
fn spLevelHeld(probe:SpProbe)->bool{return spFlag(SP_FLAG_MOVER_LEVEL)&&probe.depth>0.0&&probe.speed==0.0;}
fn spLevelMeasures(probe:SpProbe,index:u32)->bool{return index<sp.counts.y&&spLevelHeld(probe);}`,
)

/** This turn's records as the temporal filter of the probes reads and adds to them (`levels`), and whether probe `index` measures this image
 *  (`spLevelMeasured`: its record this image's). */
export const spLevelRecords = (levels: number) =>
  wgslBlock(
    `spLevelRecords(${levels})`,
    [SP_LEVEL_WORDS],
    `@group(0) @binding(${levels}) var<storage,read_write> probeLevels:array<atomic<u32>>;
fn spLevelMeasured(index:u32)->bool{
 return index<sp.counts.y&&spLevelOf(atomicLoad(&probeLevels[index*SP_LEVEL_WORDS]),sp.size.w);
}`,
  )

/** The images the still track of a direction holds at most (`spLevelFollow`): what a direction a mover comes to cover hides is its still light of
 *  these last images, its rays' draw over them, never one image's ray. A whole number the history's word keeps in three bits. */
const SP_TRACK_IMAGES = 7

/**
 * THE LEVEL A PROBE MEASURES, a texel at a time (`spLevelTexel`, the temporal filter of the probes' entry `levelTexel`, once the filter wrote
 * its texels; `levels` this turn's records, `movers` the clusters, `light` the movers' light), and the STILL TRACK of each of its directions.
 *
 * - THE STILL TRACK (`spLevelTrack`): what the probes' radiance history holds of a direction of a probe that measures — the still light the
 *   direction showed over its last images, a mean of the last image's probes on its plane round where it stood (`spHistoryTile`), the fewest
 *   images they hold (`SP_TRACK_IMAGES` at most) and the farthest code of their hit. A direction no box comes near follows its fresh light, a
 *   share of one over the images held where a ray of this image fell in it (`spLevelFollow`), its words as the history keeps them
 *   (`spMovingWord`); a direction a box comes near (`spCoverCandidates`: its cone reaches the box's sphere within two and a half times its
 *   own reach — a ray lands in a texel by the tile's blue noise, a texel from its own) keeps its track as it was, the mover's light never in
 *   it. So a direction a mover covers keeps the still light it showed before the mover came, image after image, at any speed, and the image
 *   the mover leaves it the level takes out what it put in against the same light: no wake of another colour, no grain of one image's ray.
 *   Where no probe round it ever held a ray of that direction, the probe's light of its rays that met no mover (its record's `still`), its
 *   track's images none — read by no later image as a track. Where the box's span is known, a probe round it whose hit lay within it saw the
 *   mover itself (the image it starts, the mover stood there at rest) and is no track of the still light (a step of the code and a twentieth
 *   either side): on the path whose rays are marched a hit keeps the march's reach as its code, and such a history is not told.
 * - THE LEVEL: of a texel some box covers, the share it covers is the closed form of the box and the texel's fixed sub-directions
 *   (`spMoverCover`) — the same every image, whatever few rays met the mover —; the mover's light is what its face shows every probe that met
 *   it this image; the background is the still track. A sub-direction counts where its box lies before the track's hit (a still wall before the
 *   mover hides it). What the texel shows less that background, along the normal, is added to the probe's light gained or lost (`spLevelAdd`,
 *   `spLevelFixed`: a texel's share of the sphere, in `SP_LEVEL_ONE`-ths of the brightest ray).
 *
 * The program that names it declares the probes' history (`historyRadiance`), its plane test (`spHistoryOnPlane`), the history's word
 * (`spMovingWord`) and the probes' records (`spProbeOrDead`).
 */
export const spLevelMeasure = (levels: number, movers: number, light: number) =>
  wgslBlock(
    `spLevelMeasure(${levels}, ${movers}, ${light})`,
    [spLevelRecords(levels), spMoverCover(movers, light), SP_HISTORY_TILE],
    `const SP_TRACK_IMAGES:f32=${SP_TRACK_IMAGES}.0;
struct SpTrack{light:vec3f,code:f32,images:f32,}
fn spLevelTrack(probe:SpProbe,pixel:vec2u,t:vec2u,index:u32,span:vec2f)->SpTrack{
 var sum=vec3f(0.0);
 var total=0.0;
 var farthest=0.0;
 var images=SP_TRACK_IMAGES;
 let known=span.x<=span.y;
 let mover=vec2f(spHitCode(span.x*(1.0-SP_MOVER_SLACK))-1.0,spHitCode(span.y*(1.0+SP_MOVER_SLACK))+1.0);
 let tile=spHistoryTile(probe,pixel);
 for(var i=0u;i<4u&&tile.z>0.0;i++){
  let neighbour=spHistoryNeighbour(tile.xy,i);
  if(!spHistoryOnPlane(probe,neighbour)){continue;}
  let texel=textureLoad(historyRadiance,vec2i(neighbour*SP_GATHER+t),0);
  let word=u32(max(texel.w,0.0));
  let was=f32(word>>3u);
  if((word&7u)>0u&&was>0.0&&!(known&&was>=mover.x&&was<=mover.y)){
   sum+=texel.rgb;
   total+=1.0;
   farthest=max(farthest,was);
   images=min(images,f32(word&7u));
  }
 }
 if(total>0.0){return SpTrack(sum/total,farthest,images);}
 let at=index*SP_LEVEL_WORDS+SP_LEVEL_AT_STILL;
 let still=vec3u(atomicLoad(&probeLevels[at]),atomicLoad(&probeLevels[at+1u]),atomicLoad(&probeLevels[at+2u]));
 return SpTrack(bitcast<vec3f>(still),255.0,0.0);
}
fn spLevelFollow(track:SpTrack,fresh:vec4f)->SpTrack{
 if(!(fresh.w>0.0)){return track;}
 if(!(track.images>0.0)){return SpTrack(fresh.rgb,fresh.w,1.0);}
 let images=min(track.images+1.0,SP_TRACK_IMAGES);
 return SpTrack(mix(track.light,fresh.rgb,1.0/images),fresh.w,images);
}
fn spLevelFixed(light:vec3f)->vec3u{
 return vec3u(round(max(light,vec3f(0.0))/spMaxRay()*(SP_LEVEL_ONE/f32(SP_GATHER*SP_GATHER))));
}
fn spLevelAdd(index:u32,shown:vec3f){
 let at=index*SP_LEVEL_WORDS;
 let gained=spLevelFixed(shown);
 let lost=spLevelFixed(-shown);
 for(var k=0u;k<3u;k++){
  if(gained[k]>0u){atomicAdd(&probeLevels[at+SP_LEVEL_AT_GAINED+k],gained[k]);}
  if(lost[k]>0u){atomicAdd(&probeLevels[at+SP_LEVEL_AT_LOST+k],lost[k]);}
 }
}
fn spLevelTexel(probe:SpProbe,pixel:vec2u,t:vec2u,index:u32,fresh:vec4f)->SpTrack{
 let shift=spMoverShift();
 let mask=spCoverCandidates(probe.P,t,shift);
 if(mask==0u){return spLevelFollow(spLevelTrack(probe,pixel,t,index,vec2f(1.0,0.0)),fresh);}
 let span=spCoverSpan(probe.P,t,mask,shift);
 let track=spLevelTrack(probe,pixel,t,index,span);
 if(span.x<=span.y){spLevelAdd(index,spCoverLight(probe,t,mask,shift,vec4f(track.light,track.code)).xyz);}
 return track;
}`,
  )
