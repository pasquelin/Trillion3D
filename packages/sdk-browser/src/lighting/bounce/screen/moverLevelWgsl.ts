import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'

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
