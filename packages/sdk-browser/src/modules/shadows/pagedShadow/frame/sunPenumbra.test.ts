// Whether an image reads its suns' disks (`sunPenumbra.ts`): where one of the first has a disk, traces no ray and casts by virtual maps.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sunPenumbraOf } from './sunPenumbra.ts'
import { point, sun } from '../projection/projectionScene.fixture.ts'

const disk = { ...sun, sourceRadius: 0.01 }

test('the disks are read where one of the first suns has one', () => {
  assert.equal(sunPenumbraOf([disk], 1, true, false), true)
  assert.equal(sunPenumbraOf([sun, disk], 2, true, false), true)
  assert.equal(sunPenumbraOf([sun], 1, true, false), false, 'a sun of no disk')
  assert.equal(
    sunPenumbraOf([sun, sun, sun, sun, disk], 5, true, false),
    false,
    'past the byte a sun',
  )
  assert.equal(
    sunPenumbraOf([{ ...point(3), sourceRadius: 1 }], 0, true, false),
    false,
    'a local light',
  )
})

test('no disk is read where the suns trace rays, or cast classic cascades', () => {
  assert.equal(sunPenumbraOf([disk], 1, false, false), false)
  assert.equal(sunPenumbraOf([disk], 1, true, true), false)
})
