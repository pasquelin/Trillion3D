import { READER_EVERY } from '../../../diagnostic/time/gpu/cadence.ts'
import { timedEvery, type StatsAsk, type StatsCollector } from '../collect.ts'
import type { ReaderState } from '../lazyReader.ts'
import { fill, make, put, setClass, setTitle } from './dom.ts'
import type { PanelWords } from './panelWords.ts'
import {
  fieldApplies,
  makeField,
  makeSelect,
  makeSwitch,
  showChoices,
  type Choice,
} from './pick.ts'

/** The instruments' choices: the GPU's sampling, the world read (on a page of several). */
const SELECTS = ['every', 'world'] as const
type SelectId = (typeof SELECTS)[number]

/** What is measured beside the sampling, a switch (`SWITCHES`): the still pose's measurement; then
 *  the display's actions, each an icon (`ACTIONS`): the display's pause, the window's reset, the
 *  download. */
const SWITCHES = ['still'] as const
const ACTIONS = ['pause', 'reset', 'export'] as const
type ButtonId = (typeof SWITCHES)[number] | (typeof ACTIONS)[number]

/** Each action's icon, drawn as text (`\uFE0E`: never as an emoji); the pause's while paused is
 *  `PLAY`. */
const ICONS: Readonly<Record<(typeof ACTIONS)[number], string>> = {
  pause: '\u23F8\uFE0E',
  reset: '\u21BA',
  export: '\u2913',
}
const PLAY = '\u25B6\uFE0E'

/** The images between two GPU samples a viewer may choose: every image, 1 in 3, 1 in
 *  `READER_EVERY`; before them `AUTO`, none chosen: the panel's own cadence (`timedEvery`). */
const EVERY_CHOICES = [1, 3, READER_EVERY]
const AUTO = 'auto'

/** The sampling `every` as its choice says it: every image, else one image in `every`. */
export const everyText = ({ labelOf }: PanelWords, every: number) =>
  every === 1 ? labelOf('control.everyImage') : fill(labelOf('control.everyN'), { n: every })

/** The instruments' controls in the panel's fixed block, each a row as a summary line reads, always
 *  laid out: what is measured (the GPU's sampling, the still pose, the world read, greyed on a
 *  page of one), then the display's actions in one row with the readers' state under them (a dash
 *  while it has nothing to say). */
export interface ControlsBlock {
  measure: HTMLElement
  actions: HTMLElement
  worldLine: HTMLElement
  selects: Map<SelectId, HTMLSelectElement>
  buttons: Map<ButtonId, HTMLButtonElement>
  state: HTMLElement
}

/** An action of the controls: its icon alone, named `label`, its title the label and its `hint`. */
function makeAction(label: string, hint: string, icon: string) {
  const button = make('button', 't3s-ctl t3s-act', icon)
  button.type = 'button'
  button.title = `${label} — ${hint}`
  button.setAttribute('aria-label', label)
  return button
}

/** Makes the instruments' controls; each says in its hint what it does and what it costs. */
export function buildControls({ word, labelOf }: PanelWords): ControlsBlock {
  const name = (id: string) => labelOf(`control.${id}`)
  const hint = (id: string) => fill(word(`control.${id}`, 'hint'), { every: READER_EVERY })
  const selects = new Map(SELECTS.map((id) => [id, makeSelect(hint(id))]))
  const buttons = new Map<ButtonId, HTMLButtonElement>([
    ...SWITCHES.map((id) => [id, makeSwitch(name(id), hint(id))] as const),
    ...ACTIONS.map((id) => [id, makeAction(name(id), hint(id), ICONS[id])] as const),
  ])
  const field = (id: string, ...controls: HTMLElement[]) =>
    makeField(name(id), hint(id), ...controls)
  const worldLine = field('world', selects.get('world')!)
  const measure = make('div', 't3s-group')
  measure.append(
    field('every', selects.get('every')!),
    ...SWITCHES.map((id) => field(id, buttons.get(id)!)),
    worldLine,
  )
  const state = make('div', 't3s-state')
  const actions = make('div', 't3s-group')
  actions.append(field('actions', ...ACTIONS.map((id) => buttons.get(id)!)), state)
  return { measure, actions, worldLine, selects, buttons, state }
}

/** What the readers' state line says: a fault first, then a world chosen that drew no frame yet,
 *  then the worst of the two readers, the instruments a build lacks named; empty while both read
 *  (or none is open). */
