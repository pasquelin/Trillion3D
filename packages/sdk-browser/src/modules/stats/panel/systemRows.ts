import type { StatsReport } from '../../../../../sdk-core/src/modules/stats/report.ts'
import { format, make, put, setAttr, UNIT_TEXT } from './dom.ts'
import type { PanelWords } from './panelWords.ts'
import { controlField, fieldApplies, makeSwitch, worldWriter } from './pick.ts'
import { createSystemKeeps, type SystemKeeps } from './systemSwitch.ts'
import {
  PANEL_SYSTEMS,
  readWorld,
  systemApplies,
  systemCost,
  systemOn,
  type PanelSystem,
  type SystemsWorld,
} from './systems.ts'

/** A system's row: its switch and, beside it, its GPU time. */
interface SystemRow {
  readonly system: PanelSystem
  readonly line: HTMLElement
  readonly button: HTMLButtonElement
  readonly cost: HTMLElement
}

/** The panel's group of the engine's systems (`PANEL_SYSTEMS`), folded under its title until the
 *  viewer opens it: a row a system, each always laid out, greyed while the world lacks its switch;
 *  and what its switches keep of each world they wrote (`createSystemKeeps`). */
export interface SystemRows {
  readonly box: HTMLElement
  readonly rows: readonly SystemRow[]
  readonly keeps: SystemKeeps
}

/** Makes the systems' group: its title (`control.systems`), then a row a system
 *  (`control.system.<id>`), its switch and its GPU time, a dash before any is read. */
export function buildSystemRows(words: PanelWords): SystemRows {
  const { word, labelOf } = words
  const box = make('details', 't3s-group t3s-systems')
  const title = make('summary', '', labelOf('control.systems'))
  title.title = word('control.systems', 'hint')
  box.append(title)
  const costHint = word('control.systemCost', 'hint')
  const rows = PANEL_SYSTEMS.map((system): SystemRow => {
    const key = `system.${system.id}`
    const button = makeSwitch(labelOf(`control.${key}`), word(`control.${key}`, 'hint'))
    const cost = make('span', 't3s-cost', '—')
    cost.title = costHint
    const line = controlField(words, key, button, cost)
    box.append(line)
    return { system, line, button, cost }
  })
  return { box, rows, keeps: createSystemKeeps() }
}

/** The systems' rows as `world` stands: each switch on while its system runs, its row greyed where
 *  the world lacks its switch or the system it is drawn by is off (`systemApplies`); beside it, its
 *  GPU time in `report` (`systemCost`), a dash while the timer measures none. A world disposed the
 *  switches still keep is let go (`forgetGone`). */
export function renderSystemRows(
  { rows, keeps }: SystemRows,
  world: SystemsWorld,
  report: StatsReport | null,
) {
  keeps.forgetGone()
  // Read once for every row: nothing is written to the world till they are drawn.
  const read = readWorld(world)
  for (const { system, line, button, cost } of rows) {
    const applies = systemApplies(system, world, read)
    fieldApplies(line, applies)
    if (applies) setAttr(button, 'aria-pressed', String(systemOn(system, world, read)))
    const ms = systemCost(system, report)
    put(cost, ms === null ? '—' : `${format(ms, 'ms')} ${UNIT_TEXT.ms}`)
  }
}

/** The systems' switches bound to the world read (`watched`, `worldWriter`): a click turns a system
 *  that runs off, and one that does not on, at the page's priority, the page's own word given back
 *  as it held it once the panel's is undone (`createSystemKeeps`). Returns what gives every world
 *  back the page's words the panel still holds off or on, as it closes. */
export function bindSystemRows(
  { rows, keeps }: SystemRows,
  watched: () => SystemsWorld,
  changed: () => void,
) {
  const write = worldWriter(watched, changed)
  for (const { system, button } of rows)
    write(
      button,
      'click',
      (world) => (systemApplies(system, world) ? world : undefined),
      (world) => keeps.switch(system, world, !systemOn(system, world)),
    )
  return () => keeps.giveBack()
}
