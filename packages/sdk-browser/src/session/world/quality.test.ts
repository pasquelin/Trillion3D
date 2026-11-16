// The world quality's presets, groups and levels as a page writes them, and the resolution through
// the render scale; under `auto`, the hardware benchmark's (`qualityBenchmark.test.ts`).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { QUALITY_LEVELS, QUALITY_PRESETS } from '../../../../sdk-core/src/runtime/qualityLevels.ts'
import { QUALITY_GROUPS } from '../../../../sdk-core/src/runtime/renderSettings.ts'
import { renderScaleBounds } from '../../frame/scale/renderScaleOption.ts'
import { checkQualityOptions, renderScaleOf } from './quality.ts'
import { STANDARD_RESOLUTION } from '../../../../sdk-core/src/runtime/qualityNames.ts'
import { createWorldSettings } from './settings.ts'
import { asRead, quality, WORLD_SETTINGS } from './quality.fixture.ts'

test('by default the preset is auto and, with no benchmark kept, every setting resolves to its default', () => {
  const { settings, quality: q } = quality()
  assert.equal(q.preset, 'auto')
  assert.equal(q.hardware, null)
  for (const name of Object.keys(WORLD_SETTINGS) as (keyof typeof WORLD_SETTINGS)[])
    assert.equal(settings.get(name), WORLD_SETTINGS[name].default, name)
  assert.deepEqual(
    asRead(q.resolution),
    { mode: 'native', standard: true },
    "the engine's own: the display's default, fixed",
  )
})

test('a group the page set holds through every preset change', () => {
  const { settings, quality: q } = quality()
  q.preset = 'balanced'
  assert.equal(settings.get('pixelError'), 4)
  q.set('viewDistance', 'fine')
  q.preset = 'smooth'
  assert.equal(q.get('viewDistance'), 'fine')
  assert.equal(settings.get('pixelError'), 1, 'the page level, over the preset')
  assert.equal(settings.get('antialiasing'), 'off', 'the other groups follow the preset')
  assert.equal(q.preset, 'custom')
  q.set('viewDistance', 'preset')
  assert.equal(q.get('viewDistance'), 'smooth')
  assert.equal(settings.get('pixelError'), 8, 'given back, the group follows the preset')
  assert.equal(q.preset, 'smooth')
})

test('a page level of max writes the defaults over a coarser preset', () => {
  const { settings, quality: q } = quality({ preset: 'smooth', groups: { viewDistance: 'max' } })
  assert.equal(settings.get('pixelError'), WORLD_SETTINGS.pixelError.default)
  assert.equal(settings.get('antialiasing'), 'off')
  q.preset = 'max'
  assert.equal(q.preset, 'max', 'the page level is the preset level: not custom')
})

test('a value the page set by hand is not overwritten by a preset', () => {
  const { settings, quality: q } = quality()
  settings.set('pixelError', 2, 'page')
  q.preset = 'smooth'
  assert.equal(settings.get('pixelError'), 2)
  assert.equal(settings.source('pixelError'), 'page')
})

test('the resolution goes through the render scale: a mode fixed, or dynamic below it', () => {
  const { quality: q } = quality()
  q.resolution = { mode: 'fast' }
  assert.deepEqual(renderScaleBounds(renderScaleOf({ mode: 'fast' }), 3840 * 2160), {
    auto: false,
    min: 0.5,
    max: 0.5,
  })
  assert.deepEqual(q.resolution, { mode: 'fast', dynamic: false })
  q.resolution = { mode: 'native', dynamic: true }
  assert.deepEqual(renderScaleOf(q.resolution), { min: 0.5, max: 1 }, 'up to the display’s size')
  q.resolution = { mode: 'fast', dynamic: true }
  assert.deepEqual(renderScaleOf(q.resolution), { min: 0.25, max: 0.5 })
  q.resolution = { mode: 'native', scale: 0.8 }
  assert.deepEqual(q.resolution, { mode: 'native', scale: 0.8, dynamic: false })
  assert.throws(() => (q.resolution = { mode: 'ultra' as never }), /QUALITY_RESOLUTION/)
  q.resolution = { mode: 'native' }
  assert.deepEqual(q.resolution, { mode: 'native', dynamic: false }, 'the native mode, the page’s')
  q.resolution = { mode: 'fast', standard: true }
  assert.equal(renderScaleOf(q.resolution), undefined, 'the engine’s own clears the page’s scale')
  assert.deepEqual(asRead(q.resolution), { mode: 'native', standard: true })
  q.resolution = { ...q.resolution, mode: 'fast' }
  assert.deepEqual(
    q.resolution,
    { mode: 'fast', dynamic: false },
    'a copy that changes a field asks it',
  )
  q.resolution = STANDARD_RESOLUTION
  q.resolution = { ...q.resolution, dynamic: true }
  assert.deepEqual(renderScaleOf(q.resolution), { min: 0.5, max: 1 }, 'a copy: the native mode')
  q.resolution = { ...STANDARD_RESOLUTION, dynamic: true }
  assert.equal(
    renderScaleOf(q.resolution),
    'auto',
    'the engine’s own made dynamic: the frame budget’s',
  )
})

