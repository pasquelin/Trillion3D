import {
  createModuleManager,
  type ModuleHooks,
  type ModuleManager,
} from '../../../../sdk-core/src/modules/manager.ts'
import type {
  ModuleDescriptor,
  ModuleOption,
  ModuleState,
} from '../../../../sdk-core/src/modules/descriptor.ts'
import {
  checkSkyOption,
  resolveSky,
  type ResolvedSky,
} from '../../../../sdk-core/src/modules/sky/descriptor.ts'
import { DEFAULT_SKY_QUALITY } from '../../../../sdk-core/src/modules/sky/quality.ts'
import { statsParts } from '../../../../sdk-core/src/modules/stats/engine.ts'
import { ENGINE_MODULES, type EngineModuleName } from '../../../../sdk-core/src/modules/table.ts'
import type { RenderSettingSource } from '../../../../sdk-core/src/runtime/renderSettings.ts'
import type { Light } from '../../../../sdk-core/src/world/light/light.ts'
import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { textureJournals } from '../../../../sdk-core/src/texture/writes.ts'
import { startStats, type StatsHandle, type StatsSource } from '../../modules/stats/engine.ts'
import { skyLights } from './skyLights.ts'

/** The modules a world runs: every module of the engine (`ENGINE_MODULES`). */
export type ModuleName = EngineModuleName

/** A module of the world as an editor lists it (`world.modules.list()`): what its descriptor says
 *  of it, and its state now. */
export interface ModuleInfo extends Pick<
  ModuleDescriptor<ModuleName>,
  'name' | 'summary' | 'parts' | 'requires' | 'enabledByDefault'
> {
  /** Whether it runs now, who decided, and its merged parts (`world.modules.state(name)`). */
  readonly state: ModuleState
}

/** What the physics module starts and stops: the world's physics' own life (`createWorldPhysics`),
 *  each call harmless where the simulation already stands so. Declared here, beside the hooks that
 *  call it, so the physics' folders import it and no file outside them imports theirs. */
export interface PhysicsLife {
  /** Starts the simulation: its session opens, its code fetched the first time. */
  start(): void
  /** Ends the simulation: its session and its worker. */
  stop(): void
}

/** What the sky module gives the world while it runs: its parts resolved, and its own lights. */
export interface WorldSky {
  readonly resolved: ResolvedSky | undefined
  readonly lights: readonly Light[]
}

/** The sky of a world whose module is off, or has no module. */
export const NO_SKY: WorldSky = { resolved: undefined, lights: [] }

/** The sky module as it runs; rewritten in place when its merged parts change. */
type SkyRun = { resolved: ResolvedSky; lights: readonly Light[] }
type Run = SkyRun | StatsHandle | PhysicsLife | undefined

/** What a start needs of the world: the world the stats module watches, where its panel stands,
 *  and the life of its physics. */
type Context = {
  world: StatsSource | undefined
  panel: HTMLElement | undefined
  physics: PhysicsLife | undefined
}

const skyRun = (parts: ModuleState['parts']): SkyRun => {
  const resolved = resolveSky(parts, DEFAULT_SKY_QUALITY)
  return { resolved, lights: skyLights(resolved) }
}

/** The stats module's start and stop: a collector that watches the context's world, its panel shown
 *  in the context's panel, made for the parts switched on — parts that change start it again, as
 *  the manager does of a module that has no update hook. */
const STATS_HOOKS: ModuleHooks<Context, Run> = {
  start: ({ world, panel }, parts) =>
    startStats(world, { parts: statsParts(parts), parent: panel }),
  stop: (run) => (run as StatsHandle).stop(),
}

/** The physics module's start and stop: the only switch of the world's physics' life
 *  (`PhysicsLife`), bound in the context before any word on the module is written. */
