// The blends ask no table of the translucent object shadows ahead while no light takes a shadow
// (`askFirstTable`, `shadowsOn`): the shadows module off — or `shadowQuality` 0 — draws no depth
// pass to fill it, so a scene that holds a caster makes none, image after image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { objectShadowReadResources, releaseObjectShadowRead } from './objectShadowSelf.ts'
import { castingScene, nextFrame, setup, tablesMade } from './objectShadowPublish.fixture.ts'

installGpuGlobals()

test('the shadows module off: a scene that holds a caster makes no table of the translucent shadows', () => {
  for (const context of [{ shadowsGate: { drawn: false } }, { shadowQuality: 0 }]) {
    const s = setup('texture', 1)
    try {
      castingScene(s, true, context)
      for (let image = 0; image < 3; image++) {
        nextFrame(s)
        assert.ok(objectShadowReadResources(s.rt, s.device), 'the stand-ins bound')
      }
      assert.equal(tablesMade(s).length, 0, 'no table made')
    } finally {
      releaseObjectShadowRead((s.rt as unknown as { gpu: object }).gpu)
    }
  }
})
