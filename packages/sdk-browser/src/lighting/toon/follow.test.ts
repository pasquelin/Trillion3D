// The toon profiles in the light buffer (`registry.ts`, `follow.ts`): a profile's row, the same row for the same profile, the rows written when the
// collection changes, a pattern slot a profile that wears images takes and the limits.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  TOON_PATTERN_SLOTS,
  TOON_PARAM,
  TOON_PROFILE_RESOLUTION,
  TOON_ROWS_AT,
  toonBufferWords,
  toonLayout,
} from '../../../../sdk-core/src/lighting/toonProfile/rows.ts'
import { followToonProfiles } from './follow.ts'
import { toonTablesOf } from './buffer.ts'
import {
  holdToonProfile,
  registeredToonProfiles,
  releaseToonProfile,
  toonProfileRow,
  toonShadowExtinctions,
} from './registry.ts'
import { recorder, run } from './follow.fixture.ts'

const image = (id: string) => ({ isTexture: true, id, version: 0 }) as never
const layout = toonLayout(TOON_PROFILE_RESOLUTION)

test('a material that names no profile wears row 0, the default profile', () => {
  assert.equal(toonProfileRow(undefined), 0)
  assert.equal(toonProfileRow(null), 0)
})

test('a profile takes a row, the same row for the same profile whatever its fields are completed with', () => {
  const first = toonProfileRow({ diffuseIndirectScale: 0.3 })
  assert.equal(first, 1)
  assert.equal(toonProfileRow({ diffuseIndirectScale: 0.3, diffuseRampOffsetSize: 1 }), first)
  assert.equal(toonProfileRow({ diffuseIndirectScale: 0.4 }), 2)
  assert.equal(registeredToonProfiles().profiles.length, 2)
})

test('the toon buffer is a header alone for no row, and grows by whole rows and pattern slots', () => {
  assert.equal(toonBufferWords(layout, 0, 0), 4)
  assert.equal(toonBufferWords(layout, 4, 0) - toonBufferWords(layout, 2, 0), 2 * layout.rowWords)
  assert.equal(
    toonBufferWords(layout, 2, 2) - toonBufferWords(layout, 2, 0),
    2 * layout.patternWords,
  )
})

// A toon record, which holds the toon tables with the default profile's row (no profile named).
const toonRecord = { released: new Set<() => void>() }

test('the toon tables exist as long as a record is toon, whether it names a profile or not', () => {
  const { device, made, rows } = recorder()
  followToonProfiles(device, TOON_PROFILE_RESOLUTION, run)
  assert.equal(rows().length, 0, 'no record is toon: no row written')
  assert.equal(made[0].size, 16, 'a header alone')
  assert.equal(toonShadowExtinctions(), undefined)
  assert.equal(holdToonProfile(toonRecord, undefined, true), 0, 'the default profile’s row')
  assert.equal(registeredToonProfiles().users, 1)
})

test('the rows are written once for a buffer, the default profile’s first, and again when the collection grows', () => {
  const { device, writes, made, rows } = recorder()
  followToonProfiles(device, TOON_PROFILE_RESOLUTION, run)
  followToonProfiles(device, TOON_PROFILE_RESOLUTION, run)
  assert.equal(rows().length, 1, 'once')
  assert.equal(made.length, 1, 'one buffer')
  assert.equal(made[0].size, toonBufferWords(layout, 4, 0) * 4, 'three rows of room four')
  assert.deepEqual(
    [...writes[0].words],
    [TOON_ROWS_AT + 4 * layout.rowWords, layout.texels, layout.rowWords, 0],
    'the header: where the patterns start, the resolution, the words of a row',
  )
  assert.equal(rows()[0].words.length, 3 * layout.rowWords)
  const floats = new Float32Array(rows()[0].words.buffer)
  const indirect = (row: number) =>
    floats[row * layout.rowWords + layout.row.params + TOON_PARAM.diffuseIndirectScale]
  // The scale of the diffuse indirect light: the default profile's 1, then the two profiles'.
  assert.ok(Math.abs(indirect(0) - 1) < 1e-6)
  assert.ok(Math.abs(indirect(1) - 0.3) < 1e-6)
  assert.ok(Math.abs(indirect(2) - 0.4) < 1e-6)
  toonProfileRow({ diffuseIndirectScale: 0.5 })
  followToonProfiles(device, TOON_PROFILE_RESOLUTION, run)
  assert.equal(rows().length, 2, 'again')
  assert.equal(rows()[1].words.length, 4 * layout.rowWords)
  assert.equal(made.length, 1, 'the room of four holds them')
  assert.equal(toonTablesOf(device, TOON_PROFILE_RESOLUTION, run).rows, 4)
})