function stateText(
  { labelOf }: PanelWords,
  readers: Record<'why' | 'time', ReaderState>,
  world: ReturnType<StatsCollector['world']>,
  fault: string | null,
) {
  if (fault) return fill(labelOf('reader.faulted'), { message: fault })
  if (world.waiting) return fill(labelOf('reader.waiting'), { n: world.index + 1 })
  const states = Object.values(readers)
  const worst = (['failed', 'missing', 'opening'] as const).find((s) => states.includes(s))
  if (worst !== 'missing') return worst ? labelOf(`reader.${worst}`) : ''
  const names = Object.entries(readers).filter(([, s]) => s === 'missing')
  return fill(labelOf('reader.missing'), {
    names: names.map(([name]) => `diagnostic.${name}`).join(', '),
  })
}

/** The sampling's choices: the panel's own, saying the cadence in force (`timedEvery`: every
 *  image while the details window is open), then each the viewer may choose. */
const everyChoices = (words: PanelWords, ask: StatsAsk): Choice[] => [
  [
    AUTO,
    fill(words.labelOf('control.everyAuto'), { cadence: everyText(words, timedEvery(ask)) }),
    false,
    fill(words.word('control.everyAuto', 'hint'), { every: READER_EVERY }),
  ],
  ...EVERY_CHOICES.map((n): Choice => [String(n), everyText(words, n)]),
]

/** The choices as `collector` stands: the sampling and the page's worlds (greyed on a page of
 *  one); the one asked chosen. */
function renderSelects(block: ControlsBlock, words: PanelWords, collector: StatsCollector) {
  const { ask } = collector,
    world = collector.world()
  const choices: Record<SelectId, [Choice[], string]> = {
    every: [everyChoices(words, ask), ask.every === null ? AUTO : String(ask.every)],
    world: [
      Array.from({ length: world.count }, (_, i) => [String(i), `${i + 1}/${world.count}`]),
      String(world.index),
    ],
  }
  for (const [id, select] of block.selects) showChoices(select, ...choices[id])
  fieldApplies(block.worldLine, world.count > 1)
}

/** The controls as `collector` stands: each choice (`renderSelects`), the switch on or off, the
 *  pause's icon, the readers' state (a dash while it has nothing to say). */
export function renderControls(
  block: ControlsBlock,
  words: PanelWords,
  collector: StatsCollector,
  fault: string | null,
) {
  renderSelects(block, words, collector)
  const { ask } = collector
  const pressed: Partial<Record<ButtonId, boolean>> = { still: ask.drawStill, pause: ask.paused }
  for (const [id, button] of block.buttons)
    if (id in pressed) button.setAttribute('aria-pressed', String(pressed[id]))
  put(block.buttons.get('pause')!, ask.paused ? PLAY : ICONS.pause)
  const said = stateText(words, collector.readers(), collector.world(), fault)
  put(block.state, said || '—')
  setTitle(block.state, said)
  setClass(block.state, said ? 't3s-state' : 't3s-state t3s-none')
}

/** What a toggle's click does to what is asked. */
const TOGGLES: Record<Exclude<ButtonId, 'reset' | 'export'>, (ask: StatsAsk) => void> = {
  still: (ask) => void (ask.drawStill = !ask.drawStill),
  pause: (ask) => void (ask.paused = !ask.paused),
}

/**
 * The controls bound to `collector`: the sampling (`AUTO` the panel's own) and a toggle change what
 * is asked — the time reader opened again when what it reads with changed (`refresh`) —, the
 * world's choice reads the world chosen; the reset empties its window, the download saves
 * (`save`). Each then has the panel draw again (`changed`).
 */
export function bindControls(
  block: ControlsBlock,
  collector: StatsCollector,
  save: () => void,
  changed: () => void,
) {
  const { ask } = collector
  for (const [id, select] of block.selects)
    select.addEventListener('change', () => {
      if (id === 'every') {
        ask.every = select.value === AUTO ? null : Number(select.value)
        collector.refresh()
      } else collector.watchAt(Number(select.value))
      changed()
    })
  for (const [id, button] of block.buttons)
    button.addEventListener('click', () => {
      if (id === 'export') return save()
      if (id === 'reset') collector.reset()
      else {
        TOGGLES[id](ask)
        collector.refresh()
      }
      changed()
    })
}
