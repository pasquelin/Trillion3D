// Every name the engine declares reaches the panel by itself, in words and in a group: each GPU
// stage (`WEBGPU_STAGES`) and CPU stage, each pass label (its own words) and family of the pass
// table, each counter (`STATS_COUNTERS`), each view mode (`DIAGNOSTICS`), each name of why an image
// was drawn or held, each tab of the details window and column of its tables. A name added to the
// engine without its words (a label and a hint in `words.ts`) or its group fails here, so nothing
// new slips into the instruments silently. The labels the sources give a family's passes — read
// from the sources, not declared — are worded and checked where the sources are read, once a test
// run (`../../../diagnostic/time/stage/passFamilies.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { DIAGNOSTICS } from '../../../../../sdk-core/src/diagnostic/views.ts'
import {
  QUALITY_PRESETS,
  RESOLUTION_MODES,
} from '../../../../../sdk-core/src/runtime/qualityNames.ts'
import { STATS_COUNTERS } from '../../../../../sdk-core/src/modules/stats/counters.ts'
import {
  passWordKey,
  statsPassWord,
  statsWord,
} from '../../../../../sdk-core/src/modules/stats/words.ts'
import { DRAWN_BECAUSE, VIEW_ROLES } from '../../../diagnostic/why/names.ts'
import { WEBGPU_STAGES } from '../../../diagnostic/time/stage/passDeclaration.ts'
import { passRowOf } from '../../../diagnostic/time/stage/passTable.ts'
import { CPU_STAGE_NAMES } from '../../../diagnostic/time/stage/cpuStepTable.ts'
import { DECLARED_PASSES, FAMILIES } from '../../../diagnostic/time/stage/passFamilies.fixture.ts'
import { SUMMARY_LINES } from './build.ts'
import { ACTIONS } from './controls.ts'
import { STAGE_GROUP_IDS, stageGroupOf } from './details/stageGroups.ts'
import { SAID_KEYS } from './details/overview.ts'
import { COLUMNS } from './details/table.ts'
import { DETAILS_TABS } from './details/tabs.ts'
import { viewGroupOf } from './tools.ts'
import { WHY_NAME_TABLES, whyNameKey } from './whyWords.ts'
import type { TimeWindow } from '../../../../../sdk-core/src/diagnostic/frameTime.ts'

/** A rule the pace's law refuses one refresh fewer by (`TimeWindow.cadence.pace.refusal`). */
type PaceRule = NonNullable<
  NonNullable<NonNullable<TimeWindow['cadence']>['pace']>['refusal']
>['rule']

/** The keys among `keys` that have no words of their own: no hint, or a label only spelled out of
 *  the key (`statsWord`'s fallback for a key it does not know). */
const wordless = (keys: readonly string[]) => keys.filter((key) => !statsWord(key).hint)

test('every GPU and CPU stage has its words and its group on the frame diagram', () => {
  assert.deepEqual(wordless(WEBGPU_STAGES.map((stage) => `gpu.${stage}`)), [])
  assert.deepEqual(wordless([...CPU_STAGE_NAMES, 'diagnostic'].map((stage) => `cpu.${stage}`)), [])
  assert.deepEqual(
    WEBGPU_STAGES.filter((stage) => stageGroupOf(stage) === 'other'),
    [],
    'a stage none of the groups holds',
  )
  const held = STAGE_GROUP_IDS.filter((group) =>
    WEBGPU_STAGES.some((stage) => stageGroupOf(stage) === group),
  )
  assert.deepEqual(wordless(held.map((group) => `stageGroup.${group}`)), [])
})

test('every pass the engine declares, and every family of passes, has its words and a stage of a group', () => {
  // A pass declared one by one has words of its own: a family's hint (a shorter run of its first
  // words, `statsPassWord`'s fallback) would let a new pass borrow another's.
  assert.deepEqual(
    DECLARED_PASSES.filter(({ label }) => !statsWord(passWordKey(label)).hint).map(
      ({ label }) => label,
    ),
    [],
    'a pass with no words of its own',
  )
  // A pass of a family carries what it works on after the family's prefix: a name, a number.
  const member = ({ prefix }: { prefix: string }) => `${prefix.trimEnd()} work 3`
  assert.deepEqual(
    FAMILIES.filter((family) => !statsPassWord(member(family)).hint).map(({ prefix }) => prefix),
    [],
    'a family whose passes have no words',
  )
  for (const label of [...DECLARED_PASSES.map((pass) => pass.label), ...FAMILIES.map(member)])
    assert.notEqual(stageGroupOf(passRowOf(label)?.stage ?? ''), 'other', label)
})

