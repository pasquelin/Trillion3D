// What the spline mesh tests share: a road tile to lay, roads of many points, and readers of what
// a segment holds.
import assert from 'node:assert/strict'
import { geometry } from '../geometry/index.ts'
import { material } from '../material/index.ts'
import { Mesh } from '../object/mesh.ts'
import type { SplinePoint } from './splineTypes.ts'

/** A road tile: 2 m along x, 0.2 m high, 8 m across z, cut in four along its length. */
export const roadTile = () =>
  new Mesh(geometry.box(2, 0.2, 8, 4, 1, 1), material.meshStandard({ color: 0x555555 }))

/** `n` points `step` metres apart along x, swaying `sway` metres in z from one to the next. */
export const road = (n: number, step = 10, sway = 0): SplinePoint[] =>
  Array.from({ length: n }, (_, k) => ({ position: [k * step, 0, k % 2 ? sway : 0] as const }))

/** The numbers of `name` of the geometry `mesh` wears. */
export const listOf = (mesh: Mesh, name = 'position') =>
  Array.from(mesh.geometry.attributes[name].array as ArrayLike<number>)

/** Whether `a` and `b` agree number by number within `tolerance`. */
export function near(a: ArrayLike<number>, b: ArrayLike<number>, tolerance = 1e-5, what = '') {
  assert.equal(a.length, b.length, `${what} lengths`)
  for (let i = 0; i < a.length; i++)
    assert.ok(Math.abs(a[i] - b[i]) <= tolerance, `${what} [${i}] ${a[i]} ≉ ${b[i]}`)
}
