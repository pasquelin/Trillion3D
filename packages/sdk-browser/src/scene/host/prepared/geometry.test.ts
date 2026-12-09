import { HALF_PI } from '../../../../../math/src/constants.ts'
import { rangesOf } from './binary.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { TableDocument } from '../../../../../sdk-core/src/scene/core/tableDocuments.ts'
import { wireframe } from '../../../../../sdk-core/src/world/geometry/lines.ts'
import { preparedGeometries } from './geometry.ts'

/** An accessor of `count` three-component values of `componentType` in view `view` from `offset`,
 *  `normalized` or not, its bounds not given. */
const vec3s = (
  view: number,
  offset: number,
  componentType: number,
  normalized: boolean,
  count: number,
) => ({ view, offset, componentType, normalized, count, type: 'VEC3', min: null, max: null })

// A quantized glTF gives the host normalised integer lists; the host has always read them at
// the value they stand for, never as the stored numbers a world geometry is read as.
test('a prepared geometry is the host’s: its normalised lists are edged and turned at their value', async () => {
  // View 0: three Int16 positions (18 bytes, padded to 20); view 1: three Int8 normals.
  const binary = new Uint8Array(29)
  binary.set(new Uint8Array(new Int16Array([0, 0, 0, 32767, 0, 0, 0, 32767, 0]).buffer), 0)
  binary.set(new Uint8Array(new Int8Array([127, 0, 0, 0, 0, 127, 0, 0, 127]).buffer), 20)
  const document = {
    views: [
      { offset: 0, length: 18, stride: null },
      { offset: 20, length: 9, stride: null },
    ],
    accessors: [vec3s(0, 0, 5122, true, 3), vec3s(1, 0, 5120, true, 3)],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: null }] }],
  } as unknown as TableDocument
  const geometry = await preparedGeometries(document, rangesOf(binary.buffer))(0, 0).loadVertices()
  assert.equal(geometry._owner, 'host')
  assert.deepEqual(
    Array.from(wireframe(geometry).attributes.position.array),
    [0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0],
  )
  geometry.rotateZ(HALF_PI)
  // (1, 0, 0) turned is (0, 1, 0), written normalised as 127.
  assert.deepEqual(Array.from(geometry.attributes.normal.array), [0, 127, 0, 0, 0, 127, 0, 0, 127])
})

test('a missing morph semantic has zero displacement, not the base attribute', async () => {
  const bytes = new Float32Array([2, 3, 4, 0, 1, 0, 1, 0, 0])
  const document = {
    views: [{ offset: 0, length: 36, stride: null }],
    accessors: [0, 12, 24].map((offset) => vec3s(0, offset, 5126, false, 1)),
    meshes: [
      {
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1 },
            indices: null,
            targets: [{ POSITION: 2 }, { NORMAL: 2 }],
          },
        ],
      },
    ],
  } as unknown as TableDocument
  const g = await preparedGeometries(document, rangesOf(bytes.buffer))(0, 0).loadVertices()
  assert.deepEqual([...g.morphAttributes.position[1].array], [0, 0, 0])
  assert.deepEqual([...g.morphAttributes.normal[0].array], [0, 0, 0])
})