test('the extinction of each row is the profile’s per centimetre, the default profile’s for a row nobody holds', () => {
  const extinctions = toonShadowExtinctions()!
  assert.ok(Math.abs(extinctions[0] - 0.1) < 1e-6)
  assert.ok(Math.abs(extinctions[1] - 0.1) < 1e-6)
  assert.ok(Math.abs(extinctions[255] - 0.1) < 1e-6)
  const row = toonProfileRow({ shadowExtinctionCoefficient: 40 })
  assert.ok(Math.abs(toonShadowExtinctions()![row] - 0.4) < 1e-6)
  releaseToonProfile(row)
})

test('an image is a profile’s own by its name, and the profile that wears one takes a pattern slot', () => {
  assert.equal(toonProfileRow({ shadowHatchingPatternTexture: image('a') }), 4)
  assert.equal(
    toonProfileRow({ shadowHatchingPatternTexture: image('b') }),
    5,
    'an image by its name',
  )
  assert.equal(toonProfileRow({ shadowHatchingPatternTexture: image('a') }), 4)
})

test('more profiles wearing images than slots are refused when the material is declared', () => {
  // Two wear images already (above).
  for (let i = 0; i < TOON_PATTERN_SLOTS - 2; i++)
    toonProfileRow({ diffuseRampOffsetTexture: image(`slot${i}`) })
  assert.throws(() => toonProfileRow({ diffuseRampOffsetTexture: image('one more') }), RangeError)
  assert.equal(
    toonProfileRow({ diffuseIndirectScale: 0.6 }) > 0,
    true,
    'a profile with no image is no matter',
  )
})

test('a row a material gives back is free for the next profile, and the table shrinks past its last row', () => {
  const owner = { released: new Set<() => void>() }
  const before = registeredToonProfiles().profiles.length
  const row = holdToonProfile(owner, { diffuseIndirectScale: 0.91 }, true)
  assert.equal(row, before + 1)
  // The same profile held by a second record shares the row; it is free once both let it go.
  const other = { released: new Set<() => void>() }
  assert.equal(holdToonProfile(other, { diffuseIndirectScale: 0.91 }, true), row)
  for (const hook of owner.released) hook()
  assert.equal(registeredToonProfiles().profiles.length, before + 1, 'still held by the other')
  holdToonProfile(other, null, false)
  assert.equal(registeredToonProfiles().profiles.length, before, 'the table shrinks')
  assert.equal(toonProfileRow({ diffuseIndirectScale: 0.92 }), row, 'the row is taken again')
  releaseToonProfile(row)
})

test('re-holding the only toon record counts one change, not two', () => {
  const owner = { released: new Set<() => void>() }
  const users = registeredToonProfiles().users
  holdToonProfile(owner, { diffuseIndirectScale: 0.93 }, true)
  const at = registeredToonProfiles().revision
  const row = holdToonProfile(owner, { diffuseIndirectScale: 0.93 }, true)
  assert.equal(registeredToonProfiles().revision, at, 'the same profile again changes nothing')
  assert.equal(registeredToonProfiles().users, users + 1)
  holdToonProfile(owner, null, false)
  assert.ok(row > 0)
})

test("a toon record's hook run twice gives back its row and its place among the users once", () => {
  const [a, b] = [{ released: new Set<() => void>() }, { released: new Set<() => void>() }]
  const users = registeredToonProfiles().users
  const profile = { diffuseIndirectScale: 0.71 }
  const row = holdToonProfile(a, profile, true)
  holdToonProfile(b, profile, true)
  const hooks = [...a.released]
  for (let run = 0; run < 2; run++) for (const hook of hooks) hook()
  assert.equal(registeredToonProfiles().users, users + 1, 'the other record still a user')
  assert.equal(toonProfileRow(profile), row, "its row still the other record's")
  releaseToonProfile(row)
  holdToonProfile(b, null, false)
})
