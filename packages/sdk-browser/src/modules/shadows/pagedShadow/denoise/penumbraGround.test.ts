// The suns' penumbra over grounds seen from above, and where one axis alone is past the reach (`penumbraGround.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { litShare } from './penumbra.fixture.ts'
import { ground, groundProofs } from './penumbraGround.fixture.ts'

groundProofs([
  ...[[0.28, 256, 0.1, 150, 12, 3, 6], [0.28, 256, 0.1, 150, 12, 1e3, 3.8]], // prettier-ignore
  ...[[0.28, 256, 0.1, 150, 24, 3, 7.8], [0.28, 256, 0.1, 150, 24, 1e3, 9]], // prettier-ignore
  ...[[0.38, 256, 0.2, 150, 12, 3, 6.6], [0.38, 256, 0.2, 150, 12, 1e3, 3.8]], // prettier-ignore
  ...[[0.38, 256, 0.2, 150, 24, 3, 7.7], [0.38, 256, 0.2, 150, 24, 1e3, 11.4]], // prettier-ignore
  [0.59, 256, 0.6, 130, 24, 1e3, 15],
])

// The long axis held to the reach at the least cosine held the short one with it: 13 pixels for 32.
test('an ellipse of 320 pixels by 32 reaches 32 pixels along both its axes', () => {
  const row = 150
  const { drawn } = ground(256, 0.1, row, 900, 1e3)
  for (const away of [-20, -10, 0, 10, 20]) {
    const exact = 255 * (1 - litShare(away, 32))
    assert.ok(Math.abs(drawn(row + away) - exact) < 12, `${away}: ${drawn(row + away)}, ${exact}`)
  }
})
