// The stand-ins the horizon search binds where a pass reads no history or no vectors (`horizonStandIns`) are the device's tenure's:
// no pass writes them, so a session that made the search's programs closes with nothing forgotten, the next session binds the same,
// and the tenure's end destroys them. Mutant: the stand-ins made with the programs on the session's handle (`oncePerDevice`, as before)
// — the close names them forgotten.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { tenureStandIns } from '../../../gpu/core/tenureStandIns.fixture.ts'
import { horizonPrograms } from './pipelines.ts'

installGpuGlobals()

const STAND_IN = /horizon no (history|vectors)/

test("a session that made the horizon search's programs forgets nothing at its close; the tenure's end destroys its stand-ins", () => {
  tenureStandIns(horizonPrograms, STAND_IN, 2, (next, made) => {
    assert.equal(next.noHistory, made.noHistory, 'the next session binds the same history stand-in')
    assert.equal(next.noVectors, made.noVectors, 'and the same vectors stand-in')
  })
})