test('every view mode the engine offers has its words, and so has every group it lists them in', () => {
  const modes = Object.keys(DIAGNOSTICS)
  assert.deepEqual(wordless(modes.map((mode) => `view.${mode}`)), [])
  // The render stands first on its own, under no group's name.
  const groups = new Set([...modes.map(viewGroupOf), 'other'])
  groups.delete('render')
  assert.deepEqual(wordless([...groups].map((group) => `viewGroup.${group}`)), [])
})

test('every name of why an image was drawn or held, and every view role, has its words', () => {
  const keys = Object.entries(WHY_NAME_TABLES).flatMap(([kind, names]) =>
    names.map((name) => `${kind}.${name}`),
  )
  assert.deepEqual(wordless(keys), [])
  assert.deepEqual(wordless(DRAWN_BECAUSE.map((name) => whyNameKey('because', name))), [])
  assert.deepEqual(wordless(VIEW_ROLES.map((role) => `role.${role}`)), [])
})

test('every counter of the shadows, the memory and the scene has its words', () => {
  assert.deepEqual(wordless(STATS_COUNTERS.map((counter) => counter.key)), [])
})

test("every tab of the details window, column of its tables and line of the panel's summary has its words", () => {
  assert.deepEqual(wordless(DETAILS_TABS.map((tab) => `tab.${tab}`)), [])
  const columns = [...COLUMNS, 'trend'].map((one) => `table.${one}`)
  assert.deepEqual(wordless(columns), [])
  assert.deepEqual(wordless(SUMMARY_LINES.map((line) => `summary.${line}`)), [])
  const ui = [
    'control.details',
    'details.label',
    'details.close',
    'overview.said',
    'overview.stage',
    ...Object.values(SAID_KEYS),
    ...Object.keys(SAID_KEYS).map((bound) => `bound.${bound}`),
  ]
  const history = ['stutter', 'cause', 'point', 'unread', 'zoom', 'clipped'].map(
    (one) => `history.${one}`,
  )
  assert.deepEqual(wordless([...ui, ...history, 'overview.unread']), [])
})

test("every rule the pace's law refuses one refresh fewer by, and every count of the loop's the panel says, has its words", () => {
  // Every rule of the refusal, the type's own: a rule added there without a key here fails to
  // compile, and one without its words fails below.
  const rules = {
    mean: true,
    script: true,
    serial: true,
    chained: true,
    late: true,
    kept: true,
  } satisfies Record<PaceRule, true>
  const said = ['ticks', 'leftOut', 'heldSubmits', 'answer', 'pace'].map((one) => `detail.${one}`)
  assert.deepEqual(
    wordless([...Object.keys(rules).map((rule) => `paceRule.${rule}`), ...said]),
    [],
  )
  assert.deepEqual(wordless(['summary.leftOutValue']), [])
})

test('every control of the panel and the details window has its words: each row, action, choice and state it says', () => {
  // The controls' own words: each row's (`controlField`), each choice's beyond a mode or a preset,
  // each face of an action.
  const controls = [
    ...['view', 'freeze', 'resolution', 'quality', 'every', 'still', 'world', 'actions', 'state'],
    ...['role', 'details', 'resume', 'custom', 'resolutionChoice'],
    ...['everyAuto', 'resolutionAuto', 'qualityAuto', 'everyImage', 'everyN'],
    ...['viewUnavailable', 'viewRefused'],
    ...ACTIONS,
  ]
  assert.deepEqual(wordless(controls.map((id) => `control.${id}`)), [])
  assert.deepEqual(wordless(Object.keys(RESOLUTION_MODES).map((mode) => `resolution.${mode}`)), [])
  assert.deepEqual(wordless(QUALITY_PRESETS.map((preset) => `quality.${preset}`)), [])
  const states = ['ok', 'opening', 'waiting', 'missing', 'failed', 'faulted'].map(
    (one) => `reader.${one}`,
  )
  assert.deepEqual(wordless([...states, 'row.max', 'row.reached', 'strip.none', 'why.strip']), [])
})
