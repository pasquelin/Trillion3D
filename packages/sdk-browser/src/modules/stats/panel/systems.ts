import type { StatsReport } from '../../../../../sdk-core/src/modules/stats/report.ts'
import type { ModuleOption, ModuleReason } from '../../../../../sdk-core/src/modules/descriptor.ts'
import type { EngineModuleName } from '../../../../../sdk-core/src/modules/table.ts'
import type { EffectKind } from '../../../../../sdk-core/src/world/effect/chain.ts'
import {
  tracedTranslucencyOn,
  type TracedTranslucencyValues,
} from '../../../../../sdk-core/src/contracts/tracedTranslucencyOptions.ts'
import { pageWordsOf } from '../../../session/world/pageWords.ts'

/** A part of the effects module the panel turns off: a kind of pass of the chain
 *  (`EFFECT_PARTS`). */
export type EffectPart = Exclude<EffectKind, 'outline'>

/** What the systems' rows need of a world: its modules' words, read and written at the page's
 *  priority (`world.modules`), its temporal antialiasing's level, its families of settings by
 *  their accessors (`world.<family>`), and a frame asked once one changed. */
export interface SystemsWorld {
  modules?: {
    set(name: EngineModuleName, value: ModuleOption): void
    clear(name: EngineModuleName): void
    state(name: EngineModuleName): {
      readonly enabled: boolean
      readonly by: ModuleReason
      readonly parts: Readonly<Record<string, unknown>>
    }
  }
  temporalAntialiasing?: unknown
  invalidate?(): void
}

/** The settings a system is switched by: read from the world as it resolves them (none where it has
 *  none), written at the page's priority (`null` giving one back), each named as the world's
 *  registry names it; its values off and on, and whether the values read are on. */
export interface SettingsSwitch {
  readonly read: (world: SystemsWorld) => Readonly<Record<string, unknown>> | undefined
  readonly write: (world: SystemsWorld, written: Record<string, unknown>) => void
  readonly off: Readonly<Record<string, unknown>>
  readonly on: Readonly<Record<string, unknown>>
  readonly isOn: (values: Readonly<Record<string, unknown>>) => boolean
}

/** How a system is switched: the module it is (`world.modules`), a part of the effects module (one
 *  word of the page for every part), or its settings (`SettingsSwitch`). */
type SystemSwitch =
  | { readonly module: EngineModuleName }
  | { readonly part: EffectPart }
  | { readonly settings: SettingsSwitch }

/** What a system's GPU time is read from: the rows of whole stages of the engine's timer by stage,
 *  and the rows of its passes, by their labels, in the stages it shares with others. */
type SystemCost = { readonly stages?: readonly string[]; readonly passes?: readonly RegExp[] }

/** A system of the engine the panel turns off: its name (`control.system.<id>`), its switch, what
 *  its GPU time is read from, and the system it is drawn by, its row greyed while that one is off. */
export interface PanelSystem {
  readonly id: string
  readonly switch: SystemSwitch
  readonly cost: SystemCost
  readonly requires?: string
}

/** The family of settings `member` of `world`, by its accessor; none where the world has none. */
const familyOf = (world: SystemsWorld, member: string) => {
  const values = (world as Record<string, unknown>)[member]
  return values && typeof values === 'object' ? (values as Record<string, unknown>) : undefined
}

/** The settings `off` of the family `member` (`world.<member>`), on at `on`, on while `isOn` says. */
const family = (
  member: string,
  off: Record<string, unknown>,
  on: Record<string, unknown>,
  isOn: SettingsSwitch['isOn'],
): SystemSwitch => ({
  settings: {
    read: (world) => familyOf(world, member),
    write: (world, written) => void ((world as Record<string, unknown>)[member] = written),
    ...{ off, on, isOn },
  },
})

/** A setting of the family `member` switched off by `false`, on by `true`. */
const flag = (member: string, field: string) =>
  family(member, { [field]: false }, { [field]: true }, (values) => values[field] === true)

