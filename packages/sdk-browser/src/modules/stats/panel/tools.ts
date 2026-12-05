import type { DiagnosticGroup } from '../../../../../sdk-core/src/diagnostic/views.ts'
import { diagnosticOf } from '../../../api/diagnosticApi.ts'
import { make, setTitle } from './dom.ts'
import type { PanelWords } from './panelWords.ts'
import {
  controlField,
  fieldApplies,
  makeSelect,
  makeSwitch,
  showChoices,
  worldWriter,
  type Choice,
  type Listed,
} from './pick.ts'
import {
  bindQualityRows,
  buildQualityRows,
  renderQualityRows,
  type QualityRows,
  type QualityWorld,
} from './qualityRows.ts'
import { appendAll } from '../../../../../math/src/sequence/lists.ts'
import type { StatsReport } from '../../../../../sdk-core/src/modules/stats/report.ts'
import { bindSystemRows, buildSystemRows, renderSystemRows, type SystemRows } from './systemRows.ts'
import type { SystemsWorld } from './systems.ts'

/** What the panel's own controls need of a world (`world.diagnostic`): its view mode, read and
 *  written, the modes it offers, its cut's freeze; its quality (`QualityWorld`); its systems'
 *  switches (`SystemsWorld`); and a frame asked once one changed. */
export interface ViewWorld extends QualityWorld, SystemsWorld {
  diagnostic?: { mode?: string; readonly modes?: readonly string[]; freeze?: boolean }
  invalidate?(): void
}

/** The modes of the world read, as the view control lists them: read at the start, when the
 *  viewer opens the list, and while the world offers no more than one (its session not open
 *  yet); the modes it refused when asked, greyed; the list they make (`viewChoices`), made again
 *  only when the modes or the refusals change (`null` till then). */
interface ViewSeen {
  world: ViewWorld | null
  modes: readonly string[]
  refused: Set<string>
  listed: readonly Listed[] | null
}

/** The panel's own controls, the first group of its controls whatever tab is open: the view mode
 *  of the world read, what the mode shows its title, the cut's freeze, the resolution and the
 *  quality (`QualityRows`); each a row (`line`) always laid out, greyed while the world lacks it
 *  (`fieldApplies`). The engine's systems follow in a group of their own (`SystemRows`). */
export interface ToolsBlock {
  box: HTMLElement
  viewLine: HTMLElement
  view: HTMLSelectElement
  freezeLine: HTMLElement
  freeze: HTMLButtonElement
  quality: QualityRows
  systems: SystemRows
  seen: ViewSeen
}

/** Makes the panel's own controls, each a row: the view's choice, the freeze's switch, the
 *  resolution's and the quality's choices; and the systems' group (`buildSystemRows`). */
export function buildTools(words: PanelWords): ToolsBlock {
  const view = makeSelect(words.word('control.view', 'hint'))
  const freeze = makeSwitch(words.labelOf('control.freeze'), words.word('control.freeze', 'hint'))
  const viewLine = controlField(words, 'view', view)
  const freezeLine = controlField(words, 'freeze', freeze)
  const quality = buildQualityRows(words)
  const box = make('div', 't3s-group')
  box.append(viewLine, freezeLine, quality.resolutionLine, quality.qualityLine)
  const seen: ViewSeen = { world: null, modes: [], refused: new Set(), listed: null }
  const systems = buildSystemRows(words)
  return { box, viewLine, view, freezeLine, freeze, quality, systems, seen }
}

/** Reads the modes `world` offers, the normal image (`beauty`) first; another world forgets the
 *  refusals of the last; the list is made again when they changed. */
function readModes(seen: ViewSeen, world: ViewWorld) {
  if (seen.world !== world) seen.refused = new Set()
  const offered = world.diagnostic?.modes ?? []
  const modes = offered.includes('beauty')
    ? ['beauty', ...offered.filter((m) => m !== 'beauty')]
    : offered
  const same =
    seen.world === world &&
    modes.length === seen.modes.length &&
    modes.every((mode, i) => mode === seen.modes[i])
  seen.world = world
  if (same) return
  seen.modes = modes
  seen.listed = null
}

/** Whether the engine does not draw `mode` here (`DIAGNOSTICS`). */
const unavailable = (mode: string) => diagnosticOf(mode)?.available === false

/** What `mode` shows: the page's words (`view.<mode>`), else the engine's own. */
const modeHint = ({ word }: PanelWords, mode: string) =>
  word(`view.${mode}`, 'hint') || (diagnosticOf(mode)?.reason ?? '')

/** A mode's group as the view control lists it: the engine's (`DiagnosticCapability.group`), or
 *  `other` for a mode the engine does not declare. */
type ViewGroup = DiagnosticGroup | 'other'

/** The groups of the view control in its order, each its place: the render first, on its own, the
 *  modes the engine does not declare last. A group the engine adds is a type error here until it
 *  is given its place. */
