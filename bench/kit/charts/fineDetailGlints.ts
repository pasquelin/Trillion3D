/**
 * The fine detail chart's glints (`fine-detail.ts`): highlights smaller than a pixel under one sharp
 * lamp, which a history must neither flicker nor let crawl — a field of chrome beads on a dark
 * board, still and rolling, and a bumpy polished metal sheet whose every bump holds a glint.
 */
import { TAU } from '../../../packages/math/src/constants.ts'
import { CARD_Y, fineDetailCard } from './fineDetailWall.ts'
import {
  CARD_Z,
  WALL_Z,
  fineDetailHash,
  fineDetailPlacements,
  fineDetailSet,
  type FineDetailBay,
  type FineDetailKit,
  type FineDetailPose,
} from './fineDetailPlace.ts'

/** The bead board's size, the still beads' rows and columns over it, a bead's least radius and its
 *  spread, metres: 1.5 to 2.5 mm, a fifth of a pixel at the whole wall. */
const BOARD = [2.4, 2.6] as const
const COLUMNS = 46
const ROWS = 50
const STILL_BEADS = COLUMNS * ROWS
const BEAD = 0.0015
const BEAD_SPREAD = 0.001
/** The rolling beads a load adds. */
export const ROLLING_BEADS_PER_LOAD = 600

/** A bead's radius, by its hash. */
const radiusOf = (k: number, salt: number) => BEAD + BEAD_SPREAD * fineDetailHash(k, salt)

/** The still beads: a grid over the board, each shaken off its node by a hash. */
function stillBeadAt(x: number) {
  return (k: number, _time: number, pose: FineDetailPose) => {
    const column = k % COLUMNS,
      row = Math.floor(k / COLUMNS)
    const u = (column + 0.2 + 0.6 * fineDetailHash(k, 11)) / COLUMNS - 0.5
    const v = (row + 0.2 + 0.6 * fineDetailHash(k, 12)) / ROWS - 0.5
    const r = radiusOf(k, 13)
    fineDetailSet(pose, x + u * BOARD[0], CARD_Y + v * BOARD[1], CARD_Z + r, 0, 0, 0, r, r, r)
  }
}

/** The rolling beads: each circles a point of the board, 5 to 40 mm round, at a few centimetres a
 *  second — a fraction of a pixel an image at the whole wall, a pixel or two close up. */
function rollingBeadAt(x: number) {
  return (k: number, time: number, pose: FineDetailPose) => {
    const reach = 0.005 + 0.035 * fineDetailHash(k, 21)
    const turn = (0.3 + 1.2 * fineDetailHash(k, 22)) * time + TAU * fineDetailHash(k, 23)
    const u = (fineDetailHash(k, 24) - 0.5) * (BOARD[0] - 0.1)
    const v = (fineDetailHash(k, 25) - 0.5) * (BOARD[1] - 0.1)
    const r = radiusOf(k, 26)
    fineDetailSet(
      pose,
      x + u + reach * Math.cos(turn),
      CARD_Y + v + reach * Math.sin(turn),
      CARD_Z + r,
      0,
      turn,
      0,
      r,
      r,
      r,
    )
  }
}

/** The bumpy sheet: its size, the side of its triangles, the period of its bumps and their height,
 *  metres — five triangles a bump, its slopes up to some 15°. */
const SHEET = 1.8
const SHEET_STEP = 0.006
const BUMP_PERIOD = 0.03
const BUMP_HEIGHT = 0.0008

/** The bumps' height at (`u`, `v`) on the sheet: two waves crossed at an angle and a third finer,
 *  so that no row of glints lines up with the pixels. */
function bumpAt(u: number, v: number) {
  const k = TAU / BUMP_PERIOD
  return (
    BUMP_HEIGHT *
    (Math.sin(k * (u + 0.3 * v)) * Math.sin(k * (v - 0.4 * u)) + 0.35 * Math.sin(1.7 * k * (u - v)))
  )
}

/** The bumpy polished sheet, centred at `x` on the wall: a plane of fine triangles raised by
 *  `bumpAt`, its normals taken from them. */
function bumpySheet(kit: FineDetailKit, x: number) {
  const { geometry, material, object } = kit.engine
  const pieces = Math.round(SHEET / SHEET_STEP)
  const shape = geometry.plane(SHEET, SHEET, pieces, pieces)
  const points = shape.getAttribute('position')!.array as Float32Array
  for (let k = 0; k < points.length; k += 3) points[k + 2] = bumpAt(points[k]!, points[k + 1]!)
  shape.computeVertexNormals()
  const polished = material.meshStandard({ color: '#c8c8c8', metalness: 1, roughness: 0.1 })
  const sheet = object.mesh(shape, polished)
  sheet.position.set(x, CARD_Y, CARD_Z + 2 * BUMP_HEIGHT)
  kit.world.scene.add(sheet)
}

/** The glints' bay: the bead board centred at `beadsX` and the bumpy sheet at `sheetX`, under one
 *  small bright spot, its light the bay's lamp, handed back to cast its shadows as the switch says.
 *  A right image holds each glint still and steady where nothing moves, and lets a rolling bead's
 *  glint glide, never blink. */
export function fineDetailGlints(
  kit: FineDetailKit,
  beadsX: number,
  sheetX: number,
  mostLoad: number,
) {
  const { engine } = kit
  const lacquer = engine.material.meshStandard({ color: '#0a0a0a', roughness: 0.35 })
  fineDetailCard(kit, beadsX, [BOARD[0], BOARD[1]], lacquer)
  const chrome = engine.material.meshStandard({ color: '#ffffff', metalness: 1, roughness: 0.04 })
  const bead = engine.geometry.sphere(1, 12, 8)
  fineDetailPlacements(kit, bead, chrome, STILL_BEADS, stillBeadAt(beadsX)).show(STILL_BEADS)
  const rolling = fineDetailPlacements(
    kit,
    bead,
    chrome,
    ROLLING_BEADS_PER_LOAD * mostLoad,
    rollingBeadAt(beadsX),
    true,
  )
  rolling.mesh.name = 'rolling beads'
  bumpySheet(kit, sheetX)
  const middle = (beadsX + sheetX) / 2
  // A spot with no radius: the sharpest highlight a lamp gives, from above the floor before them.
  const lamp = engine.light.spot({
    color: '#ffffff',
    intensity: 300,
    intensityUnits: 'candelas',
    outerConeAngle: 0.5,
    innerConeAngle: 0.35,
    castShadow: true,
    position: [middle, 6.8, 3],
    target: [middle, CARD_Y, WALL_Z],
  })
  kit.world.scene.add(lamp)
  const bay: FineDetailBay = {
    lay: (load) => rolling.show(ROLLING_BEADS_PER_LOAD * load),
    animate: rolling.animate,
  }
  return { bay, lamp }
}
