// The centre of mass a kinematic body's velocity is read at (`centreOf`), as the module makes its
// shape: a tapered cylinder's nearer its wider end, a compound's parts weighed by their volumes, a
// hull's at the middle of its vertices' box, a mesh's and a primitive's at its origin.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SHAPE } from '../../../../sdk-core/src/physics/layout.ts'
import { centreOf } from './shapeCentre.ts'

const near = (got: readonly number[], want: readonly number[], said: string) =>
  got.forEach((v, k) => assert.ok(Math.abs(v - want[k]) < 1e-12, `${said}: ${got} not ${want}`))

test("a shape's centre of mass is where the module weighs it", () => {
  near(centreOf({ shape: SHAPE.box, size: [1, 2, 3], triangles: 0 }), [0, 0, 0], 'box')
  // Half height 1, top radius 1, bottom 2: 2·(3 + 4 + 4) / (4·(1 + 2 + 4)) up from its foot.
  const tapered = { shape: SHAPE.cylinder, size: [1, 1, 2] as [number, number, number] }
  near(centreOf({ ...tapered, triangles: 0 }), [0, 22 / 28 - 1, 0], 'tapered cylinder')
  // A unit sphere at the origin, a unit cube 2 m out along x.
  const sphere = (4 / 3) * Math.PI
  const parts = [
    { shape: SHAPE.sphere, size: [1, 0, 0], position: [0, 0, 0], quaternion: [0, 0, 0, 1] },
    { shape: SHAPE.box, size: [0.5, 0.5, 0.5], position: [2, 0, 0], quaternion: [0, 0, 0, 1] },
  ] as const
  near(
    centreOf({ shape: SHAPE.compound, size: [0, 0, 0], parts: [...parts], triangles: 0 }),
    [2 / (1 + sphere), 0, 0],
    'compound',
  )
  const vertices = new Float32Array([0, 0, 0, 1, 2, 0, 1, 0, 4])
  near(
    centreOf({ shape: SHAPE.hull, size: [0, 0, 0], vertices, triangles: 0 }),
    [0.5, 1, 2],
    'hull',
  )
  const indices = new Uint32Array([0, 1, 2])
  const mesh = { shape: SHAPE.triangles, size: [0, 0, 0] as [number, number, number] }
  near(centreOf({ ...mesh, vertices, indices, triangles: 1 }), [0, 0, 0], 'mesh')
})
