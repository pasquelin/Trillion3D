/**
 * The fine detail chart's floor (`fine-detail.ts`): the fine grid running from the wall to the far
 * end, the fan and the propeller turning, and the cloud of small leaves, still and swaying.
 */
import { TAU } from '../../../packages/math/src/constants.ts'
import type { Vec3 } from './chart.ts'
import {
  WALL_Z,
  fineDetailBoard,
  fineDetailHash,
  fineDetailPlacements,
  fineDetailSet,
  type FineDetailBay,
  type FineDetailKit,
  type FineDetailPaint,
  type FineDetailPose,
} from './fineDetailPlace.ts'

/** The lane the floor grid covers: its left and right edges, its near end at the wall's foot and
 *  its far end, metres; the grid's pitch, its lines' width, and their height over the lane. */
export const LANE_LEFT = 5.5
const LANE_RIGHT = 12.5
const LANE_NEAR = WALL_Z + 0.4
export const LANE_FAR = 36
const LANE_PITCH = 0.06
const LINE_WIDTH = 0.006
const LANE_TOP = 0.004
/** The lines along the lane, then those across it. */
const ALONG = Math.floor((LANE_RIGHT - LANE_LEFT) / LANE_PITCH)
const ACROSS = Math.floor((LANE_FAR - LANE_NEAR) / LANE_PITCH)

/** The floor grid: black lines 6 mm wide every 6 cm on a white lane 40 m long. Seen low along it,
 *  its far end is far finer than a pixel: a right image fades it to an even grey, with no moiré
 *  fringes and no shimmer as the camera moves. */
export function fineDetailFloorGrid(kit: FineDetailKit): FineDetailBay {
  const width = LANE_RIGHT - LANE_LEFT,
    length = LANE_FAR - LANE_NEAR
  const middle: Vec3 = [(LANE_LEFT + LANE_RIGHT) / 2, LANE_TOP / 2, (LANE_NEAR + LANE_FAR) / 2]
  fineDetailBoard(kit, kit.white, middle, [width, LANE_TOP, length])
  const y = LANE_TOP + 0.0005
  const place = (k: number, _time: number, pose: FineDetailPose) => {
    if (k < ALONG)
      fineDetailSet(
        pose,
        LANE_LEFT + (k + 0.5) * LANE_PITCH,
        y,
        middle[2],
        0,
        0,
        0,
        LINE_WIDTH,
        0.001,
        length,
      )
    else
      fineDetailSet(
        pose,
        middle[0],
        y,
        LANE_NEAR + (k - ALONG + 0.5) * LANE_PITCH,
        0,
        0,
        0,
        width,
        0.001,
        LINE_WIDTH,
      )
  }
  const box = kit.engine.geometry.box(1, 1, 1)
  fineDetailPlacements(kit, box, kit.black, ALONG + ACROSS, place).show(ALONG + ACROSS)
  return {}
}

/** A rotor: its hub, its blades' width, length and thickness, the gap from the hub to their roots,
 *  its turns a second. */
interface Rotor {
  readonly hub: Vec3
  readonly blade: Vec3
  readonly root: number
  readonly turns: number
}

/** The blades of `rotor` in `paint`, up to `capacity`, spread evenly round its hub whatever their
 *  count, turned with the world's time: each a placement of one instanced mesh, so that its motion
 *  is its own. Hands back its placements, `show` laying a count. */
function blades(
  kit: FineDetailKit,
  { hub, blade, root, turns }: Rotor,
  paint: FineDetailPaint,
  capacity: number,
) {
  let count = 1
  const place = (k: number, time: number, pose: FineDetailPose) => {
    const angle = (k * TAU) / count + TAU * ((turns * time) % 1)
    const reach = root + blade[1] / 2
    fineDetailSet(
      pose,
      hub[0] + reach * Math.cos(angle),
      hub[1] + reach * Math.sin(angle),
      hub[2],
      0,
      0,
      angle - Math.PI / 2,
      ...blade,
    )
  }
  const placed = fineDetailPlacements(
    kit,
    kit.engine.geometry.box(1, 1, 1),
    paint,
    capacity,
    place,
    true,
  )
  return {
    ...placed,
    show(shown: number) {
      count = shown
      placed.show(shown)
    },
  }
}

/** A stand: a grey pole from the floor to just under `top`, behind it. */
function stand(kit: FineDetailKit, [x, y, z]: Vec3) {
  const grey = kit.engine.material.meshStandard({ color: '#6e6e6e', roughness: 0.6 })
  fineDetailBoard(kit, grey, [x, y / 2, z - 0.05], [0.04, y, 0.04])
}