/** The temporal antialiasing's level (`world.temporalAntialiasing`, the registry's
 *  `antialiasing`): off `'off'`, on the engine's own level (`true`). */
const ANTIALIASING: SystemSwitch = {
  settings: {
    read: ({ temporalAntialiasing: level }) =>
      typeof level === 'string' ? { antialiasing: level } : undefined,
    write: (world, written) => void (world.temporalAntialiasing = written.antialiasing),
    off: { antialiasing: 'off' },
    on: { antialiasing: true },
    isOn: (values) => values.antialiasing !== 'off',
  },
}

/** The passes the lights alone run, beside their lists: their shadow maps, their shafts, their
 *  patterns' and rectangles' atlases. Their light in the lit pass is drawn there with the rest. */
const LIGHT_PASSES = [
  /^pagedShadow\./,
  /^Trillion3D light shafts/,
  /^Trillion3D light pattern atlas/,
  /^Trillion3D rect light atlas/,
]

/**
 * THE SYSTEMS THE PANEL TURNS OFF, in the frame's order: each a module of the engine where it is
 * one, else its settings, and the GPU time of its passes beside it. The lamps, the surface atlas and
 * the local exposure are settings of their own (`directLights`, `surfaceAtlasOn`, `localExposure`);
 * the air and the clouds, the light shafts and the traced translucency are the quality's settings
 * (the sky module's parts are the scene's own sky, whose word would switch the module on). The
 * suns' shadows the surface atlas traces through the meshes' fields are its own, not the shadows'.
 */
export const PANEL_SYSTEMS: readonly PanelSystem[] = [
  {
    id: 'lights',
    switch: flag('simpleLight', 'directLights'),
    cost: { stages: ['lightLists'], passes: LIGHT_PASSES },
  },
  { id: 'shadows', switch: { module: 'shadows' }, cost: { passes: [/^pagedShadow\./] } },
  { id: 'bounce', switch: { module: 'bounce' }, cost: { stages: ['bounce'] } },
  {
    id: 'surfaceAtlas',
    switch: flag('surfaceAtlas', 'surfaceAtlasOn'),
    cost: { stages: ['surfaceAtlas'], passes: [/^Trillion3D sun field shadow/] },
  },
  {
    id: 'reflections',
    switch: { module: 'reflections' },
    cost: { passes: [/^Trillion3D reflection /] },
  },
  {
    id: 'cubeCaptures',
    switch: { module: 'cubeCaptures' },
    cost: { passes: [/^Trillion3D cube capture/] },
  },
  { id: 'antialiasing', switch: ANTIALIASING, cost: { passes: [/^Trillion3D temporal /] } },
  {
    id: 'ambientOcclusion',
    switch: { module: 'ambientOcclusion' },
    cost: { passes: [/^Trillion3D ambient occlusion/] },
  },
  {
    id: 'fog',
    switch: { module: 'fog' },
    cost: { passes: [/^Trillion3D fog (volume|local volumes|sun light pattern)/] },
  },
  {
    id: 'atmosphere',
    switch: family(
      'skyQuality',
      { atmosphereOn: false, cloudsOn: false },
      { atmosphereOn: true, cloudsOn: true },
      (values) => values.atmosphereOn === true || values.cloudsOn === true,
    ),
    cost: {
      passes: [
        /^Trillion3D (air|cloud|opaque haze|height fog)/,
        /^Trillion3D sky( light (sky table|clouds))?$/,
      ],
    },
  },
  {
    id: 'lightShafts',
    switch: flag('skyQuality', 'lightShafts'),
    cost: { passes: [/^Trillion3D light shafts/] },
    requires: 'lights',
  },
  { id: 'bloom', switch: { part: 'bloom' }, cost: { passes: [/^Trillion3D bloom/] } },
  {
    id: 'motionBlur',
    switch: { part: 'motionBlur' },
    cost: { passes: [/^Trillion3D motion blur/] },
  },
  {
    id: 'depthOfField',
    switch: { part: 'depthOfField' },
    cost: { passes: [/^Trillion3D depth of field/] },
  },
  {
    id: 'localExposure',
    switch: flag('exposureSettings', 'localExposure'),
    cost: { passes: [/^Trillion3D local exposure/] },
  },
  {
    id: 'tracedTranslucency',
    switch: family(
      'reflections',
      { rayTracedTranslucency: 'off' },
      { rayTracedTranslucency: 'on' },
      (values) => tracedTranslucencyOn(values as unknown as TracedTranslucencyValues),
    ),
    cost: { passes: [/^Trillion3D traced translucency/] },
  },
  {
    id: 'subsurface',
    switch: { module: 'subsurface' },
    cost: { passes: [/^Trillion3D subsurface scattering/] },
  },
]

