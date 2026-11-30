/**
 * FINE DETAIL (#1604): the temporal resolve — the antialiasing and the rise in resolution
 * (`packages/sdk-browser/src/post/taa/`, `docs/engine/temporal-antialiasing.md`) — loaded with
 * every case of detail finer than a pixel it is known to fail, in the whole engine, every pass on at
 * the quality preset's value and no isolation. Its own chart (`temporal-resolve.ts`) proves one bar
 * leaves no trail; this one asks of the history what a right image needs of it everywhere at once:
 * jittered samples gathered into a resolved, steady picture of edges, wires and glints, that stays
 * so while things and the camera move, behind what uncovers, and the image after a cut.
 *
 * A studio, its back wall 28 m wide at z −4, a row of test cards in black ink on white boards along
 * it, their figures of geometry — the edges of triangles, which no filter of a picture softens —:
 *
 * - the star of wedges: 128 black sectors meeting at a point, every orientation, finer toward the
 *   centre — where no pixel resolves them a grey disc, never a false pattern (`fineDetailWall.ts`);
 * - the zone plate: 180 thin rings closing in outward to 1.7 mm apart, any false ring aliasing;
 * - the bar targets: groups of five bars of pitches halving from 64 mm to 2 mm, upright, lying,
 *   slanted 30° and slanted 3°, the near-level edge whose steps crawl;
 * - the grid of 1 mm wires 15 cm before its board, each with its shadow;
 * - the glints: 2300 chrome beads of 3 to 5 mm on a lacquered board and a bumpy polished sheet under
 *   one small bright spot, highlights far under a pixel that must not blink nor crawl
 *   (`fineDetailGlints.ts`);
 * - below the cards, a band of single wires the length of the wall, a quarter of a millimetre to two
 *   thick: still, drifting a fraction of a pixel an image, sweeping fast;
 * - over the cards, where a page hands its pictures (`engine.texture`), the star, the zone plate,
 *   the bars and a page of text again as pictures made by code, and that text scrolling on its
 *   still plane, a motion the geometry does not carry (`fineDetailPictures.ts`). A headless world
 *   has no pictures: the cards of geometry stand alone.
 *
 * On the floor before it (`fineDetailFloor.ts`, `fineDetailUncover.ts`): a fan of four thin blades
 * turning seven times a second on a white disc and a propeller of many thin blades; a cloud of tiny
 * leaves at scattered angles, still and swaying; a pillar and a slatted screen sliding before a
 * checkered board, which must come back right the image it reappears; a clear sheet of glass and a
 * tinted veil sliding over rows of bars set as lines of text; and, along the right, a white lane of
 * black lines every 6 cm running 40 m to the far end, for moiré and shimmer at a grazing angle.
 *
 * Every moving thing moves on the world's clock, a pure function of its time, and each fine thing
 * that moves is a placement of an instanced mesh, its own motion followed (`fineDetailPlace.ts`).
 * The load multiplies the moving fine things: each step adds four drifting wires, 600 rolling beads,
 * 1500 leaves — half of them swaying — and eight propeller blades, from one step, which holds every
 * case, to sixteen, past a frame. The lights: the room's sun and sky light (`room.ts`) and the
 * glints' spot; the shadows switch turns the sun's and the spot's. No quality setting is written:
 * the thin geometry detection (`temporalThinGeometry`) stays as the preset leaves it.
 *
 * The stations:
 * 1. The whole wall square on, 20 m away: a pixel is 13 mm, every card's finest part under it.
 * 2. Close on the star and the zone plate, 5 m: the grey centre and the rings' edge.
 * 3. Low along the floor grid, 20 cm over it at its far end: the lines at a grazing angle.
 * 4. The fan and the propeller, 3 m.
 * 5. – 6. A slow pan the length of the wall, 9.5 m away, over 40 s eased: from under a pixel an
 *    image at its ends to some five in its middle, so that resolution in motion is judged.
 * 7. Cut to the bar targets close, 4.6 m: the eye jumps 12 m sideways on the same axis, which the
 *    engine does not read as a cut — the history must reject what it carried over.
 * 8. Cut to the floor bays seen from the left end: the axis turns past 75°, a cut the engine reads
 *    and drops every history at; the image must be right the first image after it. It glides back
 *    to the first station.
 */