/** The fan's hub and the propeller's, metres; the propeller's blades a load adds. */
const FAN_HUB: Vec3 = [-11, 0.95, -2]
const PROPELLER_HUB: Vec3 = [-8.6, 0.95, -2]
export const PROPELLER_BLADES_PER_LOAD = 8

/** The fan and the propeller. The fan: four black blades 12 mm wide turning seven times a second
 *  on a white disc, 40° an image at sixty — a right image shows a blurred fan, never blades that
 *  stand or run backward with ghosts of the disc through them. The propeller: many blades 4 mm
 *  wide turning one and a half times a second before the grey wall, never a broken stroke. */
export function fineDetailRotors(kit: FineDetailKit, mostLoad: number): FineDetailBay {
  const { geometry, object } = kit.engine
  const disc = object.mesh(geometry.circle(0.55, 96), kit.white)
  disc.position.set(FAN_HUB[0], FAN_HUB[1], FAN_HUB[2] - 0.01)
  kit.world.scene.add(disc)
  stand(kit, FAN_HUB)
  stand(kit, PROPELLER_HUB)
  const fan = blades(
    kit,
    { hub: FAN_HUB, blade: [0.012, 0.47, 0.004], root: 0.05, turns: 7 },
    kit.black,
    4,
  )
  fan.mesh.name = 'fan'
  fan.show(4)
  const propeller = blades(
    kit,
    { hub: PROPELLER_HUB, blade: [0.004, 0.5, 0.003], root: 0.04, turns: 1.5 },
    kit.black,
    PROPELLER_BLADES_PER_LOAD * mostLoad,
  )
  propeller.mesh.name = 'propeller'
  return {
    lay: (load) => propeller.show(PROPELLER_BLADES_PER_LOAD * load),
    animate(time) {
      fan.animate(time)
      propeller.animate(time)
    },
  }
}

/** The leaf cloud's centre and radius, a leaf's size, metres; the leaves a load adds, half still,
 *  half swaying. */
const CLOUD: Vec3 = [-6, 0.85, -2.2]
const CLOUD_RADIUS = 0.6
const LEAF: Vec3 = [0.025, 0.04, 1]
export const LEAVES_PER_LOAD = 1500

/** Leaf `k`'s rest, from its hashes salted by `salt`: a point in the cloud, its turns. */
function leafRest(k: number, salt: number, pose: FineDetailPose) {
  const up = 2 * fineDetailHash(k, salt) - 1,
    round = TAU * fineDetailHash(k, salt + 1)
  const r = CLOUD_RADIUS * Math.cbrt(fineDetailHash(k, salt + 2))
  const flat = Math.sqrt(1 - up * up)
  fineDetailSet(
    pose,
    CLOUD[0] + r * flat * Math.cos(round),
    CLOUD[1] + r * up,
    CLOUD[2] + r * flat * Math.sin(round),
    TAU * fineDetailHash(k, salt + 3),
    TAU * fineDetailHash(k, salt + 4),
    TAU * fineDetailHash(k, salt + 5),
    ...LEAF,
  )
}

/** A swaying leaf at `time`: its rest, tipped up to 0.4 rad and lifted up to 8 mm, one and a half
 *  to three times a second — the edge of a leaf seen past a pixel moves a fraction of one. */
function swayingLeaf(k: number, time: number, pose: FineDetailPose) {
  leafRest(k, 40, pose)
  const phase = (1.5 + 1.5 * fineDetailHash(k, 50)) * time + TAU * fineDetailHash(k, 51)
  pose[3] += 0.4 * Math.sin(phase)
  pose[1] += 0.008 * Math.sin(1.3 * phase)
}

/** The cloud of small leaves: tiny quads at scattered angles, each a pixel or less at the whole
 *  wall. A right image holds the still ones as a steady speckle and lets the swaying ones stir
 *  without sparkling. */
export function fineDetailLeaves(kit: FineDetailKit, mostLoad: number): FineDetailBay {
  const { geometry, material } = kit.engine
  const leaf = geometry.plane(1, 1)
  const green = material.meshStandard({ color: '#4a7a33', roughness: 0.6, side: 'double' })
  const each = (LEAVES_PER_LOAD / 2) * mostLoad
  const still = fineDetailPlacements(kit, leaf, green, each, (k, _time, pose) =>
    leafRest(k, 30, pose),
  )
  const swaying = fineDetailPlacements(kit, leaf, green, each, swayingLeaf, true)
  swaying.mesh.name = 'swaying leaves'
  return {
    lay(load) {
      still.show((LEAVES_PER_LOAD / 2) * load)
      swaying.show((LEAVES_PER_LOAD / 2) * load)
    },
    animate: swaying.animate,
  }
}
