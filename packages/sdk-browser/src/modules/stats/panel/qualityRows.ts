import type { QualityResolution } from '../../../session/world/quality.ts'
import {
  MIN_RENDER_SCALE,
  QUALITY_PRESETS,
  RESOLUTION_MODE_NAMES,
  RESOLUTION_MODES,
  STANDARD_RESOLUTION,
  drawsResolutionMode,
  type QualityPreset,
  type ResolutionMode,
} from '../../../../../sdk-core/src/runtime/qualityNames.ts'
import { fill, format } from './dom.ts'
import type { PanelWords } from './panelWords.ts'
import {
  AUTO,
  autoChoice,
  controlField,
  fieldApplies,
  keptList,
  makeSelect,
  showChoices,
  worldWriter,
  type Choice,
  type Listed,
} from './pick.ts'

/** What the resolution's and the quality's rows need of a world: its quality (`world.quality`), the
 *  preset read — `'custom'` once a group the page set differs from it — and written, the
 *  resolution read and written. */
export interface QualityWorld {
  quality?: {
    get preset(): QualityPreset | 'auto' | 'custom'
    set preset(next: QualityPreset | 'auto')
    resolution: QualityResolution
  }
  invalidate?(): void
}

/** The value the two selects show for a state beyond their choices: a scale of the page's own, a
 *  dynamic mode below the native one, groups at levels of their own (the preset `'custom'`). */
const CUSTOM = 'custom'

/** How a select's state stands to its choices: `null` one of them; `''` beyond them; a preset (or
 *  `AUTO`) beyond them over that preset, the one the viewer chose here. */
type Beyond = string | null

/** The resolution's and the quality's rows, each a select (more than three choices), each list made
 *  again only when how the state stands to the choices changes (`Beyond`, `keptList`). */
export interface QualityRows {
  resolutionLine: HTMLElement
  resolution: HTMLSelectElement
  qualityLine: HTMLElement
  quality: HTMLSelectElement
  /** The resolution's list, the greyed `CUSTOM` last while the world's state is beyond its
   *  choices. */
  resolutionList: (beyond: Beyond) => readonly Listed[]
  /** The quality's list, alike, the `CUSTOM` choice naming the preset chosen here under it. */
  qualityList: (beyond: Beyond) => readonly Listed[]
  /** The preset the viewer chose last, and on which world: the groups the page set keep their own
   *  level under it, so the world reads `'custom'` and the panel names it (`control.customOver`). */
  chosen: { world: QualityWorld | null; preset: string | null }
}

/** A resolution mode as its choice says it: its name and the share of the display it asks per axis
 *  (`control.resolutionChoice`), its hint filled from the same (`{pct}`, `{ratio}`); one the engine
 *  draws at a floor above it (`drawsResolutionMode`) greyed, said in the panel's words
 *  (`control.resolutionBelow`). */
function resolutionChoice({ word, labelOf }: PanelWords, mode: ResolutionMode): Choice {
  const scale = RESOLUTION_MODES[mode]
  const values = {
    pct: format(scale * 100, '%'),
    ratio: Number((1 / scale).toFixed(1)),
    least: format(MIN_RENDER_SCALE * 100, '%'),
  }
  const named = fill(labelOf('control.resolutionChoice'), {
    name: labelOf(`resolution.${mode}`),
    pct: values.pct,
  })
  if (drawsResolutionMode(mode))
    return [mode, named, false, fill(word(`resolution.${mode}`, 'hint'), values)]
  const below = `${named} — ${labelOf('control.resolutionBelow')}`
  return [mode, below, true, fill(word('control.resolutionBelow', 'hint'), values)]
}

/** `choices`, and while the state is beyond them (`Beyond`) `choices` with the greyed `CUSTOM`
 *  choice last: `control.custom`, or `control.customOver` naming the preset chosen under it (its
 *  choice's text, `named`). */