test('levels() lists every group and level with the values they resolve to', () => {
  const { quality: q } = quality()
  const table = q.levels()
  assert.deepEqual(table.presets, ['smooth', 'balanced', 'fine', 'max', 'cinematic'])
  assert.equal(table.groups.viewDistance.fine.pixelError, 1)
  assert.equal(table.groups.viewDistance.max.pixelError, WORLD_SETTINGS.pixelError.default)
  assert.equal(table.groups.indirectLight.max.bounce, true)
  assert.equal(table.resolution.fast, 0.5)
})

test('an unknown preset, group or level is refused by name, given at creation or written later', () => {
  const { quality: q } = quality()
  const refusals = [
    [/^Error: QUALITY_PRESET: no preset ultra$/, () => (q.preset = 'ultra' as never)],
    [/^Error: QUALITY_GROUP: no group sound$/, () => q.set('sound' as never, 'max')],
    [/^Error: QUALITY_LEVEL: no level ultra$/, () => q.set('shadows', 'ultra' as never)],
  ] as const
  // The same check as the setters', made at the creation before anything of the world is.
  const given = [
    { preset: 'ultra' as never },
    { groups: { sound: 'max' } as never },
    { groups: { shadows: 'ultra' as never } },
  ]
  for (const [at, [refused, written]] of refusals.entries()) {
    assert.throws(written, refused)
    assert.throws(() => checkQualityOptions(given[at]), refused)
  }
  checkQualityOptions({ preset: 'fine', groups: { shadows: 'preset' as never, effects: 'max' } })
})

test('every level writes settings of its own group that a preset may write, within bounds', () => {
  const settings = createWorldSettings()
  for (const group of QUALITY_GROUPS)
    for (const level of QUALITY_PRESETS)
      for (const [name, value] of Object.entries(QUALITY_LEVELS[group][level])) {
        const entry = WORLD_SETTINGS[name as keyof typeof WORLD_SETTINGS]
        assert.equal(entry?.group, group, `${group}.${level}: ${name}`)
        settings.set(name as keyof typeof WORLD_SETTINGS, value as never, 'quality')
      }
  for (const group of QUALITY_GROUPS)
    assert.deepEqual(QUALITY_LEVELS[group].max, {}, `${group}: max is today's defaults`)
})

test('the sky presets write the reference levels 0, 1 and 2 over the level-3 defaults', () => {
  const { settings, quality: q } = quality()
  q.preset = 'smooth'
  assert.equal(settings.get('atmosphereSamplesMax'), 16)
  assert.equal(settings.get('transmittanceSmallFormat'), true)
  assert.equal(settings.get('lightShafts'), false)
  assert.equal(settings.get('skyLightIntensityScale'), 0.8)
  q.preset = 'fine'
  assert.equal(settings.get('aerialSamplesPerSlice'), 2)
  assert.equal(settings.get('lightShafts'), true)
  q.preset = 'max'
  assert.equal(settings.get('atmosphereSamplesMax'), 128)
  assert.equal(settings.get('cloudViewSamplesMax'), 768, 'the clouds have no level')
})

test('renderSize is the size the last frame says it was drawn at, none before one', () => {
  const { frame, quality: q } = quality()
  assert.equal(q.renderSize, null)
  frame.last = { renderWidth: null, renderHeight: null }
  assert.equal(q.renderSize, null, 'an engine that does not say it')
  frame.last = { renderWidth: 1728, renderHeight: 1112 }
  assert.deepEqual(q.renderSize, { width: 1728, height: 1112 })
})
