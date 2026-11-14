// The world's settings a run writes over a page's own (#1598): JSON, an object of the world's
// accessors, each setting checked to be its family's, a member with no setter refused by name, the
// line a play says it in.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  familyOfSetting,
  memberOf,
} from '../../../packages/sdk-core/src/runtime/settingFamilies.ts'
import { applyOverride, namesOverride, readOverride } from './worldOverride.ts'
import { abSides } from '../report/abSides.ts'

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

test('an A/B is of two engines or two overrides, never a mix played otherwise on each side (#1598)', () => {
  const options = {} as Parameters<typeof abSides>[0]
  for (const sides of [
    ['{}', 'HEAD~1'],
    ['HEAD~1', '{"indirectLight":{}}'],
  ] as const)
    assert.throws(
      () => abSides(options, sides, '/nowhere'),
      /^Error: BENCH_AB: an A\/B is of two engines or of two overrides/,
    )
})

test('a setting the session reads as it opens, or a member that is no family, is refused by name (#1598)', () => {
  assert.throws(() => readOverride('{"shadows":{"shadowVirtualEnable":false}}'), {
    message: 'BENCH_VARIANTS: shadowVirtualEnable is read when the session opens, use BENCH_WORLD',
  })
  assert.throws(() => readOverride('{"bounce":false}'), {
    message: 'BENCH_WORLD_OVERRIDE: world.bounce: an object of its settings',
  })
})

test('an override is written through the world’s accessors and read back; one not taken, or a family it lacks, refused by name', () => {
  // A family whose setter clamps its range to 4 at most, as an accessor may.
  let held = { screenProbeShortRangeOcclusion: true, screenProbeRange: 2 }
  const world = {
    get [probes]() {
      return held
    },
    set [probes](value: Partial<typeof held>) {
      held = {
        ...held,
        ...value,
        screenProbeRange: Math.min(4, value.screenProbeRange ?? held.screenProbeRange),
      }
    },
  }
  const asked = { [probes]: { screenProbeShortRangeOcclusion: false } }
  assert.equal(
    applyOverride(world, asked),
    `world override after the page's script: ${JSON.stringify(asked)}; the world holds ${JSON.stringify(asked)} (before: ${JSON.stringify({ [probes]: { screenProbeShortRangeOcclusion: true } })})`,
  )
  assert.throws(() => applyOverride(world, { [probes]: { screenProbeRange: 9 } }), {
    message: /^BENCH_VARIANTS: world override: .*screenProbeRange reads back 4 after 9 was written/,
  })
  assert.throws(() => applyOverride(world, { exposure: { exposureBias: 1 } }), {
    message: /^BENCH_VARIANTS: world override: the world has no setting family exposure/,
  })
})
