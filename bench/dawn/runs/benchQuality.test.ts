// The quality a play runs at: the world made with the preset `BENCH_QUALITY` asks over the page's,
// each group's level `BENCH_QUALITY_GROUPS` sets over it beside the page's own; nothing where none is
// asked; a groups' list that is no JSON object of levels refused by name; every group's level said;
// and the quality a ghost's references are held to, the groups in one order whatever the order asked.
import test from 'node:test'
import assert from 'node:assert/strict'
import { QUALITY_GROUPS } from '../../../packages/sdk-core/src/runtime/renderSettings.ts'
import { qualityGroups, qualityOptions } from '../page/pageQuality.ts'
import { DrawnSizes, qualityAsked, qualityLevels, resolvedRun } from './benchQuality.ts'

test('a segment says the quality, the scale and the internal sizes the page resolved, the most drawn size first', () => {
  const sizes = new DrawnSizes()
  for (const width of [1136, 1420, null, 1420])
    sizes.add({ renderWidth: width, renderHeight: 1010 })
  const quality = { preset: 'auto', get: () => 'fine', levels: () => ({}) }
  const world = { quality, renderScale: 'auto' }
  const run = resolvedRun(world, { width: 2840, height: 2020 }, sizes)
  assert.deepEqual(
    [run.preset, run.listsLevels, run.renderScale, run.canvas, run.drawn],
    ['auto', true, 'auto', '2840x2020', { '1420x1010': 2, '1136x1010': 1 }],
  )
  assert.equal(Object.keys(run.drawn)[0], '1420x1010')
  assert.ok(Object.values(run.levels!).every((level) => level === 'fine'))
  sizes.clear()
  assert.deepEqual(resolvedRun({}, null, sizes), {
    preset: null,
    levels: null,
    listsLevels: false,
    renderScale: null,
    canvas: null,
    drawn: {},
  })
})

test('the world is made at the preset asked, each group asked over it beside the page’s own', () => {
  const page = { controls: 'orbit', quality: { preset: 'smooth', groups: { foliage: 'fine' } } }
  const env = { BENCH_QUALITY: 'max', BENCH_QUALITY_GROUPS: '{"shadows":"fine"}' }
  assert.deepEqual(qualityOptions(page, env), {
    controls: 'orbit',
    quality: { preset: 'max', groups: { foliage: 'fine', shadows: 'fine' } },
  })
  assert.equal(qualityOptions(page, {}), page, 'nothing asked: the page’s own')
  const levels = new Map([['shadows', 'fine']])
  const said = qualityLevels({ get: (group) => levels.get(group) ?? 'max' })
  assert.deepEqual(Object.keys(said), [...QUALITY_GROUPS], 'every group said')
  assert.deepEqual([said.shadows, said.textures], ['fine', 'max'])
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
