import type { StatsReport, StatsRow } from '../../../../../sdk-core/src/modules/stats/report.ts'
import type { ModuleOption } from '../../../../../sdk-core/src/modules/descriptor.ts'
import type { EngineModuleName } from '../../../../../sdk-core/src/modules/table.ts'
import { EFFECT_PARTS } from '../../../../../sdk-core/src/modules/effects/descriptor.ts'
import {
  tracedTranslucencyOn,
  type TracedTranslucencyValues,
} from '../../../../../sdk-core/src/contracts/tracedTranslucencyOptions.ts'

/** A part of the effects module: a kind of pass of the chain. */
type EffectPart = (typeof EFFECT_PARTS)[number]

/** What the systems' rows need of a world: its modules' words, read and written at the page's
 *  priority (`world.modules`), its temporal antialiasing's level, its families of settings by
 *  their accessors (`world.<family>`), and a frame asked once one changed. */
export interface SystemsWorld {
  modules?: {
    set(name: EngineModuleName, value: ModuleOption): void
    clear(name: EngineModuleName): void
    state(name: EngineModuleName): {
      readonly enabled: boolean
      readonly parts: Readonly<Record<string, unknown>>
    }
  }
  temporalAntialiasing?: unknown
  invalidate?(): void
}

/**
 * How a system is switched: the module it is (`world.modules`), off its page's word `false` and on
 * that word cleared; a part of the effects module, off the page's word naming each part switched off
 * and on that part left out of it, the word cleared once none is; the temporal antialiasing's level
 * (`world.temporalAntialiasing`), off `'off'` and on cleared; or settings of a family (`world.<member>`),
 * off the values `off` and on each cleared, on as the world resolves them while `on` says so.
 */
type SystemSwitch =
  | { readonly module: EngineModuleName }
  | { readonly part: EffectPart }
  | { readonly antialiasing: true }
  | {
      readonly member: string
      readonly off: Readonly<Record<string, unknown>>
      readonly on: (values: Readonly<Record<string, unknown>>) => boolean
    }

/** What a system's GPU time is read from: its stage's row of the engine's timer by stage, or the
 *  rows of its passes (`passes`, by their labels) where it shares its stage with others. */
type SystemCost = { readonly stage: string } | { readonly passes: readonly RegExp[] }

/** A system of the engine the panel turns off: its name (`control.system.<id>`), its switch and
 *  what its GPU time is read from. */
export interface PanelSystem {
  readonly id: string
  readonly switch: SystemSwitch
  readonly cost: SystemCost
}

/** A setting switched off by `false`, on while it is true. */
const flag = (member: string, field: string): SystemSwitch => ({
  member,
  off: { [field]: false },
  on: (values) => values[field] === true,
})

/**
 * THE SYSTEMS THE PANEL TURNS OFF, in the frame's order: each a module of the engine where it is
 * one, else its setting, and the GPU time of its passes beside it. The lamps, the surface atlas and
 * the local exposure are settings of their own (`directLights`, `surfaceAtlasOn`, `localExposure`);
 * the air and the clouds, the light shafts and the traced translucency are the quality's settings
 * (the sky module's parts are the scene's own sky, whose word would switch the module on).
 */
export const PANEL_SYSTEMS: readonly PanelSystem[] = [
  { id: 'lights', switch: flag('simpleLight', 'directLights'), cost: { stage: 'lightLists' } },
  { id: 'shadows', switch: { module: 'shadows' }, cost: { stage: 'shadows' } },
  { id: 'bounce', switch: { module: 'bounce' }, cost: { stage: 'bounce' } },
  {
    id: 'surfaceAtlas',
    switch: flag('surfaceAtlas', 'surfaceAtlasOn'),
    cost: { stage: 'surfaceAtlas' },
  },
  { id: 'reflections', switch: { module: 'reflections' }, cost: { stage: 'reflections' } },
  {
    id: 'cubeCaptures',
    switch: { module: 'cubeCaptures' },
    cost: { passes: [/^Trillion3D cube capture/] },
  },
  {
    id: 'antialiasing',
    switch: { antialiasing: true },
    cost: { passes: [/^Trillion3D temporal /] },
  },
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
    switch: {
      member: 'skyQuality',
      off: { atmosphereOn: false, cloudsOn: false },
      on: (values) => values.atmosphereOn === true || values.cloudsOn === true,
    },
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
    switch: {
      member: 'reflections',
      off: { rayTracedTranslucency: 'off' },
      on: (values) => tracedTranslucencyOn(values as unknown as TracedTranslucencyValues),
    },
    cost: { passes: [/^Trillion3D traced translucency/] },
  },
  {
    id: 'subsurface',
    switch: { module: 'subsurface' },
    cost: { passes: [/^Trillion3D subsurface scattering/] },
  },
]

