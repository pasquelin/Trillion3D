import type { StatsParts } from '../../../../sdk-core/src/modules/stats/report.ts'
import type { StatsTab } from '../../../../sdk-core/src/modules/stats/descriptor.ts'
import type { StatsWords } from '../../../../sdk-core/src/modules/stats/words.ts'
import type { StatsCorner } from './panel/layout.ts'
import type { MountedStats, StatsInstruments } from './panel/panel.ts'
export type { StatsCorner } from './panel/layout.ts'
export type { StatsInstruments, StatsInstrumentsReport } from './panel/panel.ts'
export type { DrawnQuality } from './drawnQuality.ts'
export type {
  CaptureCut,
  CaptureOptions,
  CaptureRun,
  Definition,
  Progress,
} from './panel/capture.ts'
export type { SeriesOptions } from './panel/series.ts'
import { families } from '../../session/host/families.ts'
import type { StatsSource } from './collect.ts'
import { fileStats } from './filed.ts'

export type { StatsSource } from './collect.ts'

/** A running stats module. */
export interface StatsHandle {
  /** Takes off everything `startStats` put on: the frame hook, the panel and the CPU step window. A panel
   *  still loading is not mounted. */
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
 * Starts the stats module on `world`: files its frames at once (`fileStats`), and mounts the panel
 * in `parent` when the `panel` part is on (loaded in the background, not before), with the
 * collector that builds its reports from them (`mountStats`): the report's code is the panel
 * family's, which a page with no panel never downloads. Without a world or a panel nothing could
 * read what it files, so nothing is filed (`IDLE_STATS`). The `cpu` part
 * reads a CPU step window of its own (`openCpuSteps`), open only while full reports are read,
 * which has the engine file its rows without the page's debug mode. The handle is returned at
 * once; `ready` settles with the panel.
 */
export function startStats(world: StatsSource | undefined, options: StatsOptions): StatsHandle {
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
