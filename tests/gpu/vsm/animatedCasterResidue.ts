// Where the animated caster's ways differ from the fresh lamp, read part by part (`animatedCasterPage.ts`), once one
// of them differs. The plays again hold the ways that differed and the mixer, whose clip the others follow (`replayed`):
// a way not replayed is named by no reading. Each reading names a candidate cause of the difference:
//   - `late`: the ways replayed and the fresh lamp played again and drawn on past their hold, then held again. A
//     difference that goes is a history the view was held on before it had forgotten the motion (a settle too short
//     somewhere in the chain the image reads); one that stays is a state the engine never draws again (a cache that
//     keeps the light or the shadow of a pose the lamp left). Its second fresh lamp is the floor: two worlds of one
//     history differ by it, and no count at or under it is a trail; where it lies (on the lamp or off it) and its masks
//     are read too.
//   - `cuts`: the ways played again with one part of the engine cut at a time, each against its own fresh lamp (`CUTS`):
//     the part whose cut leaves no difference holds what the lamp left. Each way's pixels on the lamp tell a lamp
//     drawn otherwise from a light or a shadow that falls otherwise.
// Every world tells its roots as its GPU holds them against its CPU (`animatedCasterRoots.ts`): a root apart stands on
// the GPU where the scene no longer holds it.
import {
  WAYS,
  against,
  located,
  whereDiffers,
  type CutReading,
  type Late,
  type Played,
  type Reading,
  type Way,
  type Where,
} from './animatedCasterReading.ts'
import { apartOnLamp, masksApart } from './animatedCasterWorld.ts'

/** What a world leaves out: settings of its own (`world`), the room spot's shadow (`roomShadow` false). */
export type SceneCut = { world?: Record<string, unknown>; roomShadow?: boolean }

/** The page's play of the ways under a cut (`playWays`): the mixer always, the ways of `ways`, the fresh lamp; with
 *  `late`, the worlds drawn on past their hold and a second fresh lamp. */
type Play = (cut: SceneCut, ways: readonly Way[], late?: boolean) => Promise<Played>

/** The indirect light, cut whole: the screen probes (and the world's probes they read), the reflections, the occlusion. */
const INDIRECT_OFF = { screenProbes: false, reflectionQuality: 'off', ambientOcclusionIntensity: 0 }

/**
 * The parts a residue is looked for in, each cut alone, and the names they answer to:
 * - the shadow maps: their cache off — every light drawn whole each frame, so no page holds a pose the lamp left —
 *   (`shadowCache`), the stale of a box hidden in the last depth pyramid made all the same (`staleHiddenBox`), the room
 *   spot's shadow at all (`roomShadow`);
 * - the indirect light whole (`indirect`), then each of its parts alone: the screen probes (`screenProbes`), the
 *   reflections (`reflections`), the occlusion (`occlusion`), the surface cache's radiosity (`radiosity`), and the
 *   cache's light with every tile lit at every update (`cacheFullUpdate`), so that its settle blends each tile as many
 *   times as it runs — a residue it takes away is the cache held with tiles its updates had not reached enough times;
 * - what stays with the indirect light cut, attributed: to the shadow maps' cache (`indirectShadowCache`), to the room
 *   spot's shadow at all (`indirectRoomShadow`; a count left there is the direct image: the bulb's spot, the lamp's cut);
 * - the field every trace of the indirect light marches — the global distance field and its object grid,
 *   composited region by region as placements move — composited whole at every image (`fieldFullUpdate`): a
 *   residue it takes away (all but the cached shadow's, `indirect`'s box) is a region of the field composited
 *   for a pose the lamp left; one it leaves is the cards' own state (their pages, their resolutions);
 * - with the indirect light cut, the room spot's shadow's own mechanisms one at a time, where the residue left is
 *   that shadow's (`indirectRoomShadow` leaves none) and the cache off does not take it away
 *   (`indirectShadowCache`): the maps' two-pass occlusion culling (`indirectShadowOcclusion`), the software raster
 *   of the small clusters (`indirectSoftwareRaster`), the stale of a box hidden in the last depth pyramid
 *   (`indirectStaleHiddenBox`). The cut that leaves no residue, and no mask apart, holds what the lamp left.
 */
