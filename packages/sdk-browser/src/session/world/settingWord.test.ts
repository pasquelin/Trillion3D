// A module whose existing switch is a setting of its own name — the path tracer's `pathTracing`, the
// sampled lighting's `sampledLights` — has the setting a world is made with as the page's word on it
// (`followSettingWord`, bound by the world's parts): the module runs, decided by the page, and its
// gate on the world's sessions is open. A world made without it leaves the module at its default.
// The session is a stand-in (`standInWorld`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { standInWorld } from './standInSession.fixture.ts'
import type { SettingWordModule } from './settingWord.ts'
import { worldPartsOf } from './session.ts'

/** The world's gate of each such module, as its switches hold it. */
const GATES = { pathTracing: 'pathTracingGate', sampledLights: 'sampledLightsGate' } as const

for (const name of Object.keys(GATES) as SettingWordModule[]) {
  test(`the ${name} setting a world is made with is the page's word on its module`, (t) => {
    const options = name === 'pathTracing' ? { pathTracing: true } : { sampledLights: true }
    const { world } = standInWorld(t, { options })
    t.after(() => world.dispose())
    const { enabled, by } = world.modules.state(name)
    assert.deepEqual([enabled, by], [true, 'page'])
    const held = worldPartsOf(world)!.switches.held
    assert.equal(held[GATES[name]].drawn, true, "its gate open on the world's sessions")
  })

  test(`a world made without the ${name} setting leaves its module at its default`, (t) => {
    const { world } = standInWorld(t)
    t.after(() => world.dispose())
    const { enabled, by } = world.modules.state(name)
    assert.deepEqual([enabled, by], [false, 'default'])
  })
}
