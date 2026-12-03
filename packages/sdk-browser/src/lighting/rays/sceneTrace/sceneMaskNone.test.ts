// The stand-ins the scene trace's any-hit test binds until the lighting names the colour atlas (`sceneMaskNone`) are the device's tenure's: no
// pass writes them, so a session that bound them closes with nothing forgotten, the next session binds the same, and the tenure's end destroys them.
// Mutant: the stand-ins made on the session's handle (`oncePerDevice`, as before) — the close names its six textures and buffers forgotten.
import test from 'node:test'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { tenureStandIns } from '../../../gpu/core/tenureStandIns.fixture.ts'
import { sceneMaskNone } from './sceneMaskNone.ts'

installGpuGlobals()

const NONE = /scene mask none/

test("a session that bound the any-hit test's stand-ins forgets nothing at its close; the tenure's end destroys them", () => {
  tenureStandIns(sceneMaskNone, NONE, 6)
})
