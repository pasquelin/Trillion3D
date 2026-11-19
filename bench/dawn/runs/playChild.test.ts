// What a child play leaves once its parent read it: never its report; its frame log only where the
// play failed — what tells its frames up to the failure — or where the run keeps it beside its own
// report (its plays, not a dissect's nor an A/B's dozens).
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { framesLogOf } from '../capture/frameLog.ts'
import { clearChild } from './playChild.ts'

test("a child play's frame log goes with its report once it ended well, stays where it failed or is kept", (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'play-child-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const left = (ended: boolean, keepFrames: boolean) => {
    const report = join(dir, `${ended}-${keepFrames}-play.json`)
    writeFileSync(report, '{}')
    writeFileSync(framesLogOf(report), '{"n":0}\n')
    clearChild(report, ended, keepFrames)
    return [existsSync(report), existsSync(framesLogOf(report))]
  }
  assert.deepEqual(left(true, false), [false, false], 'ended well: nothing left')
  assert.deepEqual(left(false, false), [false, true], 'failed: its frames up to the failure')
  assert.deepEqual(left(true, true), [false, true], "a run's own play: kept beside its report")
})
