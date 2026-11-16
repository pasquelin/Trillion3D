import type { StatsParts } from '../../../../sdk-core/src/modules/stats/report.ts'
import type { StatsTab } from '../../../../sdk-core/src/modules/stats/descriptor.ts'
import type { StatsWords } from '../../../../sdk-core/src/modules/stats/words.ts'
import { families } from '../../session/host/families.ts'
import { worldPartsOf } from '../../session/world/session.ts'
import type { StatsSource } from './collect.ts'
import { fileStats } from './filed.ts'
import type { StatsCorner } from './panel/layout.ts'
import type { MountedStats, StatsInstruments } from './panel/panel.ts'

/** A running stats module. */
export interface StatsHandle {
  /** Takes off everything the start put on: the frame hook, the panel and the CPU step window. A
   *  panel still loading is not mounted. Of a panel `startStats` opened on a world, also gives the
   *  page's word on the stats module back to what it was before the opening (`startStats`). */
  stop(): void
  /** Settles once the panel is mounted, at once without a panel; rejects when the panel failed to
   *  load, after the module has stopped. */
  ready: Promise<void>
  /** The panel's instruments as a script reads and takes them (`read()`, `report`: what its
   *  download saves; `snap`, `series`, `record`: the view's images with their records, each one
   *  zip); `null` until the panel is mounted, and without a panel. */
  readonly instruments: StatsInstruments | null
  /** Opens the panel on `tab` for this mount, as `StatsOptions.tab` does: never kept as the
   *  viewer's choice. A panel still loading opens on it. */
  show(tab: StatsTab): void
}

/** Where the stats module starts and what it shows. */
export interface StatsOptions {
  /** Where the panel is mounted; without it no panel is made, whatever `parts.panel` says. */
  parent?: HTMLElement
  /** The parts switched on (`statsParts`). */
  parts: StatsParts
  /** The corner the panel starts in. */
  corner?: StatsCorner
  /** The tab the panel opens on, for this mount only: the viewer's own choice, kept per view
   *  size, stays theirs and is shown again on the next mount without it. */
  tab?: StatsTab
  /** The page's translations of the panel's labels and hints. */
  words?: StatsWords
  /** The page's live worlds, the watched one among them (the first made is the main view): with
   *  others, or views beside the main one, the report gets an `All worlds` section, and the panel
   *  tags the watched world's place. */
  worlds?: () => readonly StatsSource[]
}

/** A stats module that files nothing: it shows nothing and has nothing to stop. */
const IDLE_STATS: StatsHandle = {
  stop() {},
  ready: Promise.resolve(),
  instruments: null,
  show() {},
}

/**
 * Opens the stats panel on `world` through its stats module's switch (`world.modules`): the page's
 * word on the module becomes `options.parts` (as `world.modules.set('stats', parts)` writes it), so
 * the module runs, its code and its panel's family loaded as its start loads them, and
 * `world.modules.state('stats')` says so; the panel stands in `options.parent`, as `options` shows
 * it, where the module's own stands in the canvas' parent. The handle's `stop` closes it and gives
 * the page's word back to what it was before the opening — none, off, or the parts it held — unless
 * the page wrote its own word on the module meanwhile, which holds. The module switched off while
 * the panel shows closes it: the switch is the one truth of what shows. A panel opened over another
 * on the same world takes its place, the word before the first given back at its close. A source
 * no world made has no switch: the panel runs on it alone (`runStats`).
 */
export function startStats(world: StatsSource | undefined, options: StatsOptions): StatsHandle {
  const modules = worldPartsOf(world)?.modules
  return modules ? modules.openStats(options) : runStats(world, options)
}

/**
 * Runs the stats module on `world`: files its frames at once (`fileStats`), and mounts the panel
 * in `parent` when the `panel` part is on (loaded in the background, not before), with the
 * collector that builds its reports from them (`mountStats`): the report's code is the panel
 * family's, which a page with no panel never downloads. Without a world or a panel nothing could
 * read what it files, so nothing is filed (`IDLE_STATS`). The `cpu` part
 * reads a CPU step window of its own (`openCpuSteps`), open only while full reports are read,
 * which has the engine file its rows without the page's debug mode. The handle is returned at
 * once; `ready` settles with the panel. What the world's stats module starts (`worldModules.ts`).
 */
export function runStats(world: StatsSource | undefined, options: StatsOptions): StatsHandle {
  const { parts, parent } = options
  if (!(world && parts.panel && parent)) return IDLE_STATS
  const filed = fileStats(world, parts)
  let panel: MountedStats | null = null,
    stopped = false,
    tab = options.tab
  const stop = () => {
    stopped = true
    panel?.stop()
    filed.stop()
  }
  const ready = families.statsPanel
    .load()
    .then(({ mountStats }) => {
      if (stopped) return
      panel = mountStats(parent, filed, parts, options.worlds, {
        corner: options.corner ?? 'bottom-left',
        tab,
        words: options.words,
      })
    })
    .catch((error) => {
      stop()
      throw error
    })
  return {
    stop,
    ready,
    get instruments() {
      return panel?.instruments ?? null
    },
    show(asked) {
      tab = asked
      panel?.show?.(asked)
    },
  }
}