const VIEW_GROUP_ORDER: Readonly<Record<ViewGroup, number>> = {
  render: 0,
  geometry: 1,
  materials: 2,
  lighting: 3,
  temporal: 4,
  shadowMaps: 5,
  surfaceAtlas: 6,
  probes: 7,
  sampledLights: 8,
  hair: 9,
  volumes: 10,
  other: 11,
}

/** The groups in the view control's order. */
const VIEW_GROUPS = (Object.keys(VIEW_GROUP_ORDER) as ViewGroup[]).sort(
  (a, b) => VIEW_GROUP_ORDER[a] - VIEW_GROUP_ORDER[b],
)

/** @internal The group of the view control `mode` is listed under: the one the engine declares
 *  beside it (`DIAGNOSTICS`), `other` for a mode it does not declare. */
export const viewGroupOf = (mode: string): ViewGroup => diagnosticOf(mode)?.group ?? 'other'

/** A mode as the view control lists it: in the page's words (`view.<mode>`), its hint what its
 *  colours mean; one the engine does not draw here, or the world refused, greyed, said in the
 *  panel's words (`control.viewUnavailable`, `control.viewRefused`). */
function viewChoice(words: PanelWords, seen: ViewSeen, mode: string): Choice {
  const { word, labelOf } = words
  const label = labelOf(`view.${mode}`)
  if (unavailable(mode))
    return [
      mode,
      `${label} — ${labelOf('control.viewUnavailable')}`,
      true,
      `${word('control.viewUnavailable', 'hint')} ${modeHint(words, mode)}`.trim(),
    ]
  if (seen.refused.has(mode))
    return [
      mode,
      `${label} — ${labelOf('control.viewRefused')}`,
      true,
      word('control.viewRefused', 'hint'),
    ]
  return [mode, label, false, modeHint(words, mode)]
}

/** The view control's list: the render first on its own, then each group (`VIEW_GROUPS`) the world
 *  offers a mode of, under its words (`viewGroup.<group>`), its modes in the world's order. */
function viewChoices(words: PanelWords, seen: ViewSeen): Listed[] {
  const listed: Listed[] = []
  for (const group of VIEW_GROUPS) {
    const choices = seen.modes
      .filter((mode) => viewGroupOf(mode) === group)
      .map((mode) => viewChoice(words, seen, mode))
    if (group === 'render') appendAll(listed, choices)
    else if (choices.length)
      listed.push({
        label: words.labelOf(`viewGroup.${group}`),
        hint: words.word(`viewGroup.${group}`, 'hint'),
        choices,
      })
  }
  return listed
}

/** The panel's own controls as `world` stands: its mode chosen, what the mode shows the choice's
 *  title, its freeze on or off, its resolution and quality (`renderQualityRows`), its systems and
 *  the GPU time each took in `report` (`renderSystemRows`); a row the world lacks greyed
 *  (`fieldApplies`), never removed. The list is made once for the modes read (`ViewSeen.listed`): a
 *  tick writes the choice alone. */
export function renderTools(
  block: ToolsBlock,
  words: PanelWords,
  world: ViewWorld,
  report: StatsReport | null = null,
) {
  const { seen } = block
  if (seen.world !== world || seen.modes.length < 2) readModes(seen, world)
  const diagnostic = world.diagnostic
  fieldApplies(block.viewLine, seen.modes.length > 0)
  const mode = diagnostic?.mode ?? 'beauty'
  seen.listed ??= viewChoices(words, seen)
  showChoices(block.view, seen.listed, mode)
  setTitle(block.view, modeHint(words, mode) || words.word('control.view', 'hint'))
  fieldApplies(block.freezeLine, typeof diagnostic?.freeze === 'boolean')
  block.freeze.setAttribute('aria-pressed', String(Boolean(diagnostic?.freeze)))
  renderQualityRows(block.quality, world)
  renderSystemRows(block.systems, world, report)
}

/**
 * The panel's own controls bound to the world read (`watched`, `worldWriter`): the view's list read
 * again as the viewer opens it, with the pointer or the keyboard (its focus); a mode chosen is
 * written to the world (`world.diagnostic.mode`, the page's own mechanism), and greyed when the
 * world kept the one it had; the freeze toggled; the resolution and the quality chosen
 * (`bindQualityRows`); a system turned off or on (`bindSystemRows`). Each has the world and the
 * panel draw again. Returns what gives back the page's words the systems' switches still hold.
 */
export function bindTools(block: ToolsBlock, watched: () => ViewWorld, changed: () => void) {
  const { view, freeze, seen } = block
  const reread = () => {
    readModes(seen, watched())
    changed()
  }
  view.addEventListener('pointerdown', reread)
  view.addEventListener('focus', reread)
  const write = worldWriter(watched, changed)
  const diagnostic = (world: ViewWorld) => world.diagnostic
  write(view, 'change', diagnostic, (own) => {
    const asked = view.value
    own.mode = asked
    if (own.mode === asked || seen.refused.has(asked)) return
    seen.refused.add(asked)
    seen.listed = null
  })
  write(freeze, 'click', diagnostic, (own) => void (own.freeze = !own.freeze))
  bindQualityRows(block.quality, watched, changed)
  return bindSystemRows(block.systems, watched, changed)
}
