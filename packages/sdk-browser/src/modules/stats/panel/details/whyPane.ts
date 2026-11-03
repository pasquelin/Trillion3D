import type { StatsReport } from '../../../../../../sdk-core/src/modules/stats/report.ts'
import { VIEW_ROLES } from '../../../../diagnostic/why/names.ts'
import type { WhyViewRole } from '../../../../diagnostic/why/types.ts'
import { make } from '../dom.ts'
import { fieldApplies, makeField, makeSelect, showChoices } from '../pick.ts'
import { createRowList } from '../rows.ts'
import { bindStripPointer, makeStrip } from '../strip.ts'
import { localeNow, sectionHead } from './sectionHead.ts'
import type { PaneContext, PaneView } from './tabs.ts'

/** The view roles the `why` section's counts read in `report` (its first row's children), in the
 *  engine's order (`VIEW_ROLES`), the one asked among them. */
function rolesRead(report: StatsReport, asked: string): WhyViewRole[] {
  const read = report.sections.find((one) => one.id === 'why')?.rows[0]?.children ?? []
  const keys = new Set([asked, ...read.map((row) => row.key.replace(/^role\./, ''))])
  return VIEW_ROLES.filter((role) => keys.has(role))
}

/**
 * The Why tab: the view role its counts read (a row of the form, greyed with one role to choose),
 * the long image strip — the panel's own images, drawn the width of the window; pointing at one
 * names it and reads it in the rows —, then the `why` section's rows in full: the images by view
 * role, the verdicts, the unsettled reasons, the terms and the causes with every name the engine
 * declares, the main view's convergence, the image pointed at (else the last) and what the
 * instruments cost. Its section is built only while this tab is shown in the open window.
 */
export function whyPane(pane: HTMLElement, context: PaneContext): PaneView {
  const { words, layout, keep, collector, strip, redraw, reread } = context
  const select = makeSelect(words.word('control.role', 'hint'))
  const role = makeField(words.labelOf('control.role'), words.word('control.role', 'hint'), select)
  const form = make('div', 't3x-form')
  form.append(role)
  const long = makeStrip(words, 't3x-long')
  const head = sectionHead()
  const box = make('div', 't3x-rows')
  pane.append(form, long.strip, long.keys, head.line, box)
  const rows = createRowList(box, layout, words, () => {
    keep()
    redraw()
  })
  select.addEventListener('change', () => {
    collector.ask.role = select.value as WhyViewRole
    collector.refresh()
    reread()
  })
  bindStripPointer(long.strip, strip, words, (image) => {
    collector.select(image)
    reread()
  })
  return {
    render(report) {
      const roles = rolesRead(report, collector.ask.role)
      showChoices(
        select,
        roles.map((one) => [one, words.labelOf(`role.${one}`)]),
        collector.ask.role,
      )
      fieldApplies(role, roles.length > 1)
      strip.draw(long.strip)
      const section = report.sections.find((one) => one.id === 'why')
      if (!section) return
      const locale = localeNow()
      head.render(words, section, locale)
      rows.show(section, locale)
    },
  }
}