/** The system `id` of the table. */
export const systemOf = (id: string) => PANEL_SYSTEMS.find((system) => system.id === id)!

/** Whether a source stronger than the page decides `system` in `world`, whatever the page writes:
 *  its module the editor's word or another module's need, its part the editor's word on the effects
 *  (off whole, or that part), one of its settings the editor's value. */
function decidedAbove({ switch: on }: PanelSystem, world: SystemsWorld) {
  const words = pageWordsOf(world)
  if ('module' in on) {
    const { by } = world.modules!.state(on.module)
    return by === 'editor' || typeof by === 'object'
  }
  if ('part' in on) {
    const word = words?.module('effects', 'editor')
    return word === false || (!!word && typeof word === 'object' && on.part in word)
  }
  return Object.keys(on.settings.off).some((name) => words?.setting(name, 'editor') !== undefined)
}

/** Whether `world` has what switches `system`, the system it is drawn by runs, and the page's word
 *  decides it (`decidedAbove`): its modules, its level, its family and its fields. */
export function systemApplies(system: PanelSystem, world: SystemsWorld): boolean {
  const required = system.requires && systemOf(system.requires)
  if (required && systemApplies(required, world) && !systemOn(required, world)) return false
  return switchable(system, world) && !decidedAbove(system, world)
}

/** Whether `world` has what switches `system`: its modules, its level, its family and its fields. */
function switchable({ switch: on }: PanelSystem, world: SystemsWorld) {
  if ('module' in on || 'part' in on) return !!world.modules
  const values = on.settings.read(world)
  return !!values && Object.keys(on.settings.off).every((field) => field in values)
}

/** Whether `system` runs in `world` as its words and settings resolve now. */
export function systemOn({ switch: on }: PanelSystem, world: SystemsWorld) {
  if ('module' in on) return !!world.modules?.state(on.module).enabled
  if ('part' in on) {
    const state = world.modules?.state('effects')
    return !!state?.enabled && state.parts[on.part] !== false
  }
  const values = on.settings.read(world)
  return !!values && on.settings.isOn(values)
}

/**
 * The GPU time `system` took, in milliseconds, as the engine's timer by stage gives it in `report`
 * (its GPU section, `gpu.<stage>`): the rows of its whole stages, and those of its passes in the
 * other stages; `null` while the timer measures nothing — none read, or its passes drew none.
 */
export function systemCost({ cost }: PanelSystem, report: StatsReport | null) {
  const gpu = report?.sections.find((section) => section.id === 'gpu')
  if (!gpu) return null
  const { stages = [], passes = [] } = cost
  const whole = new Set(stages.map((stage) => `gpu.${stage}`))
  let sum = 0
  for (const stage of gpu.rows) {
    if (whole.has(stage.key)) sum += stage.value ?? 0
    else
      for (const pass of stage.children ?? [])
        if (pass.value !== null && passes.some((pattern) => pattern.test(pass.key)))
          sum += pass.value
  }
  return sum > 0 ? sum : null
}
