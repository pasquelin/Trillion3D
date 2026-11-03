import { READER_EVERY } from '../../../diagnostic/time/gpu/cadence.ts'
import { timedEvery, type StatsAsk, type StatsCollector } from '../collect.ts'
import type { ReaderState } from '../lazyReader.ts'
import { fill, make, put, setClass, setTitle } from './dom.ts'
import type { PanelWords } from './panelWords.ts'
import {
  AUTO,
  autoChoice,
  controlField,
  fieldApplies,
  keptList,
  makeSelect,
  makeSwitch,
  showChoices,
  type Choice,
  type Listed,
} from './pick.ts'
import { buildCapture, type CaptureRow } from './captureRow.ts'

/** What is measured beside the sampling, a switch (`SWITCHES`): the still pose's measurement. */
const SWITCHES = ['still'] as const
/** @internal The display's actions, in their row's order, each a button with its icon and its word
 *  (`control.<id>`): the display's pause, the window's reset, the download. */
export const ACTIONS = ['pause', 'reset', 'export'] as const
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

/** The sampling `every` as its choice says it: every image, else one image in `every`. */
export const everyText = ({ labelOf }: PanelWords, every: number) =>
  every === 1 ? labelOf('control.everyImage') : fill(labelOf('control.everyN'), { n: every })

/** A face of an action's button: its icon and its word, its hint its title. */
interface Face {
  text: string
  title: string
}

/** The instruments' controls in the panel's fixed block, each a row as a summary line reads, always
 *  laid out: what is measured (the GPU's sampling, the still pose, the world read, greyed on a
 *  page of one), then the display's actions in one row and the instruments' state in its own row (ok
 *  while it has nothing to say). */
export interface ControlsBlock {
  measure: HTMLElement
  /** The GPU's sampling: a select (four choices), the panel's own cadence first. */
  every: HTMLSelectElement
  /** The page's world read: a select of the page's worlds, its row greyed on a page of one. */
  world: HTMLSelectElement
  worldLine: HTMLElement
  actions: HTMLElement
  buttons: Map<ButtonId, HTMLButtonElement>
  state: HTMLElement
  /** The pause's two faces, made once: paused, it offers to resume. */
  faces: { pause: Face; resume: Face }
  /** The sampling's choices for the cadence in force, the worlds' for their count, each made
   *  again only when that changes (`keptList`). */
  everyList: (cadence: number) => readonly Listed[]
  worldList: (count: number) => readonly Listed[]
  /** The snap's row: its button and its definition (`captureRow.ts`). */
  capture: CaptureRow
}

/** The controls' words: their hints say the time reader's own cadence (`{every}`). */
const withCadence = (words: PanelWords): PanelWords => ({
  ...words,
  word: (key, field) => fill(words.word(key, field), { every: READER_EVERY }),
})

/** The face of the action `id`: `icon` and its word (`control.<id>`), its hint its title. */
const faceOf = ({ word, labelOf }: PanelWords, id: string, icon: string): Face => ({
  text: `${icon} ${labelOf(`control.${id}`)}`,
  title: word(`control.${id}`, 'hint'),
})

/** An action of the controls: a button wearing its `face` (`faceOf`), named by its word. */
function makeAction(words: PanelWords, id: (typeof ACTIONS)[number], face: Face) {
  const button = make('button', 't3s-ctl', face.text)
  button.type = 'button'
  button.title = face.title
  button.setAttribute('aria-label', words.labelOf(`control.${id}`))
  return button
}

/** The sampling's choices: the panel's own (`AUTO`, its title the `cadence` in force, `timedEvery`:
 *  every image while the details window is open), then each the viewer may choose. */
const everyChoices = (words: PanelWords, cadence: number): Choice[] => [
  autoChoice(words, 'every', { cadence: everyText(words, cadence), every: READER_EVERY }),
  ...EVERY_CHOICES.map((n): Choice => [String(n), everyText(words, n)]),
]

/** The page's worlds as the world's choice lists them: each by its place, `1/2`. */
const worldChoices = (count: number) =>
  Array.from({ length: count }, (_, i): Choice => [String(i), `${i + 1}/${count}`])

