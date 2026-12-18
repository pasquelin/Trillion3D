// The visible law's object-ID view (#1618): no pass of the effect chain left between a surface's
// colour and the image read back. The stage is a law's page: it loads no device harness, whose import
// installs Dawn and the SDK's WebAssembly for each fixture reaching it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { createWorldEffects } from '../../../../packages/sdk-core/src/world/effect/defaultChain.ts'
import type { World } from '../../../../packages/sdk-browser/src/session/world/world.ts'

/** The device kit's modules the stage's import reaches. */
const deviceKit: string[] = []
registerHooks({
  resolve(specifier, context, next) {
    const resolved = next(specifier, context)
    if (resolved.url.includes('/tests/kit/device/')) deviceKit.push(resolved.url)
    return resolved
  },
})
const { neutralView } = await import('./stage.ts')

test('the stage imports nothing of the device kit', () => {
  assert.deepEqual(deviceKit, [])
})

test('the object-ID view keeps no pass of the chain a world starts with, its motion blur first', () => {
  const effects = createWorldEffects()
  assert.ok(effects.size > 0, 'a world starts with its motion blur and its bloom')
  const world = { effects, diagnostic: { mode: 'beauty' }, camera: {} }
  neutralView(world as unknown as World, { width: 640, height: 360 })
  assert.equal(effects.size, 0, 'a moving thin post is gathered with the background otherwise')
})