function withCustom(
  { word, labelOf }: PanelWords,
  choices: readonly Choice[],
  named: (value: string) => string = () => '',
) {
  return keptList((beyond: Beyond): readonly Listed[] => {
    if (beyond === null) return choices
    const key = beyond ? 'control.customOver' : 'control.custom'
    const values = { preset: beyond && named(beyond) }
    return [...choices, [CUSTOM, fill(labelOf(key), values), true, fill(word(key, 'hint'), values)]]
  })
}

/** Makes the resolution's and the quality's rows: the engine's own first (`autoChoice`), then each
 *  mode (`RESOLUTION_MODES`), each preset (`QUALITY_PRESETS`). */
export function buildQualityRows(words: PanelWords): QualityRows {
  const { word, labelOf } = words
  const resolution = makeSelect(word('control.resolution', 'hint')),
    quality = makeSelect(word('control.quality', 'hint'))
  const presets = QUALITY_PRESETS.map((preset): Choice => {
    const key = `quality.${preset}`
    return [preset, labelOf(key), false, word(key, 'hint')]
  })
  return {
    resolutionLine: controlField(words, 'resolution', resolution),
    resolution,
    qualityLine: controlField(words, 'quality', quality),
    quality,
    resolutionList: withCustom(words, [
      autoChoice(words, 'resolution'),
      ...RESOLUTION_MODE_NAMES.map((mode) => resolutionChoice(words, mode)),
    ]),
    qualityList: withCustom(words, [autoChoice(words, 'quality'), ...presets], (value) =>
      labelOf(value === AUTO ? 'control.qualityAuto' : `quality.${value}`),
    ),
    chosen: { world: null, preset: null },
  }
}

/** The resolution's choice: `AUTO` for the engine's own (`STANDARD_RESOLUTION`, no scale of the
 *  page's), its mode for a fixed one, `CUSTOM` for a scale of the page's own or a dynamic one, the
 *  frame budget's `'auto'` among them. */
const resolutionValue = (resolution: QualityResolution) =>
  resolution.standard
    ? AUTO
    : resolution.scale === undefined && !resolution.dynamic
      ? resolution.mode
      : CUSTOM

/** The resolution's and the quality's rows as `world` stands, greyed on a world with no quality;
 *  a state beyond the choices shows the greyed `CUSTOM` one, which names the preset the viewer
 *  chose on this world under the page's own levels. */
export function renderQualityRows(rows: QualityRows, world: QualityWorld) {
  const { quality } = world
  fieldApplies(rows.resolutionLine, quality !== undefined)
  fieldApplies(rows.qualityLine, quality !== undefined)
  if (!quality) return
  const resolution = resolutionValue(quality.resolution),
    preset = quality.preset,
    { chosen } = rows
  const over = chosen.world === world ? (chosen.preset ?? '') : ''
  showChoices(rows.resolution, rows.resolutionList(resolution === CUSTOM ? '' : null), resolution)
  showChoices(rows.quality, rows.qualityList(preset === CUSTOM ? over : null), preset)
}

/** The resolution's and the quality's choices bound to the world read (`watched`, `worldWriter`):
 *  a choice writes the page's own mechanism (`world.quality.resolution`, `world.quality.preset`),
 *  as the quality page does — `AUTO` the engine's own resolution (`STANDARD_RESOLUTION`, the page's
 *  scale cleared), the benchmark's levels. */
export function bindQualityRows(
  rows: QualityRows,
  watched: () => QualityWorld,
  changed: () => void,
) {
  const write = worldWriter(watched, changed)
  const quality = (world: QualityWorld) => world.quality
  write(rows.resolution, 'change', quality, (own) => {
    const value = rows.resolution.value
    own.resolution = value === AUTO ? STANDARD_RESOLUTION : { mode: value as ResolutionMode }
  })
  write(rows.quality, 'change', quality, (own) => {
    const preset = rows.quality.value as QualityPreset | 'auto'
    own.preset = preset
    rows.chosen = { world: watched(), preset }
  })
}
