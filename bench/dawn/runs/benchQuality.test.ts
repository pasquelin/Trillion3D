// The quality a play runs at: the preset `BENCH_QUALITY` asks, then each group's level
// `BENCH_QUALITY_GROUPS` sets over it, as a page sets one; a groups' list that is no JSON object of
// levels refused by name; every group's level said; and the quality a ghost's references are held
// to, the groups in one order whatever the order asked.
import test from 'node:test'
import assert from 'node:assert/strict'
import { QUALITY_GROUPS } from '../../../packages/sdk-core/src/runtime/renderSettings.ts'
import { askQuality, qualityAsked, qualityGroups, qualityLevels } from './benchQuality.ts'

/** A world's quality as the play sees it: its preset, the groups set over it, each written in
 *  turn. */
function worldQuality() {
  const written: string[] = []
  const levels = new Map<string, string>()
  const quality = {
    get preset() {
      return 'auto'
    },
    set preset(preset: unknown) {
      written.push(`preset ${preset}`)
    },
    set(group: string, level: string) {
      written.push(`${group} ${level}`)
      levels.set(group, level)
    },
    get: (group: string) => levels.get(group) ?? 'max',
  }
  return { quality, written }
}

test('the preset asked is written, then each group’s level over it; nothing where none is asked', () => {
  const { quality, written } = worldQuality()
  askQuality(quality, {
    BENCH_QUALITY: 'fine',
    BENCH_QUALITY_GROUPS: '{"shadows":"max","indirectLight":"balanced"}',
  })
  assert.deepEqual(written, ['preset fine', 'shadows max', 'indirectLight balanced'])
  const said = qualityLevels(quality)
  assert.deepEqual(Object.keys(said), [...QUALITY_GROUPS], 'every group said')
  assert.deepEqual([said.shadows, said.indirectLight, said.textures], ['max', 'balanced', 'max'])
  const untouched = worldQuality()
  askQuality(untouched.quality, {})
  assert.deepEqual(untouched.written, [])
})

test('a groups’ list that is no JSON object of levels is refused by name', () => {
  assert.deepEqual(qualityGroups(undefined), {})
  for (const text of ['shadows=max', '["max"]', '{}', '{"shadows":3}'])
    assert.throws(() => qualityGroups(text), { message: /^BENCH_QUALITY_GROUPS: / }, text)
})

test('a ghost’s references are held to the preset and the groups set over it, in one order', () => {
  assert.equal(qualityAsked({}), null)
  assert.equal(qualityAsked({ BENCH_QUALITY: 'max' }), 'max')
  const one = qualityAsked({
    BENCH_QUALITY: 'max',
    BENCH_QUALITY_GROUPS: '{"shadows":"fine","foliage":"max"}',
  })
  const other = qualityAsked({
    BENCH_QUALITY: 'max',
    BENCH_QUALITY_GROUPS: '{"foliage":"max","shadows":"fine"}',
  })
  assert.equal(one, 'max {"foliage":"max","shadows":"fine"}')
  assert.equal(other, one)
})
