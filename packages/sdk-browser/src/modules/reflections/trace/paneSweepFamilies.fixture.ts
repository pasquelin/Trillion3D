// The rays of the panes' sweep (`paneSweep.fixture.ts`), a family for each way the rule was once wrong.
import { ballOf, boxOf, type SweepMesh, type SweepRay } from './paneSweep.fixture.ts'

const VOXELS = [5, 10, 20, 36, 40]
const FIELDS = [2, 8]
const REACHES = [80, 180]
const ANGLES = [...Array.from({ length: 18 }, (_, k) => k * 5), 86, 87, 88, 89]
const UNIT = [1, 1, 1] as const
const off = (degrees: number) => {
  const a = (degrees * Math.PI) / 180
  return [Math.sin(a), 0, Math.cos(a)] as const
}
type Vec3 = SweepRay['start']
const from = (z: number, dir: Vec3): Vec3 => [dir[0], dir[1], z + dir[2]]

/** A wall 20 cm thick whose face is the plane z = 0, its volume's box ending `front` before it, with what else `rest` it holds. */
function wallOf(front: number, voxel: number, rest?: SweepMesh['rest']): SweepMesh {
  const wall = boxOf([-400, -400, -20], [400, 400, 0])
  const centre = [0, 0, (front - 20) / 2] as const
  const whole = (p: readonly number[]) => (rest ? Math.min(wall(p), rest(p)) : wall(p))
  return {
    centre,
    extent: [400, 400, (front + 20) / 2],
    scale: UNIT,
    voxel,
    local: (p) => whole(p.map((x, k) => x + centre[k]!)),
    wall,
    rest,
  }
}

function* each() {
  for (const near of VOXELS)
    for (const voxel of FIELDS) for (const reach of REACHES) yield { near, voxel, reach }
}

/** The wall that carries the pane, from 2 mm in it to 10 cm before it, its box's front from the wall to 1 m before it. */
function* walls(): Generator<SweepRay> {
  for (const { near, voxel, reach } of each())
    for (const degrees of ANGLES)
      for (const pane of [-0.2, -0.1, 0, 0.1, 0.5, 2, 5, 10])
        for (const front of [0.5, 5, 20, 50, 70, 100])
          yield {
            start: from(pane, off(degrees)),
            dir: off(degrees),
            near,
            reach,
            mesh: wallOf(front, voxel),
          }
}

/** The same wall with a ball of its own mesh `aside` voxels off the ray, 50 cm on: an overhang met later. */
function* overhangs(): Generator<SweepRay> {
  for (const { near, voxel, reach } of each())
    for (const degrees of ANGLES)
      for (const pane of [-0.2, 0, 2, 10])
        for (const aside of [-1, 0.2, 0.45, 1.2, 2]) {
          const dir = off(degrees),
            start = from(pane, dir)
          const gap = aside < 0 ? -5 : aside * near + 5
          const centre = [start[0] + dir[0] * 50, gap, start[2] + dir[2] * 50]
          yield { start, dir, near, reach, mesh: wallOf(120, voxel, ballOf(centre, 5)) }
        }
}

/** A floor `under` voxels below a level ray, its volume's box ending at its top or above the ray. */
function* floors(): Generator<SweepRay> {
  for (const { near, voxel, reach } of each())
    for (const under of [0.2, 0.3, 0.4, 0.49, 0.7, 1.05, 1.5, 2])
      for (const over of [0, 0.5, 60])
        for (const turn of [0, 0.4, 1.1]) {
          const top = -under * near,
            floor = boxOf([-600, top - 20, -600], [600, top, 600]),
            centre = [0, top - 10 + over / 2, 0] as const
          const dir = [Math.sin(turn), 0, Math.cos(turn)] as const
          yield {
            start: from(0, dir),
            dir,
            near,
            reach,
            mesh: {
              centre,
              extent: [600, 10 + over / 2, 600],
              scale: UNIT,
              voxel,
              local: (p) => floor(p.map((x, k) => x + centre[k]!)),
              rest: floor,
            },
          }
        }
}

/** A cube of 20 cm scaled 20 × 0.1 × 20 into a slab, passed over, or beside by a ray that goes down past its edge. */
function* slabs(): Generator<SweepRay> {
  const cube = boxOf([-10, -10, -10], [10, 10, 10])
  for (const near of VOXELS)
    for (const reach of REACHES)
      for (const away of [0.3, 0.45, 1.1, 2, 5, 10, 40])
        for (const beside of [false, true]) {
          const gap = away * near
          const centre = beside ? ([-200 - gap, 0, 0] as const) : ([0, -1 - gap, 0] as const)
          const dir = beside ? ([0, -1, 0] as const) : ([0, 0, 1] as const)
          const rest = boxOf(
            [centre[0] - 200, centre[1] - 1, -200],
            [centre[0] + 200, centre[1] + 1, 200],
          )
          yield {
            start: beside ? [0, 40, 0] : from(0, dir),
            dir,
            near,
            reach,
            mesh: {
              centre,
              extent: [10, 10, 10],
              scale: [20, 0.1, 20],
              voxel: 0.5,
              local: cube,
              rest,
            },
          }
        }
}

/** A plate 1 or 4 cm thick the ray goes through `ahead` of its start, square to it or aslant, whose box ends at its faces or past the start. */
function* plates(): Generator<SweepRay> {
  for (const { near, voxel, reach } of each())
    for (const thick of [1, 4])
      for (let ahead = 6; ahead < reach - 5; ahead += 3.7)
        for (const deep of [0.5, 200])
          for (const degrees of [0, 40, 70]) {
            const dir = off(degrees)
            const z = dir[2] * ahead
            const plate = boxOf([-900, -900, z], [900, 900, z + thick])
            const centre = [0, 0, z + thick / 2] as const
            yield {
              start: from(0, dir),
              dir,
              near,
              reach,
              mesh: {
                centre,
                extent: [900, 900, thick / 2 + deep],
                scale: UNIT,
                voxel,
                local: (p) => plate(p.map((x, k) => x + centre[k]!)),
                rest: plate,
              },
            }
          }
}

export const FAMILIES = { walls, overhangs, floors, slabs, plates }