/** Makes the instruments' controls; each says in its hint what it does and what it costs. */
export function buildControls(panelWords: PanelWords): ControlsBlock {
  const words = withCadence(panelWords)
  const hint = (id: string) => words.word(`control.${id}`, 'hint')
  const every = makeSelect(hint('every')),
    world = makeSelect(hint('world'))
  const faces = {
    pause: faceOf(words, 'pause', ICONS.pause),
    resume: faceOf(words, 'resume', PLAY),
  }
  const buttons = new Map<ButtonId, HTMLButtonElement>([
    ...SWITCHES.map((id) => [id, makeSwitch(words.labelOf(`control.${id}`), hint(id))] as const),
    ...ACTIONS.map(
      (id) =>
        [
          id,
          makeAction(words, id, id === 'pause' ? faces.pause : faceOf(words, id, ICONS[id])),
        ] as const,
    ),
  ])
  const worldLine = controlField(words, 'world', world)
  const measure = make('div', 't3s-group')
  measure.append(
    controlField(words, 'every', every),
    ...SWITCHES.map((id) => controlField(words, id, buttons.get(id)!)),
    worldLine,
  )
  const state = make('span', 't3s-state')
  const capture = buildCapture(words)
  const actions = make('div', 't3s-group')
  actions.append(
    controlField(words, 'actions', ...ACTIONS.map((id) => buttons.get(id)!)),
    capture.line,
    controlField(words, 'state', state),
  )
  return {
    measure,
    every,
    world,
    worldLine,
    capture,
    actions,
    buttons,
    state,
    faces,
    everyList: keptList((cadence: number) => everyChoices(words, cadence)),
    worldList: keptList(worldChoices),
  }
}

/** What the readers' state row says, its hint and whether it warns: a fault first, then a world
 *  chosen that drew no frame yet, then the worst of the two readers, the instruments a build lacks
 *  named, then one not reading now (`closed`: it opens as the panel reads it, no warning); `ok`
 *  while both read. */
function stateOf(
  { word, labelOf }: PanelWords,
  readers: Record<'why' | 'time', ReaderState>,
  world: ReturnType<StatsCollector['world']>,
  fault: string | null,
) {
  const said = (
    key: string,
    values: Readonly<Record<string, string | number>> = {},
    warn = true,
  ) => ({
    text: fill(labelOf(key), values),
    hint: fill(word(key, 'hint'), values),
    warn,
  })
  if (fault) return said('reader.faulted', { message: fault })
  if (world.waiting) return said('reader.waiting', { n: world.index + 1 })
  const states = Object.values(readers)
  const worst = (['failed', 'missing', 'opening', 'closed'] as const).find((s) =>
    states.includes(s),
  )
  if (worst === 'missing') {
    const names = Object.entries(readers).filter(([, s]) => s === 'missing')
    return said('reader.missing', { names: names.map(([name]) => `diagnostic.${name}`).join(', ') })
  }
  return worst ? said(`reader.${worst}`, {}, worst !== 'closed') : said('reader.ok', {}, false)
}

/** The choices as `collector` stands: the sampling and the page's worlds (greyed on a page of
 *  one); the one asked chosen. */
function renderSelects(block: ControlsBlock, collector: StatsCollector) {
  const { ask } = collector,
    world = collector.world()
  const every = ask.every === null ? AUTO : String(ask.every)
  showChoices(block.every, block.everyList(timedEvery(ask)), every)
  showChoices(block.world, block.worldList(world.count), String(world.index))
  fieldApplies(block.worldLine, world.count > 1)
}

/** The controls as `collector` stands: each choice (`renderSelects`), the switch on or off, the
 *  pause's face, the instruments' state (`ok` while it has nothing to say, else what is wrong). */
export function renderControls(
  block: ControlsBlock,
  words: PanelWords,
  collector: StatsCollector,
  fault: string | null,
) {
  renderSelects(block, collector)
  const { ask } = collector
  const pressed: Partial<Record<ButtonId, boolean>> = { still: ask.drawStill, pause: ask.paused }
  for (const [id, button] of block.buttons)
    if (id in pressed) button.setAttribute('aria-pressed', String(pressed[id]))
  const pause = block.buttons.get('pause')!,
    face = ask.paused ? block.faces.resume : block.faces.pause
  put(pause, face.text)
  setTitle(pause, face.title)
  const state = stateOf(words, collector.readers(), collector.world(), fault)
  put(block.state, state.text)
  setTitle(block.state, state.hint)
  setClass(block.state, state.warn ? 't3s-state t3s-warn' : 't3s-state')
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
  block.every.addEventListener('change', () => {
    ask.every = block.every.value === AUTO ? null : Number(block.every.value)
    collector.refresh()
    changed()
  })
  block.world.addEventListener('change', () => {
    collector.watchAt(Number(block.world.value))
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
