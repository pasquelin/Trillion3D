// A mirror's black (`mirrorBlack.ts`), with no GPU: a place's pixels count where the live image is
// black and the truth image is not; none where both are black or the live image is lit; none off the
// place.
import test from 'node:test'
import assert from 'node:assert/strict'
import { blackByPlace } from './mirrorBlack.ts'
import type { Screen } from './wake.ts'

const SCREEN: Screen = { width: 32, height: 18, fov: 40 }
const POSE = { mover: [0, 0, 0], eye: [0, 0, 5], target: [0, 0, 0] } as const
const PLACES = { middle: { centre: [0, 0, 0], half: [0.4, 0.4, 0.01] } } as const

/** An image of the screen, every pixel grey `level`. */
const flat = (level: number) =>
  Uint8Array.from({ length: SCREEN.width * SCREEN.height * 4 }, (_, i) =>
    i % 4 === 3 ? 255 : level,
  )

// Mutant: `isBlack` of the truth image not asked (black where the truth image is black too), red.
test('a place counts its pixels black on the live image where the truth image is not', () => {
  const lit = blackByPlace(flat(0), flat(120), SCREEN, POSE, PLACES).middle!
  assert.ok(lit > 0, 'the place is seen')
  assert.ok(lit < SCREEN.width * SCREEN.height, 'and no more than the place')
  assert.equal(blackByPlace(flat(0), flat(0), SCREEN, POSE, PLACES).middle, 0, 'both black')
  assert.equal(blackByPlace(flat(120), flat(120), SCREEN, POSE, PLACES).middle, 0, 'lit')
})
