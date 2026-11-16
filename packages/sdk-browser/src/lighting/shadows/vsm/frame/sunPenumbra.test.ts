// What a frame hands the penumbra of its suns (`sunPenumbra.ts`): the direction toward each sun and the tangent of its angular
// radius, from the sine its record keeps; none where no sun has a disk, the suns trace rays, or their shadows are classic.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sunPenumbraOf } from './sunPenumbra.ts'
import type { VsmProjectionLight } from '../../../../modules/shadows/vsm/projection/projectionPass.ts'

const sun = (direction: number[], sourceRadius?: number): VsmProjectionLight => ({
  type: 'directional',
  mapId: 0,
  direction,
  ...(sourceRadius === undefined ? {} : { sourceRadius }),
})
const LOCAL: VsmProjectionLight = {
  type: 'point',
  mapId: 9,
  direction: [0, -1, 0],
  position: [0, 0, 0],
  radius: 5,
  sourceRadius: 0.5,
}

test('a sun is written as the direction toward it and the tangent of its angular radius', () => {
  const sine = Math.sin(0.00642)
  const penumbra = sunPenumbraOf([sun([0, -2, 0], sine), LOCAL], 1, true, false)!
  assert.deepEqual([...penumbra.suns.subarray(0, 3)], [-0, 1, -0])
  assert.ok(Math.abs(penumbra.suns[3]! - Math.tan(0.00642)) < 1e-9)
  assert.equal(penumbra.occluders, 1, 'their distances past the suns’ one layer')
  assert.ok(
    penumbra.suns.subarray(4).every((v) => v === 0),
    'nothing for the local light',
  )
})

test('a sun of no disk is written as none, the others as they are', () => {
  const penumbra = sunPenumbraOf([sun([0, -1, 0]), sun([1, 0, 0], 0.01)], 2, true, false)!
  assert.ok(penumbra.suns.subarray(0, 4).every((v) => v === 0))
  assert.ok(penumbra.suns[7]! > 0)
  assert.equal(penumbra.occluders, 2)
})

test('no penumbra where no sun has a disk, the suns trace rays, or their shadows are classic', () => {
  assert.equal(sunPenumbraOf([sun([0, -1, 0])], 1, true, false), undefined)
  assert.equal(sunPenumbraOf([sun([0, -1, 0], 0.01)], 1, false, false), undefined)
  assert.equal(sunPenumbraOf([sun([0, -1, 0], 0.01)], 1, true, true), undefined)
  assert.equal(sunPenumbraOf([LOCAL], 0, true, false), undefined)
})
