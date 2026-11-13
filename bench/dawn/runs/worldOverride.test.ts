// The world's settings a run writes over a page's own (#1598): JSON, an object of the world's
// accessors, each setting checked to be its family's, a member with no setter refused by name, the
// line a play says it in.
import test from 'node:test'
import assert from 'node:assert/strict'
import { familyOfSetting, memberOf } from '../../../packages/sdk-core/src/runtime/settingFamilies.ts'
import { applyOverride, namesOverride, readOverride } from './worldOverride.ts'

/** The world's accessor of the screen probes' settings, as the families name it. */
const probes = memberOf(familyOfSetting('screenProbeShortRangeOcclusion')!)

test('an override is an object of the world’s accessors, each setting its family’s', () => {
  const asked = { [probes]: { screenProbeShortRangeOcclusion: false } }
  assert.deepEqual(readOverride(JSON.stringify(asked)), asked)
  assert.throws(() => readOverride('{indirect'), { message: /^BENCH_WORLD_OVERRIDE: .*not JSON$/ })
  assert.throws(() => readOverride('[1]'), {
    message: "BENCH_WORLD_OVERRIDE: [1]: an object of the world's settings, by accessor",
  })
  assert.throws(() => readOverride('{"shadows":{"screenProbeShortRangeOcclusion":false}}'), {
    message: `BENCH_WORLD_OVERRIDE: world.shadows has no setting screenProbeShortRangeOcclusion (it is world.${probes}'s)`,
  })
  assert.throws(() => readOverride(`{"${probes}":{"noSuchSetting":1}}`), {
    message: `BENCH_WORLD_OVERRIDE: world.${probes} has no setting noSuchSetting`,
  })
  assert.deepEqual([namesOverride(' {"a":1}'), namesOverride('HEAD~2')], [true, false])
})

test('an override is written through the world’s setters, one it lacks refused by name', () => {
  const written: unknown[] = []
  const world = {
    set [probes](value: unknown) {
      written.push(value)
    },
  }
  const asked = { [probes]: { screenProbeShortRangeOcclusion: false } }
  assert.equal(
    applyOverride(world, asked),
    `world override after the page's script: ${JSON.stringify(asked)}`,
  )
  assert.deepEqual(written, [asked[probes]])
  assert.throws(() => applyOverride(world, { exposure: 2 }), {
    message: 'BENCH_SCENARIO: the world has no setting exposure to write',
  })
})
