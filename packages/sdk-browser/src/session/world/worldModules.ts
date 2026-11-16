import {
  createModuleManager,
  type ModuleHooks,
  type ModuleManager,
} from '../../../../sdk-core/src/modules/manager.ts'
import type {
  ModuleDecision,
  ModuleDescriptor,
  ModuleOption,
  ModuleState,
} from '../../../../sdk-core/src/modules/descriptor.ts'
import {
  checkSkyOption,
  resolveSky,
  type ResolvedSky,
  DEFAULT_SKY_QUALITY,
} from '../../../../sdk-core/src/modules/sky/engine.ts'
import { statsParts } from '../../../../sdk-core/src/modules/stats/engine.ts'
import type { StatsParts } from '../../../../sdk-core/src/modules/stats/report.ts'
import { ENGINE_MODULES, type EngineModuleName } from '../../../../sdk-core/src/modules/table.ts'
import type { RenderSettingSource } from '../../../../sdk-core/src/runtime/renderSettings.ts'
import type { Light } from '../../../../sdk-core/src/world/light/light.ts'
import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { textureJournals } from '../../../../sdk-core/src/texture/writes.ts'
import {
  runStats,
  type StatsHandle,
  type StatsOptions,
  type StatsSource,
} from '../../modules/stats/engine.ts'
import { createWorldTerrains, type WorldTerrains } from '../../modules/terrain/engine.ts'
import type { WorldAnimation } from '../../modules/animation/engine.ts'
import { createCompilerLife } from '../../compiler/engine.ts'
import { createPawnLife, type PawnSwitch } from '../../modules/pawn/life/engine.ts'
import { skyLights } from '../../modules/sky/read/engine.ts'
import { skyDrawsCode } from '../../modules/sky/world/engine.ts'
import { wordsGone } from './liveModuleState.ts'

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

/** What every life a module's hooks switch may hear besides its switch: that a session the world
 *  opened. A stop written while the session opened found none to give back through, and its
 *  preparation made what the module held then: the life gives that back now, while its module is
 *  off, and does nothing while it runs. A life whose module holds nothing in a session has none. */
interface ModuleLife {
  opened?(): void
}

/** What the physics module starts and stops: the world's physics' own life (`createWorldPhysics`),
 *  each call harmless where the simulation already stands so. Declared here, beside the hooks that
 *  call it, so the physics' folders import it and no file outside them imports theirs. */
export interface PhysicsLife extends ModuleLife {
  /** Starts the simulation: its session opens, its code fetched the first time. */
  start(): void
  /** Ends the simulation: its session and its worker. */
  stop(): void
}

/** What the particles module starts and stops: the world's particle set's life
 *  (`createParticleSet`), each call harmless where the set already stands so. Declared here, beside
 *  the hooks that call it, as the physics' is. */
export interface ParticlesLife extends ModuleLife {
  /** Attaches the declared pools to the world's frames, in the order they were declared, each
   *  started again from its beginning. */
  start(): void
  /** Detaches every pool, left declared, and gives back what the GPU holds of them. */
  stop(): void
  /** A session the world opened: while the module is off, gives back what it holds of them, as a
   *  stop does; nothing while it runs. */
  opened(): void
}

/** What the audio module starts and stops: the world's listener's life (`WorldListener._life`),
 *  each call harmless where the world already plays so. Declared here, beside the hooks that call
 *  it, as the physics' is. */
export interface AudioLife extends ModuleLife {
  /** Plays again what the world's scene declares, each sound as if it entered the world now. */
  start(): void
  /** Stops every voice and lets go of the world's sound, its sounds left declared. */
  stop(): void
}

/** What the effects module switches: the life of the world's effect chain (`createEffectsLife`),
 *  each kind of pass drawn as the module's parts leave it. Declared here, beside the hooks that call
 *  it, as the physics' is. */
export interface EffectsLife extends ModuleLife {
  /** Lets the kinds `parts` leave on draw — none where `parts` is absent, the module off —, gives
   *  back what the open session holds of those turned off, and draws the next image as it says. */
  switch(parts: ModuleState['parts'] | undefined): void
  /** A session the world opened: gives back what it holds of the kinds off now — its preparation
   *  asked them while they were on, no session yet to hear a switch —; nothing where none is off. */
  opened(): void
}

/** What the guides module switches: the life of the world's guides (`createGuidesLife`), drawn and
 *  their transform controls' bodies made as the module's parts leave them. Declared here, beside the
 *  hooks that call it, as the physics' is. */
export interface GuidesLife extends ModuleLife {
  /** Draws the world's guides while `parts` is present — the module on —, the transform controls'
   *  bodies while its part `transform` is on, and gives back what the open session holds of them
   *  once they are drawn no more. */
  switch(parts: ModuleState['parts'] | undefined): void
  /** A session the world opened: while the guides are drawn no more, gives back what it holds of
   *  them, as the turn off does; nothing while they are drawn. */
  opened(): void
}

/** What the benchmark module stops: the life of the world's hardware benchmark (`benchmarkLife`),
 *  whose runs read the module's state as they are asked, so its start starts nothing. Declared here,
 *  beside the hooks that call it, as the physics' is. */
export interface BenchmarkLife extends ModuleLife {
  /** Ends every run of the world under way, refused at once, nothing kept — its measure stopped
   *  where no other world waits on it —; a world being disposed ends them with its own end. */
  stop(): void
}

/** What the compiler module starts and stops: the stop of the world's ragdoll fits under way
 *  (`createCompilerLife`), which a fit's run reads as it starts. A world holds nothing else of the
 *  compiler — its compiled module is the page's, kept once compiled, each run's workers its
 *  call's. Declared here, beside the hooks that call it, as the physics' is. */
export interface CompilerLife extends ModuleLife {
  /** A stop made anew, which the world's fits from now on run under. */
  start(): void
  /** Refuses every fit of the world under way at once (`MODULE_OFF`), its run cancelled; nothing
   *  while the world is being disposed, whose scene names no world from then on. */
  stop(): void
  /** The signal the world's fits run under now. */
  signal(): AbortSignal
}