import type { Station } from './hard.ts'
import { hardChart } from './hard.ts'
import { room } from './room.ts'
import { fineDetailFloorGrid, fineDetailLeaves, fineDetailRotors } from './fineDetailFloor.ts'
import { fineDetailGlints } from './fineDetailGlints.ts'
import { fineDetailPictures } from './fineDetailPictures.ts'
import { WALL_Z, fineDetailKit, type FineDetailBay } from './fineDetailPlace.ts'
import { fineDetailText, fineDetailUncovered } from './fineDetailUncover.ts'
import {
  fineDetailBars,
  fineDetailStar,
  fineDetailWireBand,
  fineDetailWireGrid,
  fineDetailZonePlate,
} from './fineDetailWall.ts'

/** The cards' places along the wall, metres: the star, the zone plate, the bars, the wire grid, the
 *  beads, the bumpy sheet. */
const STAR_X = -9.5,
  ZONE_X = -5.6,
  BARS_X = 0,
  WIRES_X = 4.2,
  BEADS_X = 7.9,
  SHEET_X = 11.6

/** The tour (`Station`, `hard.ts`), as the header names its stations. */
const STATIONS: readonly Station[] = [
  { eye: [0, 3.8, 16], target: [0, 3.4, WALL_Z] },
  { eye: [(STAR_X + ZONE_X) / 2, 3.4, 1.2], target: [(STAR_X + ZONE_X) / 2, 3.4, WALL_Z] },
  { eye: [9, 0.2, 35.5], target: [9, 0, WALL_Z], fov: 30 },
  { eye: [-9.8, 1, 1.2], target: [-9.8, 0.9, -2] },
  { eye: [-12, 2.8, 5.5], target: [-12, 3, WALL_Z], stand: 1, glide: 40 },
  { eye: [12, 2.8, 5.5], target: [12, 3, WALL_Z], stand: 1, glide: 0 },
  { eye: [BARS_X, 3.4, 0.6], target: [BARS_X, 3.4, WALL_Z], stand: 2, glide: 0 },
  { eye: [-13, 1.2, 0], target: [-6, 0.8, -1.2], stand: 3 },
]

/** The load: one step to sixteen, a page opening at three. */
const LEAST = 1,
  MOST = 16,
  START = 3

export const fineDetail = hardChart({
  id: 'fine-detail',
  title: 'Fine detail: a wall of test cards',
  shows:
    'A studio wall of black and white test cards, a floor grid running far, and fine things that move: wires, beads, leaves, blades and sheets. The camera tours them, gliding, panning and cutting.',
  right:
    'Detail too fine for a pixel turns to an even grey, with no false rings, fringes, crawling steps or flicker. Moving edges stay sharp, and what is uncovered or seen after a cut is right at once.',
  stations: STATIONS,
  load: [LEAST, MOST, START],
  build(world, engine) {
    const { sun } = room(world, engine, { wallZ: WALL_Z, width: 28, depth: 84, height: 7.5 })
    const kit = fineDetailKit(world, engine)
    const glints = fineDetailGlints(kit, BEADS_X, SHEET_X, MOST)
    const bays: FineDetailBay[] = [
      fineDetailStar(kit, STAR_X),
      fineDetailZonePlate(kit, ZONE_X),
      fineDetailBars(kit, BARS_X),
      fineDetailWireGrid(kit, WIRES_X),
      fineDetailWireBand(kit, MOST),
      glints.bay,
      fineDetailPictures(kit, [STAR_X, ZONE_X, BARS_X, WIRES_X, BEADS_X]),
      fineDetailFloorGrid(kit),
      fineDetailRotors(kit, MOST),
      fineDetailLeaves(kit, MOST),
      fineDetailUncovered(kit),
      fineDetailText(kit),
    ]
    return {
      lights: [sun, glints.lamp],
      lay(load) {
        for (const bay of bays) bay.lay?.(load)
      },
      animate(time) {
        for (const bay of bays) bay.animate?.(time)
      },
    }
  },
})