const PHYSICS_HOOKS: ModuleHooks<Context, Run> = {
  start({ physics }) {
    physics?.start()
    return physics
  },
  stop: (run) => (run as PhysicsLife | undefined)?.stop(),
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

/** The sky module's start, update and stop: its parts resolved and its lights made, `held` told of
 *  the sky running now (none once it stops), its backdrop's picture heard through `hearing`. */
function skyHooks(
  hearing: ReturnType<typeof pictureHearing>,
  held: (sky: SkyRun | undefined) => void,
): ModuleHooks<Context, Run> {
  return {
    start(_, parts) {
      const sky = skyRun(parts)
      held(sky)
      hearing.follow(sky)
      return sky
    },
    stop() {
      hearing.stop()
      held(undefined)
    },
    update(run, parts) {
      hearing.follow(Object.assign(run as SkyRun, skyRun(parts)))
    },
  }
}

/** `state`, a reading of the manager's made for its caller alone, frozen down to its parts' fields:
 *  what the sources hold in them is theirs, and stays as they gave it. */
function frozenState({ enabled, by, parts }: ModuleState): ModuleState {
  for (const fields of Object.values(parts)) if (fields) Object.freeze(fields)
  return Object.freeze({
    enabled,
    by: typeof by === 'object' ? Object.freeze(by) : by,
    parts: Object.freeze(parts),
  })
}

/** Whether the frame draws each module: one drawn started, updated or stopped asks the lights to be
 *  written again (`createWorldModules`'s `changed`); the physics draws nothing. A module added to
 *  the table is decided here, or the types refuse it. */
const DRAWN: Readonly<Record<ModuleName, boolean>> = { sky: true, stats: true, physics: false }

/** Every module of the table (`ENGINE_MODULES`), in its order, as `manager` says it stands now: a
 *  frozen plain snapshot an editor lists, its switches read from it. */
const listOf = (manager: ModuleManager<ModuleName, Context>): readonly ModuleInfo[] =>
  Object.freeze(
    ENGINE_MODULES.map(({ name, summary, parts, requires, enabledByDefault }) =>
      Object.freeze({
        name,
        summary,
        parts,
        requires,
        enabledByDefault,
        state: frozenState(manager.state(name)),
      }),
    ),
  )

/** How a source's word on a module is written: through the manager, the drawn modules told, the
 *  physics' life asked to start where the word — a clear too — leaves its module on
 *  (`createWorldModules`). */
type Write = (source: RenderSettingSource, name: ModuleName, value: ModuleOption) => void

/** `source`'s word written through `write`, a sky option checked first: one no source could hold
 *  is refused before it is written, and nothing changes. */
const checkedWrite =
  (write: Write, source: RenderSettingSource) => (name: ModuleName, value: ModuleOption) => {
    if (name === 'sky') checkSkyOption(value)
    write(source, name, value)
  }

/**
 * The editor's words on the modules (`world.modules.editor`), written through `write`: an editor
 * hosting the world switches a module for its whole project, over whatever the page, the quality
 * and the scene say — a game's `world.physics.enabled = true` is kept as the page's word, and holds
 * again once the editor's is cleared. A sky option no source could hold is refused before it is
 * written, and nothing changes.
 */
function editorWords(write: Write) {
  return {
    /** Sets module `name`'s editor value, over every other source's; a sky option is checked
     *  first. */
    set: checkedWrite(write, 'editor'),
    /** Clears the editor's value of module `name`: the page's, the quality's or the scene's word,
     *  or the module's default, holds again. */
    clear: (name: ModuleName) => write('editor', name, null),
  }
}

/**
 * The page's words on the modules (`world.modules`), written through `write`: they hold over the
 * scene's and the quality's, under the editor's (`editor`). A sky option no source could hold is
 * refused before it is written, and nothing changes.
 */
function pageWords(manager: ModuleManager<ModuleName, Context>, write: Write) {
  return {
    /** Sets module `name`'s page value, over the scene's; a sky option is checked first. */
    set: checkedWrite(write, 'page'),
    /** Clears the page's value of module `name`, so a weaker source's word, or the module's
     *  default, holds again. */
    clear: (name: ModuleName) => write('page', name, null),
    /** Whether module `name` runs now and who decided, with each part off or its merged fields. */
    state: (name: ModuleName) => manager.state(name),
    /** Every module of the engine, in its order: its name, summary, parts, requirements, default
     *  and state now (`ModuleInfo`), a frozen snapshot — what an editor's list of modules shows. */
    list: () => listOf(manager),
    /** The editor's words, over the page's (`editorWords`). */
    editor: editorWords(write),
  }
}

/**
 * The modules of one world: every module of the engine (`ENGINE_MODULES`) — the sky, the stats and
 * the physics —, their layered options (the scene's, the page's, the editor's) and what runs. A
 * module that is off holds nothing: the sky has no lights and no parts, the stats no collector, the
 * physics no session. A change is applied at once; one that starts, updates or stops a module the
 * frame draws — the sky's lights, the stats' panel — asks the lights to be written again
 * (`changed`), and none else does: the physics' switch draws nothing, a word that changes nothing
 * nothing.
 */
export function createWorldModules(host: {
  canvas: HTMLCanvasElement
  changed: () => void
  /** The backdrop's picture was written (`needsUpdate`, a video's frame): one more frame to draw. */
  pictured?: () => void
}) {
  let sky: SkyRun | undefined
  const context: Context = { world: undefined, panel: undefined, physics: undefined }
  const hearing = pictureHearing(host.pictured)
  const manager = createModuleManager<ModuleName, Context, Run>(ENGINE_MODULES, {
    sky: skyHooks(hearing, (run) => void (sky = run)),
    stats: STATS_HOOKS,
    physics: PHYSICS_HOOKS,
  })
  // A word of any source on the physics module that leaves it on — a clear that gives the word to
  // another source's "on" among them — asks its life to start (`PhysicsLife.start`, harmless while
  // it runs), as a module already on runs no start hook: a simulation a fatal failure ended, its
  // module still on, starts again, the physics asked again next time as a family that did not
  // load is.
  const write: Write = (source, name, value) => {
    manager.set(source, name, value)
    context.panel = host.canvas.parentElement ?? undefined
    if (manager.apply(context).some((ran) => DRAWN[ran])) host.changed()
    if (name === 'physics' && manager.state(name).enabled) context.physics?.start()
  }
  const page = pageWords(manager, write)
  return {
    /** The sky module's resolved parts and lights while it runs. */
    get sky(): WorldSky {
      return sky ?? NO_SKY
    },
    /** The scene's word on the sky module (`scene.sky`), which the scene checked as it took it. */
    scene: (value: ModuleOption) => write('scene', 'sky', value),
    /** The page's words (`world.modules`, `pageWords`), the editor's among them. */
    page,
    /** The world the stats module watches, once the world is made. */
    bind(world: StatsSource) {
      context.world = world
    },
    /** The life of the world's physics, which the physics module starts and stops, bound once the
     *  physics is made and before any word on the module; returns the physics' switch
     *  (`world.physics.enabled`): the page's word on its module, as `world.modules.set` writes
     *  it. */
    bindPhysics(life: PhysicsLife) {
      context.physics = life
      return (on: boolean) => page.set('physics', on)
    },
    /** Stops every running module. */
    dispose: () => manager.dispose(),
  }
}

/** What a world's modules are. */
export type WorldModules = ReturnType<typeof createWorldModules>
