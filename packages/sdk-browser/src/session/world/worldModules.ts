import { createModuleManager, type ModuleHooks } from '../../../../sdk-core/src/modules/manager.ts'
import type { ModuleOption, ModuleState } from '../../../../sdk-core/src/modules/descriptor.ts'
import {
  checkSkyOption,
  resolveSky,
  SKY_MODULE,
  type ResolvedSky,
} from '../../../../sdk-core/src/modules/sky/descriptor.ts'
import { DEFAULT_SKY_QUALITY } from '../../../../sdk-core/src/modules/sky/quality.ts'
import { STATS_MODULE, statsParts } from '../../../../sdk-core/src/modules/stats/descriptor.ts'
import type { RenderSettingSource } from '../../../../sdk-core/src/runtime/renderSettings.ts'
import type { Light } from '../../../../sdk-core/src/world/light/light.ts'
import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { textureJournals } from '../../../../sdk-core/src/texture/writes.ts'
import { startStats, type StatsHandle, type StatsSource } from '../../modules/stats/index.ts'
import { skyLights } from './skyLights.ts'

/** The modules a world runs. */
export type ModuleName = 'sky' | 'stats'

/** What the sky module gives the world while it runs: its parts resolved, and its own lights. */
export interface WorldSky {
  readonly resolved: ResolvedSky | undefined
  readonly lights: readonly Light[]
}

/** The sky of a world whose module is off, or has no module. */
export const NO_SKY: WorldSky = { resolved: undefined, lights: [] }

/** The sky module as it runs; rewritten in place when its merged parts change. */
type SkyRun = { resolved: ResolvedSky; lights: readonly Light[] }
type Run = SkyRun | StatsHandle

/** What a start needs of the world: the world the stats module watches, and where its panel stands. */
type Context = { world: StatsSource | undefined; panel: HTMLElement | undefined }

const skyRun = (parts: ModuleState['parts']): SkyRun => {
  const resolved = resolveSky(parts, DEFAULT_SKY_QUALITY)
  return { resolved, lights: skyLights(resolved) }
}

/** The stats module's start and stop: a collector that watches the context's world, its panel shown
 *  in the context's panel. */
const STATS_HOOKS: ModuleHooks<Context, Run> = {
  start: ({ world, panel }, parts) =>
    startStats(world, { parts: statsParts(parts), parent: panel }),
  stop: (run) => (run as StatsHandle).stop(),
}

/** Hears the backdrop's picture while the sky runs, `pictured` told at each of its writes, heard as
 *  a texture record's (`textureJournals.hear`, that record's writes alone): a disposal, which forgets
 *  the texture's own hearers, leaves it heard, so a picture written after it is shown again
 *  (`skyBackdrop.ts`). `follow` moves to the picture of the sky as it runs now, `stop` hears none.
 *  Owned by the sky's start, update and stop. */
function pictureHearing(pictured: (() => void) | undefined) {
  let heard: { map: Texture; stop: () => void } | undefined
  const stop = () => {
    heard?.stop()
    heard = undefined
  }
  return {
    follow(sky: SkyRun) {
      const map = sky.resolved.backdrop?.map as Texture | undefined
      if (heard?.map === map) return
      stop()
      if (!map || !pictured) return
      heard = { map, stop: textureJournals.hear(map, pictured) }
    },
    stop,
  }
}

/**
 * The modules of one world: the sky and the stats, their layered options (the scene's, the page's)
 * and what runs. A module that is off holds nothing: the sky has no lights and no parts, the stats
 * no collector. A change is applied at once and asks the lights to be written again.
 */
export function createWorldModules(host: {
  canvas: HTMLCanvasElement
  changed: () => void
  /** The backdrop's picture was written (`needsUpdate`, a video's frame): one more frame to draw. */
  pictured?: () => void
}) {
  let sky: SkyRun | undefined
  const context: Context = { world: undefined, panel: undefined }
  const hearing = pictureHearing(host.pictured)
  const manager = createModuleManager<ModuleName, Context, Run>([SKY_MODULE, STATS_MODULE], {
    sky: {
      start(_, parts) {
        sky = skyRun(parts)
        hearing.follow(sky)
        return sky
      },
      stop() {
        hearing.stop()
        sky = undefined
      },
      update(run, parts) {
        hearing.follow(Object.assign(run as SkyRun, skyRun(parts)))
      },
    },
    stats: STATS_HOOKS,
  })
  const write = (source: RenderSettingSource, name: ModuleName, value: ModuleOption) => {
    manager.set(source, name, value)
    context.panel = host.canvas.parentElement ?? undefined
    manager.apply(context)
    host.changed()
  }
  return {
    /** The sky module's resolved parts and lights while it runs. */
    get sky(): WorldSky {
      return sky ?? NO_SKY
    },
    /** The scene's word on the sky module (`scene.sky`), which the scene checked as it took it. */
    scene: (value: ModuleOption) => write('scene', 'sky', value),
    /** The page's words (`world.modules`): they hold over the scene's. A sky option no source could
     *  hold is refused before it is written, and nothing changes. */
    page: {
      /** Sets module `name`'s page value, over the scene's; a sky option is checked first. */
      set(name: ModuleName, value: ModuleOption) {
        if (name === 'sky') checkSkyOption(value)
        write('page', name, value)
      },
      /** Clears the page's value of module `name`, so the scene's word, if any, holds again. */
      clear: (name: ModuleName) => write('page', name, null),
      /** Whether module `name` runs now and who decided, with each part off or its merged fields. */
      state: (name: ModuleName) => manager.state(name),
    },
    /** The world the stats module watches, once the world is made. */
    bind(world: StatsSource) {
      context.world = world
    },
    /** Stops every running module. */
    dispose: () => manager.dispose(),
  }
}

/** What a world's modules are. */
export type WorldModules = ReturnType<typeof createWorldModules>
