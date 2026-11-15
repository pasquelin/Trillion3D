// The census's files (`census.fixture.ts`): what a record writes — the digest into the golden, the
// record folded into the detail —, and what a comparison says with the detail of its golden, without
// one, and with the detail of another golden, never read. No device, no golden but a temporary one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  checkCensus,
  foldRecord,
  recordedRuns,
  unfoldRecord,
  type CensusFiles,
} from './census.fixture.ts'
import { digestOf } from './censusDigest.fixture.ts'
import { METRICS, censusOf, changedCensus, handMade, texture } from './censusProof.fixture.ts'

/** A folder of its own for a census's files (`CensusFiles`), and its release. */
function censusFolder() {
  const folder = mkdtempSync(join(tmpdir(), 'census-'))
  const files: CensusFiles = {
    golden: pathToFileURL(join(folder, 'census.golden.json')),
    detail: pathToFileURL(join(folder, 'census.detail.json')),
  }
  return { files, release: () => rmSync(folder, { recursive: true, force: true }) }
}

/** The hand-made census with its passes in the other order. */
const reversed = () => changedCensus((device) => void device.commands.reverse(), METRICS)

/** What the digest says of the reversed passes. */
const DIGEST_LINE =
  /scenes "one" differs from its census in 1 parts:\nscenes\.one\.frames\[0\]\.commands: \S+ 2 recorded, \S+ 2 now/

/** The line that opens the facts the detail names. */
const DETAILED = /The facts that moved, from the detail of this golden:/

/** What a comparison says where no detail of its golden is there. */
const NO_DETAIL =
  /No detail of this golden is here to name the facts that moved: on the commit that last wrote census\.golden\.json/

test('a census recorded writes its digest into the golden, and its record into the detail', () => {
  const { files, release } = censusFolder()
  try {
    assert.throws(() => checkCensus(files, false, 'scenes', 'one', {}), /CENSUS_RECORD=1/)
    checkCensus(files, true, 'scenes', 'one', censusOf(handMade()))
    checkCensus(files, false, 'scenes', 'one', censusOf(handMade()))
    assert.deepEqual(recordedRuns(files), ['scenes: one'])
    // The golden holds a hash and a count for each part, nothing more.
    const golden = JSON.parse(readFileSync(files.golden, 'utf8'))
    assert.deepEqual(Object.keys(golden), ['scenes'])
    for (const digest of Object.values(golden.scenes.one))
      assert.match(String(digest), /^\S{12} \d+$/)
    assert.deepEqual(golden.scenes.one, digestOf(censusOf(handMade())))
    assert.throws(
      () => checkCensus(files, false, 'scenes', 'two', {}),
      /holds no scenes "two": record it with CENSUS_RECORD=1/,
    )
  } finally {
    release()
  }
})

test('a census that moved names the parts from the golden, then the facts from the detail of that golden', () => {
  const { files, release } = censusFolder()
  try {
    checkCensus(files, true, 'scenes', 'one', censusOf(handMade()))
    assert.throws(
      () => checkCensus(files, false, 'scenes', 'one', reversed()),
      (error: Error) => {
        assert.match(error.message, DIGEST_LINE)
        assert.match(error.message, DETAILED)
        assert.match(
          error.message,
          /scenes\.one\.frames\[0\]\.commands: the same facts in another order, first at \[0\]: "render lit" recorded, "compute after" now/,
        )
        assert.doesNotMatch(error.message, NO_DETAIL)
        return true
      },
    )
  } finally {
    release()
  }
})

test('without a detail, a census that moved names its parts and says how to get the detail', () => {
  const { files, release } = censusFolder()
  try {
    checkCensus(files, true, 'scenes', 'one', censusOf(handMade()))
    rmSync(files.detail)
    assert.throws(
      () => checkCensus(files, false, 'scenes', 'one', reversed()),
      (error: Error) => {
        assert.match(error.message, DIGEST_LINE)
        assert.match(error.message, NO_DETAIL)
        assert.doesNotMatch(error.message, DETAILED)
        return true
      },
    )
  } finally {
    release()
  }
})

test('the detail of another golden is never read to name the facts', () => {
  const { files, release } = censusFolder()
  const other = censusFolder()
  try {
    checkCensus(files, true, 'scenes', 'one', censusOf(handMade()))
    // Another golden's detail: a census where one more texture stayed alive.
    const kept = changedCensus((device) => void device.textures.push(texture('kept')), METRICS)
    checkCensus(other.files, true, 'scenes', 'one', kept)
    copyFileSync(other.files.detail, files.detail)
    assert.throws(
      () => checkCensus(files, false, 'scenes', 'one', reversed()),
      (error: Error) => {
        assert.match(error.message, DIGEST_LINE)
        assert.match(error.message, NO_DETAIL)
        assert.doesNotMatch(error.message, DETAILED)
        assert.doesNotMatch(error.message, /kept/)
        return true
      },
    )
  } finally {
    release()
    other.release()
  }
})

test('the detail holds a frame equal to the one before by its name alone, and gives it back whole', () => {
  const frame = (name: string, commands: string[]) => ({ name, verdict: 'drawn', commands })
  const record = {
    frames: [
      frame('drawn', ['render lit']),
      frame('still', ['render lit']),
      frame('moved', ['copy']),
    ],
    live: ['texture occlusion'],
  }
  const folded = foldRecord(record)
  assert.deepEqual(folded, {
    frames: [record.frames[0], { name: 'still', sameAs: 'drawn' }, record.frames[2]],
    live: record.live,
  })
  assert.deepEqual(unfoldRecord(folded), record)
  // The digest is of the frames whole: the still frame has its own parts.
  assert.equal(digestOf(record)['frames[1].commands'], digestOf(record)['frames[0].commands'])
  const { files, release } = censusFolder()
  try {
    checkCensus(files, true, 'scenes', 'still', record)
    const detail = JSON.parse(readFileSync(files.detail, 'utf8'))
    assert.deepEqual(detail.runs.scenes.still, folded)
    assert.deepEqual(detail.digest.scenes.still, digestOf(record))
  } finally {
    release()
  }
})