/** What the pawn module starts and stops: its word on the world's controls (`createPawnLife`,
 *  `pawnSwitch`), made with the world's modules and bound to the controls once they are made, each
 *  call harmless where they already stand so. Declared here, beside the hooks that call it, as the
 *  physics' is. */
export interface PawnLife extends ModuleLife {
  /** The controller of the character or the pawn in hand made again, its family fetched where it
   *  has not come, its first frame asked. */
  start(): void
  /** The controllers of the character and the pawn in hand given back, with the controls' part the
   *  pawn family made; the kind, the pawn in hand and the settings kept. */
  stop(): void
  /** The world's controls, made after its modules: each turn told to them from then on. */
  bind(controls: PawnSwitch): void
}

/** What the foliage module starts and stops: its word on the world's copies that scale with the
 *  density, turned and those copies written again at each turn, the surfaces its models hold let go
 *  at its stop (`createFoliageLife`); a call that needs the module reads the world's own word
 *  (`world.modules.state('foliage')`). Declared here, beside the hooks that call it, as the
 *  physics' is. */
export interface FoliageLife extends ModuleLife {
  /** The copies that scale with the density drawn again at the world's density. */
  start(): void
  /** Those copies drawn none, the surfaces the world's models hold let go; nothing while the world
   *  is being disposed. */
  stop(): void
}

/** What the world partition module starts, turns and stops: the life of the page's control of the
 *  world's partition and of the HLOD actors over its feed (`createPartitionLife`), each call
 *  harmless where the world already stands so. Declared here, beside the hooks that call it, as the
 *  physics' is. */
export interface PartitionLife extends ModuleLife {
  /** The HLOD actors drawn as `hlod` says — the part `hlod` on, the `hlodEnabled` setting decides —;
   *  nothing of the page's partition comes back: the page asks it again. */
  start(hlod: boolean): void
  /** The page's sources, grids' ranges and cells' listeners let go, no HLOD cell held nor drawn. */
  stop(): void
  /** The part `hlod` turned: off, no HLOD cell held nor drawn; on, the setting decides. */
  hlod(on: boolean): void
}

/** A slot module's word on a world's sessions, one for the world's life, held with its switches
 *  and handed by reference to every session it opens (`EngineContext`'s gates), so each reads it
 *  live: `drawn`, whether they draw what the module's row of the pass slots draws — written in
 *  place by the module's life (`createSlotLife`). Each module makes its own, with its default. The
 *  deformation's is one too, no slot module's: whether the sessions draw their models deformed,
 *  which its life writes (`createDeformationLife`) and each session follows when told. */
export interface SlotGate {
  drawn: boolean
}

/** What a module behind a row of the renderer's pass slots starts and stops — the path tracer's,
 *  the volumes', the decals', the subsurface scattering's, the sampled lighting's, the water's, the
 *  ambient occlusion's, the hair strands', the fog's, the translucency volume's, the reflection captures', the planar reflections', the sorted translucency's, the light that bounces', the shadows', the automatic
 *  exposure's, the displacement's, the instruments' —, and of the light
 *  profiles, the light functions, the rect light pictures, the virtual textures' streaming and the
 *  baked light, which have no row, the session following their word when told
 *  (`Engine.followLightProfiles`, `Engine.followLightFunctions`, `Engine.followRectLightPictures`,
 *  `Engine.followVirtualTextures`, `Engine.followBakedLight`): its life
 *  (`createSlotLife`), its gate
 *  on the world's sessions written as the module runs, each call harmless where the gate already
 *  stands so. Declared here, beside the hooks that call it, as the physics' is. */
export interface SlotLife extends ModuleLife {
  /** The world's sessions draw what the row draws again, the open one asked an image. */
  start(): void
  /** No session of the world draws it: the open one gives back all the row's code holds. */
  stop(): void
  /** A session the world opened: while the module is off, gives back what the row's code holds —
   *  its preparation may have drawn, or asked programs, before the stop reached it —, as a stop
   *  does; nothing while it runs. */
  opened(): void
}

/** What the deformation module starts and stops: the life of the world's deformation
 *  (`createDeformationLife`), its gate on the world's sessions written as the module runs, each
 *  call harmless where the gate already stands so. Declared here, beside the hooks that call it, as
 *  the physics' is. */
