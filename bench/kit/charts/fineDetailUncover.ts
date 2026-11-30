/**
 * The fine detail chart's two bays of what passes in front (`fine-detail.ts`): a pillar and a
 * slatted screen sliding before a checkered board, which they cover and give back each image; and a
 * clear sheet of glass and a tinted veil sliding over rows of bars set as lines of text.
 */
import type { Vec3 } from './chart.ts'
import {
  fineDetailBoard,
  fineDetailHash,
  fineDetailPlacements,
  fineDetailSet,
  type FineDetailBay,
  type FineDetailKit,
  type FineDetailPose,
} from './fineDetailPlace.ts'

/** The checkered board's centre and size, its squares' side, metres. */
const CHECKER: Vec3 = [-1.6, 0.8, -3]
const CHECKER_SIZE: Vec3 = [3.6, 1.3, 0.01]
const SQUARE = 0.025
const CHECKER_COLUMNS = Math.round(CHECKER_SIZE[0] / SQUARE)
const CHECKER_ROWS = Math.round(CHECKER_SIZE[1] / SQUARE)
/** The black squares: every other one. */
const BLACK_SQUARES = Math.floor((CHECKER_COLUMNS * CHECKER_ROWS) / 2)
/** The screen's slats, their pitch, metres. */
const SLATS = 16
const SLAT_PITCH = 0.07

/** The face of a board centred at `at` of size `size`, a millimetre over it. */
const faceOf = (at: Vec3, size: Vec3) => at[2] + size[2] / 2 + 0.001

/** What uncovers: the board of 25 mm squares, a grey pillar 18 cm wide and a screen of 2 cm slats
 *  sliding across it, a metre or more a second. Each image, the board comes back behind them: a
 *  right image shows its squares sharp there at once, no smear, no ghost of a slat. */
export function fineDetailUncovered(kit: FineDetailKit): FineDetailBay {
  const { geometry, material, object } = kit.engine
  fineDetailBoard(kit, kit.white, CHECKER, CHECKER_SIZE)
  const face = faceOf(CHECKER, CHECKER_SIZE)
  const square = (k: number, _time: number, pose: FineDetailPose) => {
    const cell = 2 * k + (Math.floor((2 * k) / CHECKER_COLUMNS) % 2)
    const column = cell % CHECKER_COLUMNS,
      row = Math.floor(cell / CHECKER_COLUMNS)
    const x = CHECKER[0] + (column + 0.5) * SQUARE - CHECKER_SIZE[0] / 2
    const y = CHECKER[1] + (row + 0.5) * SQUARE - CHECKER_SIZE[1] / 2
    fineDetailSet(pose, x, y, face, 0, 0, 0, SQUARE, SQUARE, 1)
  }
  fineDetailPlacements(kit, geometry.plane(1, 1), kit.black, BLACK_SQUARES, square).show(
    BLACK_SQUARES,
  )
  const grey = material.meshStandard({ color: '#9a9a9a', roughness: 0.7 })
  const pillar = object.mesh(geometry.box(0.18, 1.6, 0.18), grey)
  pillar.name = 'pillar'
  const slats = fineDetailPlacements(
    kit,
    geometry.box(0.02, 1.5, 0.02),
    grey,
    SLATS,
    (k, _time, pose) =>
      fineDetailSet(pose, (k - (SLATS - 1) / 2) * SLAT_PITCH, 0, 0, 0, 0, 0, 1, 1, 1),
  )
  slats.show(SLATS)
  slats.mesh.name = 'screen'
  kit.world.scene.add(pillar)
  return {
    animate(time) {
      pillar.position.set(CHECKER[0] + 1.7 * Math.sin(0.6 * time), 0.8, CHECKER[2] + 0.7)
      slats.mesh.position.set(CHECKER[0] + 1.4 * Math.sin(0.8 * time + 2), 0.8, CHECKER[2] + 0.4)
    },
  }
}

/** The text board's centre and size, metres; its type's heights, six lines of each, the lines'
 *  pitch a share of the height. */
const PAGE: Vec3 = [2.9, 0.85, -3]
const PAGE_SIZE: Vec3 = [2.6, 1.1, 0.01]
const TYPE = [0.024, 0.012, 0.006, 0.003]
const LINES_OF_EACH = 6
const LEADING = 2.4

/** The letters of the text board, each a bar: its centre's x and y, its width and height. Words of
 *  two to eight letters, each letter a bar half its height wide, a tall one now and then. */
function letters(): Float32Array {
  const laid: number[] = []
  const left = PAGE[0] - PAGE_SIZE[0] / 2 + 0.06,
    right = PAGE[0] + PAGE_SIZE[0] / 2 - 0.06
  let y = PAGE[1] + PAGE_SIZE[1] / 2 - 0.06,
    seed = 0
  for (const height of TYPE)
    for (let line = 0; line < LINES_OF_EACH; line++, y -= LEADING * height) {
      for (let x = left; ; seed++) {
        const count = 2 + Math.floor(7 * fineDetailHash(seed, 61))
        if (x + count * 0.75 * height > right) break
        for (let k = 0; k < count; k++, x += 0.75 * height) {
          const tall = fineDetailHash(seed * 8 + k, 62) < 0.2 ? 1.4 : 1
          laid.push(x + 0.25 * height, y + ((tall - 1) * height) / 2, 0.5 * height, tall * height)
        }
        x += 0.8 * height
      }
    }
  return Float32Array.from(laid)
}

/** The lines of text under glass: the board of bars, a clear sheet and a tinted veil sliding over
 *  it at different paces. A right image keeps the smallest letters as steady behind each sheet as
 *  beside it, and the letters behind a moving sheet never smear along with it. */
export function fineDetailText(kit: FineDetailKit): FineDetailBay {
  const { geometry, material, object } = kit.engine
  fineDetailBoard(kit, kit.white, PAGE, PAGE_SIZE)
  const face = faceOf(PAGE, PAGE_SIZE)
  const laid = letters()
  const count = laid.length / 4
  fineDetailPlacements(kit, geometry.plane(1, 1), kit.black, count, (k, _time, pose) =>
    fineDetailSet(
      pose,
      laid[4 * k]!,
      laid[4 * k + 1]!,
      face,
      0,
      0,
      0,
      laid[4 * k + 2]!,
      laid[4 * k + 3]!,
      1,
    ),
  ).show(count)
  const glass = object.mesh(
    geometry.box(0.8, 1, 0.006),
    material.meshPhysical({
      color: '#ffffff',
      roughness: 0.02,
      transmission: 1,
      ior: 1.5,
      thickness: 0.006,
    }),
  )
  glass.name = 'glass'
  const veil = object.mesh(
    geometry.box(0.8, 1, 0.003),
    material.meshStandard({ color: '#9fb0ff', roughness: 0.4, transparent: true, opacity: 0.45 }),
  )
  veil.name = 'veil'
  kit.world.scene.add(glass, veil)
  return {
    animate(time) {
      glass.position.set(PAGE[0] + 0.9 * Math.sin(0.5 * time), PAGE[1], PAGE[2] + 0.25)
      veil.position.set(PAGE[0] - 0.9 * Math.sin(0.37 * time + 1), PAGE[1], PAGE[2] + 0.45)
    },
  }
}
