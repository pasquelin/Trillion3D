// The page a reader learns the coplanar steps from (`docs/sdk/surfaces-in-one-plane.md`) says the stack the engine holds:
// as many steps as a placement takes at most (`DEEPEST_PLACED_LAYER`), in words, under the constant's name.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DEEPEST_PLACED_LAYER } from './coplanarLayers.ts'

const WORDS =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen'.split(
    ' ',
  )

test('the page says as many steps as a placed stack takes, under the name of its bound', async () => {
  const page = await readFile(
    new URL('../../../../../docs/sdk/surfaces-in-one-plane.md', import.meta.url),
    'utf8',
  )
  const said = /(\w+) steps\s+at most \(`(\w+)`\)/.exec(page)
  assert.ok(said, 'the bound is said')
  assert.equal(said[2], 'DEEPEST_PLACED_LAYER')
  assert.equal(WORDS.indexOf(said[1]!.toLowerCase()), DEEPEST_PLACED_LAYER)
})
