import test from 'node:test'
import assert from 'node:assert/strict'
import { bodyHeading, turnToward } from './characterFacing.ts'

const STILL = Float64Array.of(0, 0, 0)
const round = (v: number) => Math.round(v * 1e9) / 1e9 + 0

test('the wish faces the walk asked, whatever the velocity; asked nothing, the body keeps its way', () => {
  // Asked ahead (−Z) while a wall slides the body along +X: it faces the wall, not the slide.
  const sliding = Float64Array.of(5, 0, 0)
  assert.equal(round(bodyHeading('wish', 0, -1, sliding, 1)), 0)
  // Asked toward −X: a quarter turn left, as the head's yaw counts.
  assert.equal(round(bodyHeading('wish', -1, 0, STILL, 0)), round(Math.PI / 2))
  assert.equal(round(bodyHeading('wish', 0.3, 0.4, STILL, 0)), round(Math.atan2(-0.3, -0.4)))
  assert.ok(Number.isNaN(bodyHeading('wish', 0, 0, sliding, 1)), 'pushed, asked nothing')
})

test('the movement faces the horizontal velocity above the stop speed; the look faces the head', () => {
  assert.equal(
    round(bodyHeading('movement', 0, -1, Float64Array.of(2, -9, 0), 0)),
    round(-Math.PI / 2),
  )
  assert.ok(Number.isNaN(bodyHeading('movement', 0, -1, Float64Array.of(0.05, -9, 0), 0)), 'a fall')
  assert.equal(bodyHeading('look', 1, 0, Float64Array.of(2, 0, 0), 0.7), 0.7)
})

test('the body turns by the shorter way, at most its speed a second; 0 turns it at once', () => {
  assert.equal(round(turnToward(0, 1, 2, 0.25)), 0.5)
  assert.equal(round(turnToward(0, 1, 2, 1)), 1, 'never past its aim')
  assert.equal(round(turnToward(0, -1, 0, 0.01)), -1, 'at once')
  // From just under π to just over −π: a small turn across the back, wrapped.
  assert.equal(round(turnToward(3, -3, 0, 0)), -3)
  assert.equal(round(turnToward(3, -3, 0.1, 1)), round(3.1))
  assert.equal(round(turnToward(3.1, -3, 0.2, 1)), -3, 'never past its aim, across the back')
  assert.equal(turnToward(0.4, NaN, 0, 1), 0.4, 'nothing asked keeps the way')
})
