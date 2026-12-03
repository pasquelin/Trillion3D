import type { StatsSection } from '../../../../../../sdk-core/src/modules/stats/report.ts'
import { format, make, put, UNIT_TEXT } from '../dom.ts'
import type { PanelWords } from '../panelWords.ts'

/** The line over a section's rows: its name, its total and unit, its note (shadows: inside the
 *  GPU's total). */
export function sectionHead() {
  const line = make('div', 't3x-sh')
  const name = make('b'),
    total = make('span'),
    note = make('span', 't3x-note')
  line.append(name, total, note)
  return {
    line,
    /** Writes `section`'s name, total and note. */
    render({ labelOf }: PanelWords, section: StatsSection, locale: string | undefined) {
      put(name, labelOf(`tab.${section.id}`))
      const sum = format(section.total, section.unit, locale)
      put(total, sum === '—' ? sum : `${sum} ${UNIT_TEXT[section.unit]}`.trim())
      put(note, section.includedIn === 'gpu' ? labelOf('shadows.included') : '')
    },
  }
}

/** The language numbers are written in: the page's. */
export const localeNow = () => globalThis.document?.documentElement.lang || undefined
