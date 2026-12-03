import test from 'node:test'
import assert from 'node:assert/strict'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { RootTriangles } from '../../../../../sdk-core/src/page/taskContracts.ts'
import { CUT_INSTANCE_FLOATS, CUT_PART_FLOATS } from '../../../wasm/cutAbi.ts'
import { unpackAssembly } from '../../../geometry/runtime/runtimePack.ts'
import { assemblyRequest } from './request.ts'

/** Roots of `triangles` triangles over `triangles + 2` vertices, every value `value`. */
const roots = (triangles: number, value: number): RootTriangles => {
  const vertices = triangles + 2
  return {
    drawn: {
      positions: new Float32Array(vertices * 3).fill(value),
      normals: new Float32Array(vertices * 3).fill(value),
      uvs: new Float32Array(vertices * 2).fill(value),
      colors: null,
      indices: Uint32Array.from({ length: triangles * 3 }, (_, k) => (k % 3) + Math.floor(k / 3)),
    },
    error: value / 100,
    sphere: [value, 0, 0, 1],
  }
}

/** A placement scaled by `scale`, standing at `at`, that draws `drawn`. */
const placed = (drawn: RootTriangles, scale: number, at: [number, number, number]) => {
  const elements = [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, ...at, 1]
  return { matrixWorld: { elements }, drawn } as unknown as Mesh & { drawn: RootTriangles }
}

test("a cell's request holds each resource's roots once and each placement about the origin", () => {
  const [pebble, cobble] = [roots(2, 1), roots(3, 2)]
  const members = [
    placed(pebble, 1, [1000, 0, 5]),
    placed(cobble, 2, [1003, 1, 5]),
    placed(pebble, 0.5, [999, 0, 4]),
  ]
  const origin = [1000, 0, 5] as const
  const request = assemblyRequest(
    members,
    (mesh) => (mesh as Mesh & { drawn: RootTriangles }).drawn,
    origin,
  )
  const { roots: laid, parts, instances } = unpackAssembly(request)
  // Two parts, in the order the placements first named them: corners, vertices, error and ball.
  assert.equal(parts.length, 2 * CUT_PART_FLOATS)
  assert.deepEqual([...parts.subarray(0, CUT_PART_FLOATS)], [0, 6, 0, 4, 0.01, 1, 0, 0, 1])
  assert.deepEqual([...parts.subarray(CUT_PART_FLOATS)], [6, 9, 4, 5, 0.02, 2, 0, 0, 1])
  // Each part's corners number its own vertices from zero; its vertices follow the part before.
  assert.deepEqual([...laid.indices], [0, 1, 2, 1, 2, 3, 0, 1, 2, 1, 2, 3, 2, 3, 4])
  assert.equal(laid.positions.length, 9 * 3)
  assert.deepEqual([laid.positions[0], laid.positions[4 * 3]], [1, 2])
  assert.equal(laid.uvs!.length, 9 * 2)
  assert.equal(laid.colors, null)
  // Each placement: its part's rank, then its matrix with the origin taken off its translation.
  assert.equal(instances.length, 3 * CUT_INSTANCE_FLOATS)
  const at = (k: number) => [
    ...instances.subarray(k * CUT_INSTANCE_FLOATS, (k + 1) * CUT_INSTANCE_FLOATS),
  ]
  assert.deepEqual(at(0), [0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  assert.deepEqual(at(1), [1, 2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 3, 1, 0, 1])
  assert.deepEqual(at(2), [0, 0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, -1, 0, -1, 1])
})