const CUTS: Record<string, SceneCut> = {
  shadowCache: { world: { shadowCache: false } },
  staleHiddenBox: { world: { shadowCacheInvalidateUseHzb: false } },
  roomShadow: { roomShadow: false },
  indirect: { world: INDIRECT_OFF },
  screenProbes: { world: { screenProbes: false } },
  reflections: { world: { reflectionQuality: 'off' } },
  occlusion: { world: { ambientOcclusionIntensity: 0 } },
  radiosity: { world: { surfaceCacheRadiosity: false } },
  cacheFullUpdate: { world: { surfaceCacheLightingForceFullUpdate: true } },
  indirectShadowCache: { world: { ...INDIRECT_OFF, shadowCache: false } },
  indirectRoomShadow: { world: INDIRECT_OFF, roomShadow: false },
  // After the cuts before it, so that they keep the worlds' order they were read in.
  fieldFullUpdate: { world: { globalDistanceFieldForceFullUpdate: true } },
  indirectShadowOcclusion: { world: { ...INDIRECT_OFF, shadowOcclusionCulling: false } },
  indirectSoftwareRaster: { world: { ...INDIRECT_OFF, softwareRaster: false } },
  indirectStaleHiddenBox: { world: { ...INDIRECT_OFF, shadowCacheInvalidateUseHzb: false } },
}

/** The ways a play holds, in their order. */
const playedWays = ({ cases }: Played) => WAYS.filter((way) => cases[way])

/** Each way of a play under a cut, against that play's fresh lamp, with what its world drew as its lamp first moved, on
 *  the lamp and off it, and its roots; the fresh lamp's roots beside them. */
function cutReading(played: Played): CutReading {
  const fresh = played.cases.fresh!
  const reading: CutReading = { freshRoots: fresh.read.roots }
  for (const way of playedWays(played)) {
    const { image, opening, read } = played.cases[way]!
    const { onLamp, offLamp } = apartOnLamp(read, fresh.read)
    reading[way] = {
      ...located(image, fresh.image.pixels),
      opening,
      masks: masksApart(read.masks, fresh.read.masks),
      lamp: { onLamp, offLamp },
      roots: read.roots,
    }
  }
  return reading
}

/** What the late play (`Late`) reads: its worlds at the hold and drawn on past it. */
function lateOf(played: Played): Late {
  const { mixer, fresh, fresh2 } = played.cases
  const late: Late = {
    freshAgainstFresh: against(fresh2!.image.pixels, fresh!.image.pixels),
    freshWhere: apartOnLamp(fresh2!.read, fresh!.read),
    held: {},
    after: {},
    mixerMoved: against(mixer!.late!.pixels, mixer!.image.pixels),
    freshMoved: against(fresh!.late!.pixels, fresh!.image.pixels),
    masks: {
      freshAgainstFresh: masksApart(fresh2!.read.masks, fresh!.read.masks),
      freshMoved: masksApart(fresh!.lateMasks!, fresh!.read.masks),
      mixerMoved: masksApart(mixer!.lateMasks!, mixer!.read.masks),
      after: {},
    },
    roots: {
      fresh: { held: fresh!.read.roots, late: fresh!.lateRoots },
      fresh2: { held: fresh2!.read.roots },
    },
    openings: { fresh: fresh!.opening },
  }
  for (const way of playedWays(played)) {
    const { image, late: after, lateMasks, read, lateRoots, opening } = played.cases[way]!
    late.held[way] = against(image.pixels, fresh!.image.pixels).differing
    late.after[way] = against(after!.pixels, fresh!.late!.pixels)
    late.masks.after[way] = masksApart(lateMasks!, fresh!.lateMasks!)
    late.roots[way] = { held: read.roots, late: lateRoots }
    late.openings[way] = opening
  }
  return late
}

/** What `read` reads of a play, or the error that refused the play. */
async function readOr<T>(played: Promise<Played>, read: (played: Played) => T) {
  try {
    return read(await played)
  } catch (error) {
    return String(error)
  }
}

/** Where the ways of the first play (`first`) differ from its fresh lamp (`differing`, each way's count), the mixer
 *  against the script, and the plays again of the ways that differed — the mixer always, whose clip the others follow —:
 *  the late play and the plays under each cut (`CUTS`), each reading or the error that refused it. */
export async function residueOf(
  first: Played,
  differing: Record<Way, { differing: number }>,
  play: Play,
): Promise<NonNullable<Reading['residue']>> {
  const { cases } = first
  const fresh = cases.fresh!.image
  const where: Partial<Record<Way, Where>> = {}
  for (const way of WAYS) where[way] = whereDiffers(cases[way]!.image, fresh.pixels)
  const ways = WAYS.filter((way) => way === 'mixer' || differing[way].differing > 0)
  const late = await readOr(play({}, ways, true), lateOf)
  const cuts: Record<string, CutReading | string> = {}
  for (const [name, cut] of Object.entries(CUTS))
    cuts[name] = await readOr(play(cut, ways), cutReading)
  return {
    mixerAgainstScript: against(cases.mixer!.image.pixels, cases.script!.image.pixels),
    where,
    replayed: ways,
    late,
    cuts,
  }
}