/** The family of settings `member` of `world`, by its accessor; none where the world has none. */
const familyOf = (world: SystemsWorld, member: string) => {
  const values = (world as Record<string, unknown>)[member]
  return values && typeof values === 'object' ? (values as Record<string, unknown>) : undefined
}

/** Whether `world` has what switches `system`: its modules, its level, its family and its fields. */
export function systemApplies({ switch: on }: PanelSystem, world: SystemsWorld) {
  if ('module' in on || 'part' in on) return !!world.modules
  if ('antialiasing' in on) return typeof world.temporalAntialiasing === 'string'
  const values = familyOf(world, on.member)
  return !!values && Object.keys(on.off).every((field) => field in values)
}

/** Whether `system` runs in `world` as its words and settings resolve now. */
export function systemOn({ switch: on }: PanelSystem, world: SystemsWorld) {
  if ('module' in on) return !!world.modules?.state(on.module).enabled
  if ('part' in on) {
    const state = world.modules?.state('effects')
    return !!state?.enabled && state.parts[on.part] !== false
  }
  if ('antialiasing' in on) return world.temporalAntialiasing !== 'off'
  const values = familyOf(world, on.member)
  return !!values && on.on(values)
}

/** The page's word on the effects module with `part` off (`off`) or left out: each part the world
 *  holds off, but `part` as asked; the word cleared once no part is off. */
function writeEffectPart(world: SystemsWorld, part: EffectPart, off: boolean) {
  const modules = world.modules!
  const { parts } = modules.state('effects')
  const word: Record<string, boolean> = {}
  for (const one of EFFECT_PARTS) if (one === part ? off : parts[one] === false) word[one] = false
  if (Object.keys(word).length) modules.set('effects', word)
  else modules.clear('effects')
}

/** Turns `system` off in `world` at the page's priority, or gives it back to the other sources'
 *  words and the preset (`on`): a module's word cleared, a setting's value cleared. */
export function switchSystem({ switch: on }: PanelSystem, world: SystemsWorld, turnOn: boolean) {
  if ('module' in on) {
    if (turnOn) world.modules!.clear(on.module)
    else world.modules!.set(on.module, false)
  } else if ('part' in on) writeEffectPart(world, on.part, !turnOn)
  else if ('antialiasing' in on) world.temporalAntialiasing = turnOn ? null : 'off'
  else {
    const written = Object.fromEntries(
      Object.entries(on.off).map(([field, value]) => [field, turnOn ? null : value]),
    )
    ;(world as Record<string, unknown>)[on.member] = written
  }
}

/** Whether a pass row of the timer is one of `passes`. */
const ofPasses = (row: StatsRow, passes: readonly RegExp[]) =>
  passes.some((pattern) => pattern.test(row.key))

/**
 * The GPU time `system` took, in milliseconds, as the engine's timer by stage gives it in `report`
 * (its GPU section, `gpu.<stage>`): its stage's own row, or the sum of its passes' rows across the
 * stages; `null` while the timer measures nothing — none read, or its passes drew none.
 */
export function systemCost({ cost }: PanelSystem, report: StatsReport | null) {
  const gpu = report?.sections.find((section) => section.id === 'gpu')
  if (!gpu) return null
  if ('stage' in cost) {
    const value = gpu.rows.find((row) => row.key === `gpu.${cost.stage}`)?.value ?? null
    return value || null
  }
  let sum = 0,
    seen = false
  for (const stage of gpu.rows)
    for (const pass of stage.children ?? [])
      if (pass.value !== null && ofPasses(pass, cost.passes)) {
        sum += pass.value
        seen = true
      }
  return seen && sum > 0 ? sum : null
}
