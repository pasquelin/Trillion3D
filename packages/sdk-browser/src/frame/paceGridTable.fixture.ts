// The tables of the pace grid (`paceGrid*.test.ts`): a row's line, what it breaks of the rule and
// what it lists under (c) for the law's bound; and a test that plays every row in turn, prints every
// row, then the rows listed, and fails once, with the line of every row that breaks the rule — the
// table the pace's author works from.
import test from 'node:test'
import assert from 'node:assert/strict'
import { traceNamed, traceRow, traceTail } from './paceGridTrace.fixture.ts'

/** How long a rise of cost, or a display's change, is given to be followed: "about one second",
 *  ms. */
export const FOLLOW_MS = 1250
/** How long a fall of cost may take to be followed: "up to about 2.5 s", ms. */
export const FALL_MS = 2500
/** The images begun in a run's last `TAIL_MS` are not judged: they may still be owed as it ends,
 *  ms. */
export const TAIL_MS = 500

/** A row of a table: its line, what it breaks of the rule, and what it lists under (c). */
export type Row = { line: string; breaks: string[]; listed: string[] }

/** A row named `head` showing `body`, breaking `breaks` and listing `listed`. */
export function row(head: string, body: string, breaks: string[], listed: string[] = []): Row {
  const verdict = breaks.length
    ? `BREAKS ${breaks.join(', ')}`
    : listed.length
      ? `LISTED ${listed.join(', ')}`
      : 'holds'
  return { line: `${head}: ${body} — ${verdict}`, breaks, listed }
}

/** The lines of `rows`, one a line. */
const linesOf = (rows: readonly Row[]) => rows.map(({ line }) => line).join('\n')

/** One test named `name` playing `rows` in turn — a row that throws is a row that breaks —,
 *  printing every row and those under (c), and failing once, with the line of each row that breaks
 *  the rule, the frames its pace drew about its last turns under it (`traceTail`), and of each
 *  listed; the row `PACE_TRACE` names printed frame by frame about its turns (`traceNamed`). */
export function table(name: string, rows: () => (readonly [string, () => Promise<Row>])[]) {
  test(name, async (t) => {
    const played: Row[] = [],
      told = new Map<Row, string>()
    for (const [head, next] of rows()) {
      traceRow(head)
      const done = await next().catch((error: unknown) =>
        row(head, `threw ${String(error)}`, ['threw']),
      )
      played.push(done)
      if (done.breaks.length) told.set(done, [done.line, traceTail()].filter(Boolean).join('\n'))
      const named = traceNamed()
      if (named !== null) t.diagnostic(`${head}, frame by frame — ${named}`)
    }
    t.diagnostic(linesOf(played))
    const red = played.filter(({ breaks }) => breaks.length > 0),
      listed = played.filter(({ breaks, listed }) => breaks.length === 0 && listed.length > 0),
      under = listed.length ? `\n${listed.length} rows under (c), listed:\n${linesOf(listed)}` : ''
    if (listed.length) t.diagnostic(under)
    assert.equal(
      red.length,
      0,
      `${red.length} of ${played.length} rows break the rule:\n${red.map((r) => told.get(r)).join('\n')}${under}`,
    )
  })
}
