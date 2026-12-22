// A world opened with a toon and a coated object, lit once by all lights, its wide lit programs slow:
// the frames before the first image wait for the program that image binds, never for a wide one (#1592).
import assert from 'node:assert/strict'
import test from 'node:test'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { opened } from './runtimeChange.fixture.ts'

test('a world opened with a toon and a coat holds a frame or two, not until the wide program landed', async (t) => {
  const { opening } = await opened(t, {
    settings: { toonSingleDiffuse: true },
    slow: /^(DIRECT|BOUNCE)_(?!NARROW)/,
    worn: [material.meshToon({ color: '#ffffff' }), material.meshPhysical({ clearcoat: 1 })],
  })
  assert.ok(opening.first >= 0, 'the first image is drawn')
  assert.ok(opening.held.length <= 2, `held on frames ${opening.held.join(', ')}`)
})
