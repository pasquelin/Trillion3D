// A stats panel mounted on a document in Node over a world of both instruments, its clock driven
// by the test, for the panel's tests.
import type { TestContext } from 'node:test'
import { statsParts } from '../../../../../sdk-core/src/modules/stats/descriptor.ts'
import { fileStats } from '../filed.ts'
import { instrumentedWorld } from '../stats.fixture.ts'
import { findAll, installDocument, type FakeElement } from './dom.fixture.ts'
import { mountStats, type PanelOptions } from './panel.ts'

/** A panel over a world of both instruments, one frame filed (`held` or drawn), its clock driven by
 *  the test (`tick`), with `options` beside its corner. */
export function mounted(t: TestContext, held: boolean, options: Partial<PanelOptions> = {}) {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const page = installDocument()
  const instrumented = instrumentedWorld()
  const parts = statsParts(undefined)
  const filed = fileStats(instrumented.world, parts)
  instrumented.frame(held)
  const panel = mountStats(page.body as unknown as HTMLElement, filed, parts, undefined, {
    corner: 'bottom-left',
    ...options,
  })
  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    panel.stop()
    filed.stop()
    page.restore()
  }
  // A test that fails before its stop leaves no clock running.
  t.after(stop)
  /** The elements of class `name` under `root` (the page's body by default). */
  const byClass = (name: string, root = page.body) =>
    findAll(root, (element) => element.className.split(' ').includes(name))
  // A panel first seen is folded to its header (`loadLayout`): the tests read its body, so it is
  // unfolded as a viewer's click on its header does.
  const [root] = byClass('t3s')
  if (root?.hasAttribute('data-compact')) byClass('t3s-head')[0].dispatch('click')
  /** Opens the details window, closed, as its button's click does. */
  const openDetails = () => {
    if (byClass('t3x')[0].hidden) byClass('t3s-open')[0].dispatch('click')
  }
  return {
    ...instrumented,
    byClass,
    /** The clock's next ticks, `ms` later: the time runs a tick at a time, as on a page, so each
     *  tick reads its own time. */
    tick(ms = 250) {
      for (let left = ms; left > 0; left -= 250) {
        const step = Math.min(250, left)
        now += step
        t.mock.timers.tick(step)
      }
    },
    /** The details window, opened by the panel's Details button. */
    details: () => byClass('t3x')[0],
    openDetails,
    /** The details window's tab named `label`, the window opened first. */
    tab(label: string) {
      openDetails()
      return byClass('t3x-tab').find((button) => button.textContent === label)!
    },
    /** A key pressed on the page. */
    key: (key: string) => page.dispatch('keydown', { key }),
    listening: page.listening,
    /** The control row named `label`, its controls (the elements of its value but its dash) and
     *  its dash (shown in their place while the row does not apply). */
    field(label: string) {
      const line = byClass('t3s-field').find((one) => one.children[0].textContent === label)!
      const items = line.children[1].children
      return { line, controls: items.slice(0, -1), dash: items.at(-1)! }
    },
    instruments: panel.instruments,
    stop,
  }
}

/** The summary lines shown, each its label and value. */
export const shownLines = (lines: FakeElement[]) =>
  lines.filter((line) => !line.hidden).map((line) => line.children.map((cell) => cell.textContent))

/** The options of `select`, those of each group in turn: each its option element. */
export const optionElements = (select: FakeElement) =>
  select.children.flatMap((child) => (child.tagName === 'optgroup' ? child.children : [child]))

/** The options of `select`, those of each group in turn: each its value, text and whether it is
 *  greyed. */
export const optionsOf = (select: FakeElement) =>
  optionElements(select).map(
    (option) => [option.value, option.textContent, option.disabled] as const,
  )

/** What `select` lists: each group its label and its options' values, a choice outside any group
 *  its value alone. */
export const listOf = (select: FakeElement) =>
  select.children.map((child) =>
    child.tagName === 'optgroup'
      ? [child.label, child.children.map(({ value }) => value)]
      : child.value,
  )

/** Whether the control row `line` is greyed, its controls disabled and put aside for its dash. */
export const greyed = ({
  line,
  controls,
  dash,
}: {
  line: FakeElement
  controls: FakeElement[]
  dash: FakeElement
}) =>
  line.className.split(' ').includes('t3s-faint') &&
  controls.every((control) => control.disabled && control.hidden) &&
  !dash.hidden &&
  dash.textContent === '—'

/** Chooses `value` in `select`, as the viewer does. */
export function choose(select: FakeElement, value: string) {
  select.value = value
  select.dispatch('change')
}
