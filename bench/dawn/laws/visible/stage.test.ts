// The visible law's object-ID view (#1618): no pass of the effect chain left between a surface's
// colour and the image read back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorldEffects } from '../../../../packages/sdk-core/src/world/effect/defaultChain.ts'
import type { World } from '../../../../packages/sdk-browser/src/session/world/world.ts'
import { neutralView } from './stage.ts'

test('the object-ID view keeps no pass of the chain a world starts with, its motion blur first', () => {
  const effects = createWorldEffects()
  assert.ok(effects.size > 0, 'a world starts with its motion blur and its bloom')
  const world = { effects, diagnostic: { mode: 'beauty' }, camera: {} }
  neutralView(world as unknown as World, { width: 640, height: 360 })
  assert.equal(effects.size, 0, 'a moving thin post is gathered with the background otherwise')
})
