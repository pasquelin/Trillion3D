// THE REST GRID'S SETTINGS: every setting of every family the rule table holds (`SETTING_FAMILIES`),
// read from the table — a family or a setting added tomorrow is swept as it is written —, written at
// rest through the session's own setter (`createExplorerRuleApi`) into its tracked context:
// another value than the one held draws every view at the next tick and each rests within K (R2); the
// same value again draws nothing (R3); the value held before written back draws again and rests (R2).
// On two views of two sizes, no temporal pass and no screen probes (their histories would make each
// row a hundred images long: the families of R1 and R2 hold them), opaque members and a sorted pane
// under a sun. The sweep is cut into `SETTING_PARTS` parts, one test file each.
import type { TestContext } from 'node:test'
import { SETTING_FAMILIES } from '../../../sdk-core/src/runtime/settingFamilies.ts'
import {
  decidedAtOpen,
  settingFits,
  type SettingRule,
} from '../../../sdk-core/src/contracts/settingRules.ts'
import { settingSetter } from './restGridSession.fixture.ts'
import { addSide, drawBeside, openGrid, type Grid } from './restGrid.fixture.ts'
import { assertGrid, leftOut, type GridRow } from './restGridRows.fixture.ts'
import { changeRow, noOpRow, openedRow } from './restGridCases.fixture.ts'
import { MEMBERS, SUN, gridScene } from './restGridScenes.fixture.ts'

/** The test files the sweep is cut into, each a run of the table's settings in its order: about
 *  150 settings a part, some 45 ticks a setting (three rows, each 3 still ticks before it, its
 *  images and 6 still after), about 2,300 drawn ticks at some 45 ms and 4,500 still ones at some
 *  4 ms — near two minutes a part. */
const SETTING_PARTS = 12
/** The ticks every view stays still after a write to count as resting. */
const SETTING_TICKS = 6
/** What every grid of the sweep opens with: no screen probes. */
const OPENED = { screenProbes: 'off' }

/** One setting of the table: its family, its field and its rule. */
type Setting = { family: string; field: string; rule: SettingRule }

/** Every setting of every family of the rule table, in the table's order. */
const SETTINGS: Setting[] = Object.entries(SETTING_FAMILIES).flatMap(([family, { rules }]) =>
  Object.entries(rules as Record<string, SettingRule>).map(([field, rule]) => ({
    ...{ family, field, rule },
  })),
)

/** The settings of part `part` of `SETTING_PARTS`. */
function partOf(part: number) {
  const size = Math.ceil(SETTINGS.length / SETTING_PARTS)
  return SETTINGS.slice(part * size, (part + 1) * size)
}

/** A value `rule` takes besides `held`, the one the context holds: a flag turned, the next choice,
 *  the text marked, a vector moved a quarter, a number one away, else a bound, twice or half of it;
 *  `undefined` where the rule takes no other. */
function otherValue(rule: SettingRule, held: unknown): unknown {
  const fits = (value: unknown) => !Object.is(value, held) && settingFits(rule, value)
  if (rule.kind === 'flag') return !held
  if (rule.kind === 'choice') return rule.choices.find(fits)
  if (rule.kind === 'text') return `${String(held)}-other`
  if (rule.kind === 'vector') {
    const parts = held as readonly number[]
    return [0.25, -0.25].map((step) => parts.map((n) => n + step)).find(fits)
  }
  const n = held as number
  return [n + 1, n - 1, rule.range[0], rule.range[1], n * 2, n / 2].find(fits)
}

/** The writer of `setting` a page calls — the session's setter of it (`settingSetter`) —, and the
 *  value the context holds of it. */
function writerOf(grid: Grid, { family, field }: Setting) {
  const write = settingSetter(grid.session.rules, family, field)
  return {
    held: (grid.context as unknown as Record<string, unknown>)[field],
    write: (value: unknown) => () => write(value),
  }
}

/** The three rows of one setting: another value, the same again, the one before back; one row for
 *  a setting decided at the open, which the session refuses after it, the value left: nothing drawn. */
async function settingRows(rows: GridRow[], grid: Grid, setting: Setting) {
  const name = `${setting.family}.${setting.field}`
  const { held, write } = writerOf(grid, setting)
  const value = otherValue(setting.rule, held)
  if (value === undefined)
    return void rows.push(leftOut(name, 'R2', 'its rule takes no value besides the one held'))
  const [shown, before] = [JSON.stringify(value), JSON.stringify(held)],
    window = { window: SETTING_TICKS }
  if (decidedAtOpen(setting.rule) === true) {
    const refused = `${name} = ${shown}, decided at the open: refused by the session`
    return noOpRow(rows, grid, refused, write(value), { ...window, rule: 'R3 (refused)' })
  }
  await changeRow(rows, grid, `${name} = ${shown}`, write(value), 'all', window)
  await noOpRow(rows, grid, `${name} = ${shown} again`, write(value), window)
  await changeRow(rows, grid, `${name} back to ${before}`, write(held), 'all', window)
}

/** R3: a setting written in a second world of the page, on the same device, drawn in the same
 *  ticks — nothing of the first world's image. */
async function secondWorldRow(rows: GridRow[], grid: Grid) {
  const scene = gridScene([MEMBERS.floor(), MEMBERS.caster()])
  const second = await openGrid(scene, {
    ...{ lights: [SUN], settings: OPENED, temporal: false, device: grid.device },
  })
  drawBeside(grid, second)
  try {
    const [first] = SETTINGS
    const { held, write } = writerOf(second, first)
    const id = `${first.family}.${first.field} written in a second world on the device`
    await noOpRow(rows, grid, id, write(otherValue(first.rule, held)))
  } finally {
    grid.beside.length = 0
    await second.engine.dispose()
  }
}

/** The sweep's grid, opened on two views at rest — no temporal pass, no screen probes, opaque
 *  members and a sorted pane under a sun —, its opening the row `id`. */
async function sweepGrid(rows: GridRow[], id: string) {
  const scene = gridScene([MEMBERS.floor(), MEMBERS.caster(), MEMBERS.pane()])
  const grid = await openGrid(scene, { lights: [SUN], settings: OPENED, temporal: false })
  await addSide(grid, { temporal: false })
  await openedRow(rows, grid, id)
  return grid
}

/** The sweep's part `part`: its grid opened, then each of its settings' rows (`settingRows`); the
 *  first part also writes a setting in a second world. A row that allocated without end stopped
 *  its session (`Grid.spentAt`): the next setting plays on a fresh one. */
export async function settingsPart(t: TestContext, part: number) {
  t.mock.method(console, 'warn', () => {})
  t.mock.method(console, 'info', () => {})
  // A text setting may name a file: nothing is fetched.
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const rows: GridRow[] = []
  let grid = await sweepGrid(rows, 'two views, no temporal pass, no screen probes: opened')
  try {
    if (part === 0) await secondWorldRow(rows, grid)
    for (const setting of partOf(part)) {
      if (grid.spentAt) {
        const after = `two views opened afresh after "${grid.spentAt}" allocated without end`
        await grid.engine.dispose()
        grid = await sweepGrid(rows, after)
      }
      await settingRows(rows, grid, setting)
    }
  } finally {
    await grid.engine.dispose()
  }
  assertGrid(`settings, part ${part + 1} of ${SETTING_PARTS}`, rows)
}
