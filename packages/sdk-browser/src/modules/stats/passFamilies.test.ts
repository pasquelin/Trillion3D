// The one test file that reads the engine's sources (`passSites.fixture.ts`: the whole tree parsed,
// once a test run; every other test reads the declarations alone, `passFamilies.fixture.ts`). The
// passes filed by the prefix their labels open with (`passLabels.ts`: the families) carry what they
// work on — a chunk, a light, a set — in their labels, and no list of those labels is kept: the
// sources are read where each pass takes its label, each helper a label goes through followed to its
// calls. A pass site the scan cannot read fails here, so a pass new tomorrow reaches the stats panel
// through the same reading, or the scan is taught it; each label the scan finds is filed on its
// family's stage, the paged shadow maps' counted in the direct light's shadows, and has words of
// its own (`words.ts`), no words staying for a label the sources no longer begin.
import test from 'node:test'
import assert from 'node:assert/strict'
import { passGroup } from '../../../../sdk-core/src/modules/stats/report.ts'
import {
  passWordKey,
  statsPassWord,
  statsWord,
  statsWordKeys,
} from '../../../../sdk-core/src/modules/stats/words.ts'
import type { GpuPassTimings } from '../../../../sdk-core/src/contracts/metrics.ts'
import { directLightTimings } from '../../diagnostic/time/stage/mapping.ts'
import { PAGED_SHADOW_PASS_PREFIX } from '../../diagnostic/time/stage/passLabels.ts'
import { passRowOf } from '../../diagnostic/time/stage/passTable.ts'
import {
  DECLARED_PASSES,
  FAMILIES,
  ofFamily,
} from '../../diagnostic/time/stage/passFamilies.fixture.ts'
import { passSitesOf, type PassSites } from '../../diagnostic/time/stage/passSites.fixture.ts'

let sites: PassSites | undefined

/** Every place the engine's sources give a pass its label, and those the scan cannot read: the
 *  sources read once, at the first test that asks. */
const passSites = () => (sites ??= passSitesOf(new URL('../../../', import.meta.url)))

/** A trailing span the scan cannot know (`${}`) or the number of a chunk: what the report groups a
 *  pass's label without (`passGroup`). */
const CHUNK = / (?:\$\{\}|\d+)$/

let labels: readonly string[] | undefined

/** The labels the sources give a family's passes, each as the report groups it (its chunk's number
 *  dropped), in the order of the sources. */
const familyLabels = () =>
  (labels ??= [
    ...new Set(
      passSites()
        .labels.map(({ text }) => text.replace(CHUNK, ''))
        .filter(ofFamily),
    ),
  ])

test('every place a pass takes its label is read: none the scan cannot follow', () => {
  const { labels: read, unread } = passSites()
  assert.ok(read.length > 400, `the scan reached the passes (${read.length})`)
  assert.deepEqual(
    unread.map(({ file, line, why }) => `${file}:${line} ${why}`),
    [],
  )
})

test("every family's label is spelled whole and filed by its family, on the stage of its prefix", () => {
  const found = familyLabels()
  assert.ok(found.length > 100, `the families' labels (${found.length})`)
  assert.deepEqual(
    found.filter((label) => label.includes('${}')),
    [],
    'a label with a span the scan cannot spell: its words cannot be named',
  )
  for (const label of found) {
    const family = FAMILIES.find((one) => label.startsWith(one.prefix))!
    assert.deepEqual(passRowOf(label)?.stage, family.stage, label)
    assert.deepEqual(
      passRowOf(`${label} 3`)?.stage,
      family.stage,
      `${label}, a chunk's number after it`,
    )
  }
})

test("every paged shadow map pass the engine can begin counts in the direct light's shadows", () => {
  // Each label the sources give the family, and each with the number of its view pass after it.
  const found = familyLabels().filter((label) => label.startsWith(PAGED_SHADOW_PASS_PREFIX))
  const pagedShadow = new Set([...found, ...found.map((label) => `${label} 2`)])
  assert.ok(found.length >= 25, `the family's labels (${found.length})`)
  const sample: GpuPassTimings = {
    frame: 1,
    totalMs: null,
    passes: [...pagedShadow].map((name) => ({ name, gpuMs: 1 })),
  }
  assert.equal(directLightTimings(sample).gpuShadowsMs, pagedShadow.size)
})

test("every label the sources give a family's passes has words of its own, never only its family's", () => {
  const found = familyLabels()
  // Its own label and hint: a family's hint would let a pass read as another, in raw English.
  assert.deepEqual(
    found.filter((label) => !statsWord(passWordKey(label)).hint),
    [],
    'a label with no words of its own',
  )
  // A label with its chunk's number reads as the label: the report groups the number away.
  for (const label of found)
    assert.equal(statsPassWord(passGroup(`${label} 4`)).label, statsWord(passWordKey(label)).label)
})

test("no words are left for a family's pass the sources no longer begin", () => {
  const family = FAMILIES.map(({ prefix }) => passWordKey(prefix.trimEnd()))
  const kept = new Set([
    ...family,
    ...DECLARED_PASSES.map(({ label }) => passWordKey(label)),
    ...familyLabels().map(passWordKey),
  ])
  assert.deepEqual(
    statsWordKeys().filter(
      (key) => !kept.has(key) && family.some((one) => key.startsWith(`${one} `)),
    ),
    [],
    "words under a family's prefix that no label of the sources names",
  )
})