export interface DeformationLife extends ModuleLife {
  /** The world's sessions draw their models deformed again: the open one follows the word, its
   *  code asked where a model deforms and its models deformed once it arrived. */
  start(): void
  /** No session of the world deforms: the open one draws its models at rest, and gives back all
   *  the deformation's code holds. */
  stop(): void
  /** A session the world opened follows the word as it stands now, whatever it is: it read it as
   *  it was prepared, and a turn written since reached no session. */
  opened(): void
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
type Run =
  | SkyRun
  | StatsRun
  | PhysicsLife
  | PawnLife
  | WorldTerrains
  | ParticlesLife
  | AudioLife
  | WorldAnimation
  | EffectsLife
  | BenchmarkLife
  | GuidesLife
  | SlotLife
  | CompilerLife
  | DeformationLife
  | PartitionLife
  | undefined

/** The lives the world's modules switch (`ModuleLife`), each under its module's name: every one is
 *  told a session opened (`sessionOpened`), none by a line of its own. */
type Lives = {
  physics: PhysicsLife | undefined
  particles: ParticlesLife | undefined
  /** The life of the world's listener (`AudioLife`), given with the world's modules. */
  audio: AudioLife | undefined
  /** The life of the world's effect chain (`EffectsLife`), given with the world's modules. */
  effects: EffectsLife | undefined
  /** The life of the world's hardware benchmark (`BenchmarkLife`), given with the world's modules;
   *  none for a world that runs no benchmark (a headless one). */
  benchmark: BenchmarkLife | undefined
  /** The life of the world's guides (`GuidesLife`), given with the world's modules. */
  guides: GuidesLife | undefined
  /** The pawn module's word on the world's controls (`PawnLife`), made with the world's modules
   *  and bound to the controls once they are made (`bindPawn`). */
  pawn: PawnLife
  /** The life of the world's path tracer (`SlotLife`), given with the world's modules. */
  pathTracing: SlotLife | undefined
  /** The life of the world's heterogeneous volumes (`SlotLife`), given with the world's modules. */
  volumes: SlotLife | undefined
  /** The life of the world's decals (`SlotLife`), given with the world's modules. */
  decals: SlotLife | undefined
  /** The life of the world's subsurface scattering (`SlotLife`), given with the world's modules. */
  subsurface: SlotLife | undefined
  /** The life of the world's sampled lighting (`SlotLife`), given with the world's modules. */
  sampledLights: SlotLife | undefined
  /** The life of the world's single-layer water (`SlotLife`), given with the world's modules. */
  water: SlotLife | undefined
  /** The life of the world's ambient occlusion (`SlotLife`), given with the world's modules. */
  ambientOcclusion: SlotLife | undefined
  /** The life of the world's hair strands (`SlotLife`), given with the world's modules. */
  hair: SlotLife | undefined
  /** The life of the world's fog volumes (`SlotLife`), given with the world's modules. */
  fog: SlotLife | undefined
  /** The life of the world's translucency lighting volume (`SlotLife`), given with the world's
   *  modules. */
  translucencyVolume: SlotLife | undefined
  /** The life of the world's reflection captures (`SlotLife`), given with the world's modules. */
  reflectionCaptures: SlotLife | undefined
  /** The life of the world's planar reflections (`SlotLife`), given with the world's modules. */
  planarReflections: SlotLife | undefined
  /** The life of the world's sorted translucency (`SlotLife`), given with the world's modules. */
  sortedTranslucency: SlotLife | undefined
  /** The life of the world's traced reflections (`SlotLife`), given with the world's modules. */
  reflections: SlotLife | undefined
  /** The life of the world's light that bounces (`SlotLife`), given with the world's modules. */
  bounce: SlotLife | undefined
  /** The life of the world's shadows (`SlotLife`), given with the world's modules. */
  shadows: SlotLife | undefined
  /** The life of the sky's code in the world's sessions (`SlotLife`), given with the world's
   *  modules. */
  sky: SlotLife | undefined
  /** The life of the world's light profiles (`SlotLife`), given with the world's modules. */
  lightProfiles: SlotLife | undefined
  /** The life of the world's light functions (`SlotLife`), given with the world's modules. */
  lightFunctions: SlotLife | undefined
  /** The life of the world's automatic exposure (`SlotLife`), given with the world's modules. */
  autoExposure: SlotLife | undefined
  /** The life of the world's rect light pictures (`SlotLife`), given with the world's modules. */
  rectLightPictures: SlotLife | undefined
  /** The life of the world's displaced relief (`SlotLife`), given with the world's modules. */
  displacement: SlotLife | undefined
  /** The life of the world's virtual textures' streaming (`SlotLife`), given with the world's
   *  modules. */
  virtualTextures: SlotLife | undefined
  /** The life of the world's baked light (`SlotLife`), given with the world's modules. */
  bakedLight: SlotLife | undefined
  /** The life of the world's foliage (`FoliageLife`), given with the world's modules. */
  foliage: FoliageLife | undefined
  /** The life of the world's instruments (`SlotLife`), given with the world's modules. */
  instruments: SlotLife | undefined
  /** The life of the world's deformation (`DeformationLife`), given with the world's modules. */
  deformation: DeformationLife | undefined
  /** The life of the world's partition (`PartitionLife`), given with the world's modules. */
  worldPartition: PartitionLife | undefined
  /** The stop of the world's ragdoll fits (`CompilerLife`), made with the world's modules. */
  compiler: CompilerLife
}

/** What a start needs of the world: the world the stats module watches, where its panel stands,
 *  the lives its modules switch, its terrains and its animation. */
type Context = {
  world: StatsSource | undefined
  panel: HTMLElement | undefined
  lives: Lives
  terrains: WorldTerrains
  /** The world's animation (`createWorldAnimation`), given with the world's modules. */
  animation: WorldAnimation | undefined
}

/** Tells each of `lives` that has the word that a session the world opened (`ModuleLife.opened`):
 *  what the session holds of a module off is given back by that module's own life. */
function sessionOpened(lives: Lives) {
  for (const life of Object.values(lives)) life?.opened?.()
}

const skyRun = (parts: ModuleState['parts']): SkyRun => {
  const resolved = resolveSky(parts, DEFAULT_SKY_QUALITY)
  return { resolved, lights: skyLights(resolved) }
}

/** A stats panel a page opened on the world (`startStats`, `openStats`): how it shows, the page's
 *  word on the stats module it wrote, and the page's word that stood before it, given back at its
 *  close. */
interface StatsAsk {
  shown: Omit<StatsOptions, 'parts'>
  word: StatsParts
  before: ModuleDecision | undefined
}

/** The stats module as it runs: its merged parts, and the run of them mounted now (`runStats`) for
 *  the page's panel `for`, none for the module's own. */
interface StatsRun {
  parts: ModuleState['parts']
  for: StatsAsk | undefined
  handle: StatsHandle
}

/** What the stats module holds between its words: the page's panel open now, and its run. */
type StatsHeld = { asked: StatsAsk | undefined; run: StatsRun | undefined }

/** The stats module's run of `parts` mounted for `asked`: a collector that watches the context's
 *  world, its panel shown in the page's panel's parent as it asks, else the module's own, in the
 *  context's panel. */
const mountedStats = (
  { world, panel }: Context,
  asked: StatsAsk | undefined,
  parts: StatsRun['parts'],
) => ({
  for: asked,
  handle: runStats(world, {
    ...asked?.shown,
    parts: statsParts(parts),
    parent: asked ? asked.shown.parent : panel,
  }),
})

/** The stats module's start and stop: its run mounted for the page's panel open now (`held`), made
 *  for the parts switched on — parts that change start it again, as the manager does of a module
 *  that has no update hook. */
const statsHooks = (held: StatsHeld): ModuleHooks<Context, Run> => ({
  start: (context, parts) => (held.run = { parts, ...mountedStats(context, held.asked, parts) }),
  stop(run) {
    ;(run as StatsRun).handle.stop()
    if (held.run === run) held.run = undefined
  },
})

/** A life a module starts and stops, held in the context (`Lives`). */
type StartedLife =
  | PhysicsLife
  | ParticlesLife
  | AudioLife
  | SlotLife
  | CompilerLife
  | DeformationLife
  | FoliageLife
  | PawnLife

/** The start and stop of a module that is a life the world holds in the context, read at the start:
 *  the only switch of the world's physics' life (`PhysicsLife`), bound before any word on the
 *  module is written, and of its particles', its listener's, its path tracer's, its volumes', its
 *  decals', its subsurface scattering's, its sampled lighting's, its water's, its ambient
 *  occlusion's, its hair strands', its fog's, its translucency volume's, its reflection captures', its planar reflections', its sorted translucency's, its light that bounces', its shadows', its light profiles', its light functions', its automatic exposure's, its rect light pictures', its displaced relief's, its virtual textures', its baked light's and its instruments' lives (`ParticlesLife`, `AudioLife`, `SlotLife`), of the
 *  stop of its ragdoll fits (`CompilerLife`), of its deformation's life (`DeformationLife`) and of
 *  its foliage's (`FoliageLife`) and of its pawn's word on its controls (`PawnLife`),
 *  given with the world's modules, before their first start. */
const lifeHooks = (
  life:
    | 'physics'
    | 'particles'
    | 'audio'
    | 'pathTracing'
    | 'volumes'
    | 'decals'
    | 'subsurface'
    | 'sampledLights'
    | 'water'
    | 'ambientOcclusion'
    | 'hair'
    | 'fog'
    | 'translucencyVolume'
    | 'reflectionCaptures'
    | 'planarReflections'
    | 'sortedTranslucency'
    | 'reflections'
    | 'bounce'
    | 'shadows'
    | 'lightProfiles'
    | 'lightFunctions'
    | 'autoExposure'
    | 'rectLightPictures'
    | 'displacement'
    | 'virtualTextures'
    | 'bakedLight'
    | 'foliage'
    | 'pawn'
    | 'instruments'
    | 'compiler'
    | 'deformation',
): ModuleHooks<Context, Run> => ({
  start({ lives }) {
    lives[life]?.start()
    return lives[life]
  },
  stop: (run) => (run as StartedLife | undefined)?.stop(),
})

/** The start, update and stop of a module that is a life switched by its parts, held in the
 *  context: the effects' (`EffectsLife`), each kind drawn as its part is switched, every kind off
 *  once the module stops, and the guides' (`GuidesLife`), drawn and their transform controls made as
 *  the module and its part `transform` run. */
const switchHooks = (life: 'effects' | 'guides'): ModuleHooks<Context, Run> => ({
  start({ lives }, parts) {
    lives[life]?.switch(parts)
    return lives[life]
  },
  stop: (run) => (run as EffectsLife | GuidesLife | undefined)?.switch(undefined),
  update: (run, parts) => (run as EffectsLife | GuidesLife | undefined)?.switch(parts),
})

/** The start and stop of a module that is a word alone, read where a call asks it — the glTF
 *  export's (`refuseGltfExportOff`), which an export reads before its code is fetched —: the world
 *  holds nothing of it to start nor to give back. */
const WORD_HOOKS: ModuleHooks<Context, Run> = { start: () => undefined, stop: () => {} }

/** The benchmark module's start and stop: the world's benchmark's life (`BenchmarkLife`), which a
 *  start leaves as it stands — a run is asked, never resumed — and a stop ends the runs of. */
const BENCHMARK_HOOKS: ModuleHooks<Context, Run> = {
  start: ({ lives }) => lives.benchmark,
  stop: (run) => (run as BenchmarkLife | undefined)?.stop(),
}

/** The terrain module's start, update and stop: the world's terrains (`WorldTerrains`), built and
 *  released, its grass part grown and released alone as it is switched. */
const TERRAIN_HOOKS: ModuleHooks<Context, Run> = {
  start({ terrains }, parts) {
    terrains.start(parts.grass !== false)
    return terrains
  },
  stop: (run) => (run as WorldTerrains).stop(),
  update: (run, parts) => (run as WorldTerrains).grow(parts.grass !== false),
}

/** The world partition module's start, update and stop: the world's partition's life
 *  (`PartitionLife`), the HLOD actors turned alone as its part `hlod` is switched. */
const PARTITION_HOOKS: ModuleHooks<Context, Run> = {
  start({ lives }, parts) {
    lives.worldPartition?.start(parts.hlod !== false)
    return lives.worldPartition
  },
  stop: (run) => (run as PartitionLife | undefined)?.stop(),
  update: (run, parts) => (run as PartitionLife | undefined)?.hlod(parts.hlod !== false),
}

/** The animation module's start, update and stop: the world's animation (`WorldAnimation`), its
 *  step advancing the mixers while it runs and the sequences while its part `cinematics` does. */
const ANIMATION_HOOKS: ModuleHooks<Context, Run> = {
  start({ animation }, parts) {
    animation?.run(parts.cinematics !== false)
    return animation
  },
  stop: (run) => (run as WorldAnimation | undefined)?.stop(),
  update: (run, parts) => (run as WorldAnimation | undefined)?.run(parts.cinematics !== false),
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

/** The life of the sky's code in the world's sessions (`lives.sky`) as the sky runs now: started
 *  where it has a part the code draws (`skyDrawsCode`), stopped where it has none — a sky of air and
 *  sun alone fetches nothing, and one that loses its last such part gives back all the open session
 *  holds of the sky. */
const followSkyCode = (lives: Lives, sky: SkyRun) =>
  skyDrawsCode(sky.resolved) ? lives.sky?.start() : lives.sky?.stop()

/** The sky module's start, update and stop: its parts resolved and its lights made, `held` told of
 *  the sky running now (none once it stops), its backdrop's picture heard through `hearing`, and
 *  the life of its code in the world's sessions (`lives.sky`, `SlotLife`) following its parts
 *  (`followSkyCode`) and stopped with it: a stop gives back all the open session holds of the sky. */
function skyHooks(
  hearing: ReturnType<typeof pictureHearing>,
  held: (sky: SkyRun | undefined) => void,
  lives: Lives,
): ModuleHooks<Context, Run> {
  return {
    start(_, parts) {
      const sky = skyRun(parts)
      held(sky)
      hearing.follow(sky)
      followSkyCode(lives, sky)
      return sky
    },
    stop() {
      hearing.stop()
      held(undefined)
      lives.sky?.stop()
    },
    update(run, parts) {
      const sky = Object.assign(run as SkyRun, skyRun(parts))
      hearing.follow(sky)
      followSkyCode(lives, sky)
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
 *  written again (`createWorldModules`'s `changed`); the physics and the audio draw nothing, and
 *  the terrain writes no light: a terrain built again asks its own frame (`world.invalidate`), and
 *  so do the particles, each pool attached or let go. A module added to the table is decided here,
 *  or the types refuse it. */
const DRAWN: Readonly<Record<ModuleName, boolean>> = {
  sky: true,
  stats: true,
  physics: false,
  terrain: false,
  particles: false,
  audio: false,
  // A start asks its own frame where it makes a controller again (`PawnLife`).
  pawn: false,
  // Its start asks its own frame where what it held still plays (`WorldAnimation.run`).
  animation: false,
  // A kind switched touches the chain, which asks its own frame (`EffectsLife`).
  effects: false,
  // It measures the machine before a world's first image, never in a frame.
  benchmark: false,
  // A turn of its word asks its own frame (`GuidesGate.switch`).
  guides: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  pathTracing: false,
  // A world holds none of it: nothing drawn.
  compiler: false,
  // A turn asks the open session's image itself where it changed what is drawn
  // (`DeformationLife`, through the world's `follow`).
  deformation: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  volumes: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  decals: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  subsurface: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  sampledLights: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  water: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  ambientOcclusion: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  hair: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  fog: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  translucencyVolume: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  reflectionCaptures: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  planarReflections: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  sortedTranslucency: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  reflections: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  bounce: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  shadows: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  lightProfiles: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  lightFunctions: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  autoExposure: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  rectLightPictures: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  displacement: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  virtualTextures: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  bakedLight: false,
  // A turn writes the copies that scale with the density again, which asks their frame.
  foliage: false,
  // A turn asks the open session's image itself (`SlotLife`, through the world's `turned`).
  instruments: false,
  // A word alone, read by an export: nothing drawn.
  gltfExport: false,
  // A turn of its part `hlod` asks the open session's image itself (`PartitionLife`).
  worldPartition: false,
}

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

/** How a source's word on a module is written: through the manager, the drawn modules told. */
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
 * refused before it is written, and nothing changes. A word that leaves the physics module on asks
 * its life to start (`PhysicsLife.start`, harmless while it runs), as a module already on runs no
 * start hook: a simulation a fatal failure ended, its module still on, starts again, the physics
 * asked again next time as a family that did not load is.
 */
function pageWords(manager: ModuleManager<ModuleName, Context>, write: Write, context: Context) {
  const setPage = checkedWrite(write, 'page')
  return {
    /** Sets module `name`'s page value, over the scene's; a sky option is checked first. */
    set(name: ModuleName, value: ModuleOption) {
      setPage(name, value)
      if (name === 'physics' && value && manager.state(name).enabled) context.lives.physics?.start()
    },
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

/** What a world hands its modules as they are made (`createWorldModules`). */
interface ModulesHost {
  canvas: HTMLCanvasElement
  changed: () => void
  /** The backdrop's picture was written (`needsUpdate`, a video's frame): one more frame to draw. */
  pictured?: () => void
  /** The life of the world's particles (`createParticleSet`), which the particles module starts
   *  and stops: given here, as the modules on by default start as they are made. */
  particles?: ParticlesLife
  /** The life of the world's listener (`WorldListener._life`), which the audio module starts and
   *  stops, given here for the same reason. */
  audio?: AudioLife
  /** The world's animation (`createWorldAnimation`), which the animation module runs and stops,
   *  given here for the same reason; disposed with the modules. */
  animation?: WorldAnimation
  /** The life of the world's effect chain (`createEffectsLife`), which the effects module switches,
   *  given here for the same reason. */
  effects?: EffectsLife
  /** The life of the world's hardware benchmark (`benchmarkLife`), which the benchmark module
   *  stops, given here for the same reason; none for a world that runs no benchmark. */
  benchmark?: BenchmarkLife
  /** The life of the world's guides (`createGuidesLife`), which the guides module switches, given
   *  here for the same reason. */
  guides?: GuidesLife
  /** The life of the world's deformation (`createDeformationLife`), which the deformation module
   *  starts and stops, given here for the same reason. */
  deformation?: DeformationLife
  /** The life of the world's path tracer (`createSlotLife`), which the path tracing module starts
   *  and stops, given here for the same reason. */
  pathTracing?: SlotLife
  /** The life of the world's heterogeneous volumes (`createSlotLife`), which the volumes module
   *  starts and stops, given here for the same reason. */
  volumes?: SlotLife
  /** The life of the world's decals (`createSlotLife`), which the decals module starts and stops,
   *  given here for the same reason. */
  decals?: SlotLife
  /** The life of the world's subsurface scattering (`createSlotLife`), which the subsurface module
   *  starts and stops, given here for the same reason. */
  subsurface?: SlotLife
  /** The life of the world's sampled lighting (`createSlotLife`), which the sampled lights module
   *  starts and stops, given here for the same reason. */
  sampledLights?: SlotLife
  /** The life of the world's single-layer water (`createSlotLife`), which the water module starts
   *  and stops, given here for the same reason. */
  water?: SlotLife
  /** The life of the world's ambient occlusion (`createSlotLife`), which the ambient occlusion
   *  module starts and stops, given here for the same reason. */
  ambientOcclusion?: SlotLife
  /** The life of the world's hair strands (`createSlotLife`), which the hair module starts and
   *  stops, given here for the same reason. */
  hair?: SlotLife
  /** The life of the world's fog volumes (`createSlotLife`), which the fog module starts and
   *  stops, given here for the same reason. */
  fog?: SlotLife
  /** The life of the world's translucency lighting volume (`createSlotLife`), which the
   *  translucency volume module starts and stops, given here for the same reason. */
  translucencyVolume?: SlotLife
  /** The life of the world's reflection captures (`createSlotLife`), which the reflection
   *  captures module starts and stops, given here for the same reason. */
  reflectionCaptures?: SlotLife
  /** The life of the world's planar reflections (`createSlotLife`), which the planar reflections
   *  module starts and stops, given here for the same reason. */
  planarReflections?: SlotLife
  /** The life of the world's sorted translucency (`createSlotLife`), which the sorted translucency
   *  module starts and stops, given here for the same reason. */
  sortedTranslucency?: SlotLife
  /** The life of the world's traced reflections (`createSlotLife`), which the traced reflections
   *  module starts and stops, given here for the same reason. */
  reflections?: SlotLife
  /** The life of the world's light that bounces (`createSlotLife`), which the bounce module starts
   *  and stops, given here for the same reason. */
  bounce?: SlotLife
  /** The life of the world's shadows (`createSlotLife`), which the shadows module starts and
   *  stops, given here for the same reason. */
  shadows?: SlotLife
  /** The life of the sky's code in the world's sessions (`createSlotLife`), which the sky module
   *  starts and stops, given here for the same reason. */
  sky?: SlotLife
  /** The life of the world's light profiles (`createSlotLife`), which the light profiles module
   *  starts and stops, given here for the same reason. */
  lightProfiles?: SlotLife
  /** The life of the world's light functions (`createSlotLife`), which the light functions module
   *  starts and stops, given here for the same reason. */
  lightFunctions?: SlotLife
  /** The life of the world's automatic exposure (`createSlotLife`), which the automatic exposure
   *  module starts and stops, given here for the same reason. */
  autoExposure?: SlotLife
  /** The life of the world's rect light pictures (`createSlotLife`), which the rect light pictures
   *  module starts and stops, given here for the same reason. */
  rectLightPictures?: SlotLife
  /** The life of the world's displaced relief (`createSlotLife`), which the displacement module
   *  starts and stops, given here for the same reason. */
  displacement?: SlotLife
  /** The life of the world's virtual textures' streaming (`createSlotLife`), which the virtual
   *  textures module starts and stops, given here for the same reason. */
  virtualTextures?: SlotLife
  /** The life of the world's baked light (`createSlotLife`), which the baked light module starts
   *  and stops, given here for the same reason. */
  bakedLight?: SlotLife
  /** The life of the world's foliage (`createFoliageLife`), which the foliage module starts and
   *  stops, given here for the same reason. */
  foliage?: FoliageLife
  /** The life of the world's instruments (`createSlotLife`), which the instruments module starts
   *  and stops, given here for the same reason. */
  instruments?: SlotLife
  /** The life of the world's partition (`createPartitionLife`), which the world partition module
   *  starts, turns and stops, given here for the same reason. */
  worldPartition?: PartitionLife
}

/** What the modules of a world made with `host` start with: no world nor panel for the stats yet,
 *  no physics' life bound yet, the pawn's word bound to no controls yet (`createPawnLife`), the
 *  world's terrains, the stop of its ragdoll fits (`compiler`), and the lives and the animation
 *  `host` gives. */
const contextOf = (host: ModulesHost, compiler: CompilerLife): Context => ({
  world: undefined,
  panel: undefined,
  lives: {
    physics: undefined,
    particles: host.particles,
    audio: host.audio,
    pawn: createPawnLife(),
    effects: host.effects,
    benchmark: host.benchmark,
    guides: host.guides,
    pathTracing: host.pathTracing,
    volumes: host.volumes,
    decals: host.decals,
    subsurface: host.subsurface,
    sampledLights: host.sampledLights,
    water: host.water,
    ambientOcclusion: host.ambientOcclusion,
    hair: host.hair,
    fog: host.fog,
    translucencyVolume: host.translucencyVolume,
    reflectionCaptures: host.reflectionCaptures,
    planarReflections: host.planarReflections,
    sortedTranslucency: host.sortedTranslucency,
    reflections: host.reflections,
    bounce: host.bounce,
    shadows: host.shadows,
    sky: host.sky,
    lightProfiles: host.lightProfiles,
    lightFunctions: host.lightFunctions,
    autoExposure: host.autoExposure,
    rectLightPictures: host.rectLightPictures,
    displacement: host.displacement,
    virtualTextures: host.virtualTextures,
    bakedLight: host.bakedLight,
    foliage: host.foliage,
    instruments: host.instruments,
    deformation: host.deformation,
    worldPartition: host.worldPartition,
    compiler,
  },
  terrains: createWorldTerrains(),
  animation: host.animation,
})

/** Each module's hooks, by its name: the sky's made over `hearing`, `held` told of the sky running
 *  now, and the world's `lives`; the stats' over what they hold between their words (`stats`). A
 *  module added to the table is given its hooks here, or the types refuse it. */
const moduleHooks = (
  hearing: ReturnType<typeof pictureHearing>,
  held: (sky: SkyRun | undefined) => void,
  lives: Lives,
  stats: StatsHeld,
): Readonly<Record<ModuleName, ModuleHooks<Context, Run>>> => ({
  sky: skyHooks(hearing, held, lives),
  stats: statsHooks(stats),
  physics: lifeHooks('physics'),
  terrain: TERRAIN_HOOKS,
  particles: lifeHooks('particles'),
  audio: lifeHooks('audio'),
  pawn: lifeHooks('pawn'),
  animation: ANIMATION_HOOKS,
  effects: switchHooks('effects'),
  benchmark: BENCHMARK_HOOKS,
  guides: switchHooks('guides'),
  pathTracing: lifeHooks('pathTracing'),
  compiler: lifeHooks('compiler'),
  deformation: lifeHooks('deformation'),
  volumes: lifeHooks('volumes'),
  decals: lifeHooks('decals'),
  subsurface: lifeHooks('subsurface'),
  sampledLights: lifeHooks('sampledLights'),
  water: lifeHooks('water'),
  ambientOcclusion: lifeHooks('ambientOcclusion'),
  hair: lifeHooks('hair'),
  fog: lifeHooks('fog'),
  translucencyVolume: lifeHooks('translucencyVolume'),
  reflectionCaptures: lifeHooks('reflectionCaptures'),
  planarReflections: lifeHooks('planarReflections'),
  sortedTranslucency: lifeHooks('sortedTranslucency'),
  reflections: lifeHooks('reflections'),
  bounce: lifeHooks('bounce'),
  shadows: lifeHooks('shadows'),
  lightProfiles: lifeHooks('lightProfiles'),
  lightFunctions: lifeHooks('lightFunctions'),
  autoExposure: lifeHooks('autoExposure'),
  rectLightPictures: lifeHooks('rectLightPictures'),
  displacement: lifeHooks('displacement'),
  virtualTextures: lifeHooks('virtualTextures'),
  bakedLight: lifeHooks('bakedLight'),
  foliage: lifeHooks('foliage'),
  instruments: lifeHooks('instruments'),
  gltfExport: WORD_HOOKS,
  worldPartition: PARTITION_HOOKS,
})

/**
 * The modules of one world: every module of the engine (`ENGINE_MODULES`) — the sky, the stats, the
 * physics, the terrain, the particles, the audio, the animation, the effects, the benchmark, the
 * guides, the path tracing, the compiler, the volumes, the decals, the subsurface scattering, the
 * sampled lighting, the water, the deformation, the ambient occlusion, the hair, the fog, the
 * translucency volume, the reflection captures, the planar reflections, the sorted translucency, the light that bounces, the shadows, the light profiles, the light functions, the automatic exposure, the rect light pictures, the displacement, the virtual textures, the baked light, the foliage, the instruments, the glTF export and the world partition —, their
 * layered options (the scene's, the page's, the editor's) and what runs. A module that is off holds nothing: the sky has
 * no lights and no parts, nothing of its code fetched nor held, the stats no collector, the physics no session, the terrain no component
 * built, the particles no pool attached nor anything on the GPU, the audio no voice nor audio
 * context, the animation nothing advanced nor waited for, the effects no pass drawn nor anything of
 * theirs on the GPU, the benchmark no run, no worker nor code fetched, the guides nothing drawn,
 * picked nor fetched, the path tracing no view traced, nothing of it held nor fetched, the compiler no fit under way, a world holding nothing else of it, the volumes nothing drawn, read nor fetched, the decals nothing laid, asked nor fetched, the subsurface scattering nothing drawn nor fetched, the sampled lighting nothing drawn, held nor fetched, its lights walked, the water nothing shaded, held nor fetched, the deformation no record, result nor pass, its models drawn at rest, the ambient occlusion nothing drawn, held nor fetched, the lighting applying none, the hair no strand drawn, read, held nor fetched, the fog no volume built and no local fog volume drawn, held nor fetched, the height fog's analytic law drawn all the same, the translucency volume no volume made, held nor fetched, the surfaces lit from it reading black, the reflection captures no capture made, held nor fetched, the lighting reading none, the scene's captures kept declared, the planar reflections no mirrored view drawn, laid, held nor fetched, the scene's planar reflections kept declared, the sorted translucency no layer sorted, held nor fetched, every layer blended in drawing order, the light that bounces no probe rigged, held nor fetched, the pixels reading the sky light's irradiance, the shadows no map planned, held nor fetched, no light taking a shadow, the light profiles no atlas made nor file asked, every lamp shining as one with none, the light functions no atlas drawn nor function evaluated, every lamp shining as one that wears none, the automatic exposure nothing measured, held nor fetched, an automatic exposure held as the manual method holds it, the rect light pictures no atlas made nor drawn, every rectangle shining as one that names no picture, the displacement nothing tessellated, held nor fetched, the displaced surfaces drawn flat, the virtual textures nothing streamed, every texture drawn from what its pages hold, the baked light no lightmap read nor made, every reader of it answering black, the foliage no copy that scales with the density drawn, no surface held nor read and no query at once answered, the instruments no debug view drawn over the image, held nor fetched, the glTF export no export written nor fetched, the world partition none of the page's sources, ranges nor cell listeners held and no HLOD cell held nor drawn. A change is applied at once; one that starts, updates or stops a module the frame draws —
 * the sky's lights, the stats' panel — asks the lights to be written again (`changed`), and none
 * else does: the physics' switch draws nothing, a word that changes nothing nothing. The modules
 * on by default (the terrain, the particles, the audio, the animation, the effects, the benchmark,
 * the guides, the compiler, the volumes, the decals, the subsurface scattering, the water, the
 * deformation, the ambient occlusion, the hair, the fog, the translucency volume, the reflection captures, the planar reflections, the sorted translucency, the light that bounces, the shadows, the light
 * profiles, the light functions, the automatic exposure, the rect light pictures, the displacement, the virtual
 * textures, the baked light, the foliage, the instruments, the glTF export, the world partition) start as
 * the world's modules are made, before any word: none holds anything yet, so their start builds
 * nothing and fetches nothing, and a word that switches one off later stops it.
 */
export function createWorldModules(host: ModulesHost) {
  let sky: SkyRun | undefined
  let disposed = false
  // Its stop reads the module's state, once the manager is made.
  const compiler = createCompilerLife(
    () => manager.state('compiler'),
    () => disposed,
  )
  const context = contextOf(host, compiler)
  const hearing = pictureHearing(host.pictured)
  const stats: StatsHeld = { asked: undefined, run: undefined }
  const manager = createModuleManager<ModuleName, Context, Run>(
    ENGINE_MODULES,
    moduleHooks(hearing, (run) => void (sky = run), context.lives, stats),
  )
  manager.apply(context)
  // The words written applied, and the stats panels following them.
  const settle = () => {
    context.panel = host.canvas.parentElement ?? undefined
    const drawn = manager.apply(context).some((ran) => DRAWN[ran])
    if (panels.follow() || drawn) host.changed()
  }
  const panels = statsPanels(stats, manager, context, settle)
  const write: Write = (source, name, value) => {
    manager.set(source, name, value)
    settle()
  }
  const page = pageWords(manager, write, context)
  return {
    /** The sky module's resolved parts and lights while it runs. */
    get sky(): WorldSky {
      return sky ?? NO_SKY
    },
    /** The scene's word on the sky module (`scene.sky`), which the scene checked as it took it. */
    scene: (value: ModuleOption) => write('scene', 'sky', value),
    /** The page's words (`world.modules`, `pageWords`), the editor's among them. */
    page,
    /** Whether module `name` runs now (`ModuleManager.runs`), read with no allocation: the one
     *  word a call made at every pointer move reads before the words are asked to refuse it
     *  (the foliage's queries at once, `worldSceneMethods`). */
    runs: manager.runs,
    ...worldBindings(context, page),
    /** The world's terrains, which its terrain family holds each terrain and grass in, and the
     *  terrain module builds and releases (`WorldTerrains`). */
    terrains: context.terrains,
    /** What the world's animation lets its frames do (`AnimationRuns`): its step and its frames'
     *  waits read it. None for modules made without the world's animation: all advances. */
    animation: host.animation?.runs,
    /** A session the world opened, told every life its modules switch (`ModuleLife.opened`). */
    opened: () => sessionOpened(context.lives),
    /** A stats panel the page opens, through the stats module's switch (`startStats`). */
    openStats: panels.open,
    /** The stop of the world's ragdoll fits under way (`CompilerLife`), which a fit runs under. */
    compiler,
    /** Stops every running module; the world's animation counted no more. */
    dispose() {
      disposed = true
      // A call that needs a module of a world gone is refused (`refuseModuleOff`).
      wordsGone(page)
      manager.dispose()
      // A panel open lets go of its parent: the world shows nothing from now on.
      stats.asked = undefined
      host.animation?.dispose()
    },
  }
}

/**
 * The stats panels a page opens on the world (`startStats`), each through the stats module's
 * switch: the page's word on the module becomes the panel's parts, as `world.modules.set` writes
 * it, the word before kept, and `settle` applies it — the module's run, started or running already,
 * mounted for the panel (`follow`). The panel's close gives the page's word back to the one before,
 * unless the page wrote its own meanwhile, which holds; the module stopped while the panel shows
 * closes it, so what shows is what the switch says. A panel opened over another takes its place and
 * the word before the first.
 */
function statsPanels(
  held: StatsHeld,
  manager: ModuleManager<ModuleName, Context>,
  context: Context,
  settle: () => void,
) {
  // Whether the page's word on the module is still the one `ask` wrote.
  const ours = (ask: StatsAsk) => {
    const said = manager.word('page', 'stats')
    return !!said && said.parts === ask.word
  }
  const close = (ask: StatsAsk) => {
    if (held.asked !== ask) return
    held.asked = undefined
    if (ours(ask)) manager.set('page', 'stats', ask.before && ask.before.parts)
    settle()
  }
  return {
    /** The words applied, the stats panel follows them: closed where the module runs no more,
     *  else the module's run mounted again where it was mounted for another panel than the one open
     *  now, or none; whether it was, which the frame draws. */
    follow(): boolean {
      const { asked, run } = held
      if (asked && !manager.runs('stats')) close(asked)
      else if (run && run.for !== asked) {
        run.handle.stop()
        Object.assign(run, mountedStats(context, asked, run.parts))
        return true
      }
      return false
    },
    /** Opens the panel `options` asks through the module's switch; its handle's `stop` closes it. */
    open({ parts, ...shown }: StatsOptions): StatsHandle {
      const { asked } = held
      const ask: StatsAsk = {
        shown,
        word: { ...parts },
        before: asked && ours(asked) ? asked.before : manager.word('page', 'stats'),
      }
      held.asked = ask
      manager.set('page', 'stats', ask.word)
      settle()
      // The module's run while it is mounted for this panel, none once it is not.
      const mounted = () => (held.run?.for === ask ? held.run.handle : undefined)
      return {
        stop: () => close(ask),
        ready: mounted()?.ready ?? Promise.resolve(),
        get instruments() {
          return mounted()?.instruments ?? null
        },
        show(tab) {
          ask.shown.tab = tab
          mounted()?.show(tab)
        },
      }
    },
  }
}

/** What the world binds to its modules once its parts are made (`createWorldModules`): the world
 *  the stats module watches, the physics' life and the pawn's controls, each before any word on its
 *  module. */
function worldBindings(context: Context, page: ReturnType<typeof pageWords>) {
  return {
    /** The world the stats module watches, once the world is made. */
    bind(world: StatsSource) {
      context.world = world
    },
    /** The life of the world's physics, which the physics module starts and stops, bound once the
     *  physics is made and before any word on the module; returns the physics' switch
     *  (`world.physics.enabled`): the page's word on its module, as `world.modules.set` writes
     *  it. */
    bindPhysics(life: PhysicsLife) {
      context.lives.physics = life
      return (on: boolean) => page.set('physics', on)
    },
    /** The world's controls bound to the pawn module's word on them, before any word on it. */
    bindPawn: (controls: PawnSwitch) => context.lives.pawn.bind(controls),
  }
}

/** What a world's modules are. */
export type WorldModules = ReturnType<typeof createWorldModules>
