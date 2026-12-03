// The stand-ins the blends bind where the translucent object shadows hold no table (`standIns`, `objectShadowSelf.ts`) are the device's
// tenure's: no pass writes them, so a session that bound them closes with nothing forgotten, the next session binds the same, and the
// tenure's end destroys them. Mutant: the stand-ins made on the session's handle (`oncePerDevice`, as before) — the close names them forgotten.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { tenureStandIns } from '../../gpu/core/tenureStandIns.fixture.ts'
import { objectShadowReadResources } from './objectShadowSelf.ts'
import { setup } from './objectShadowPublish.fixture.ts'

installGpuGlobals()

const STAND_IN = /object shadow (packed )?stand-in/

test("a session that bound the object shadows' stand-ins forgets nothing at its close; the tenure's end destroys them", () => {
  // A view that asks no table (no light takes a shadow): the blends bind the stand-ins.
  const rt = Object.assign(setup('texture', 1).rt as object, {
    context: { shadowQuality: 0 },
  }) as Parameters<typeof objectShadowReadResources>[0]
  const made = tenureStandIns((device) => objectShadowReadResources(rt, device), STAND_IN, 2)
  assert.ok(made?.atlas && made.packed, 'the stand-ins of a read that samples the atlas')
})
