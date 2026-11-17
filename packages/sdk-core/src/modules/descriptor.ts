import { EngineError } from '../contracts/cache.ts'
import { isRecord } from '../contracts/nameMatch.ts'
import { currentKeys } from '../contracts/renamedNames.ts'
import type { DiagnosticMode } from '../diagnostic/views.ts'
import { type RenderSettingSource } from '../runtime/renderSettings.ts'
import type { AllFamilyValues, WORLD_SETTING_PLACES } from '../runtime/settingFamilies.ts'

/**
 * The engine's modules: whole features a scene, a quality preset, the page or the editor switch on
 * or off. A module is declared once by a descriptor; a disabled module costs nothing.
 */

/** The fields of one part, as a source sets them; the module's own part resolvers read them. */
export type ModulePartFields = Readonly<Record<string, unknown>>
/** A module's parts as a source names them: each switched (`true`, `false`) or set (its fields). */
export type ModuleParts = Readonly<Record<string, boolean | ModulePartFields>>
/** What a source says of one module: `true` on with every part at its default, `false` off, an
 *  object on with those parts switched or set, `undefined` or `null` no word. */
export type ModuleOption = boolean | null | undefined | ModuleParts

/** The bounce (`world.bounce`): the switch of the world's registry declared outside the families
 *  (`WORLD_SETTING_PLACES`). */
type BounceSetting = { readonly [K in keyof typeof WORLD_SETTING_PLACES & 'bounce']: boolean }

// An interface over the families' values, not a mapped copy of their fields: the API reference
// shows it by what it extends, each setting documented once, by its family on the world.
/** Settings of the world's registry a module is a switch over, each with the value at which it
 *  turns off what the module draws (`ModuleDescriptor.switches`): a renamed setting, or a value it
 *  cannot take, fails the type check where the module is declared. */
export interface ModuleSwitches
  extends Readonly<Partial<AllFamilyValues>>,
    Readonly<Partial<BounceSetting>> {}

/** A module, declared once. */
export interface ModuleDescriptor<Name extends string = string> {
  /** Its unique name, in lower camel case. */
  readonly name: Name
  /** What it is, in one English sentence: the line an editor's list of modules and the API
   *  reference show beside its name. */
  readonly summary: string
  /** Whether it runs when no source holds a value for it. */
  readonly enabledByDefault: boolean
  /** The modules it needs: each one runs whenever this one does. */
  readonly requires: readonly string[]
  /** Its sub-features, each switched alone. */
  readonly parts: readonly string[]
  /** The fields of its parts that hold data the module reads by identity, never by value — a cube
   *  given as numbers —, by their paths from the part (`skyLight.cubemap.texels`): whatever holds
   *  them, a typed array or a plain one, a write that holds the same one again is no change and
   *  another one a change, its elements never read to tell (`./manager.ts`). None by default. */
  readonly data?: readonly string[]
  /** The settings it is a switch over, each with its value that draws what the module off draws:
   *  all of them at those values, the module running draws nothing of its own, as it draws none
   *  while off — `shadowQuality: 0` for the shadows. Where what it draws is one part's, the
   *  setting is that part's (`hlodEnabled`, the world grid's `hlod`); a setting that is the
   *  page's word on the module (`pathTracing`, `sampledLights`) is named all the same. What an
   *  editor reads to show the module beside its settings, naming none of them itself; the
   *  module's word stays its one switch. None by default: a module no setting turns off. */
  readonly switches?: ModuleSwitches
  /** The diagnostic modes (`world.diagnostic.mode`) whose views its own code draws, none of them
   *  while it is off: what an editor's list of views follows the module by. Declared by the
   *  instruments, their debug views drawn over the image, each by its mode in `DIAGNOSTICS`; a
   *  view of another module's is told by its mode's group (`DiagnosticCapability.group`: `hair`,
   *  `sampledLights`, `volumes`…). None by default. */
  readonly views?: readonly DiagnosticMode[]
}

/** What a source decided for a module: off, or on with the parts it switched or set. */
export type ModuleDecision = false | { readonly parts: ModuleParts }

/** Who made a module run: its default, a source, or the module that needs it. */
export type ModuleReason = 'default' | RenderSettingSource | { readonly requiredBy: string }

/** A module as it runs: whether it does, why, and each part off (`false`) or its merged fields. */
export interface ModuleState {
  /** Whether the module runs. */
  readonly enabled: boolean
  /** Why the module runs, or why it is off. */
  readonly by: ModuleReason
  /** Each part by its name: `false` when it is off, else its merged fields. */
  readonly parts: Readonly<Record<string, false | ModulePartFields>>
}

/** Freezes `descriptor` after checking that it says what it is (`summary`, not blank), that its
 *  part names are unique, that it does not require itself and that each data field it declares is
 *  in one of its parts; its switches and views frozen with it, none where it declares none. Marked
 *  free of side effects for a bundler that follows the mark into the files that call it; the one
 *  the bundle test measures (`sdk-bundle.test.ts`) does not, so a descriptor a bundle reaches
 *  without reading it is made in a call marked pure (`SKY_MODULE`). */
/* @__NO_SIDE_EFFECTS__ */
export function defineModule<const D extends ModuleDescriptor>(descriptor: D): Readonly<D> {
  const { name, summary, parts, requires, data = [], switches = {}, views = [] } = descriptor
  if (typeof summary !== 'string' || !summary.trim())
    throw new TypeError(`Module ${name} has no summary: one sentence saying what it is`)
  if (new Set(parts).size !== parts.length)
    throw new TypeError(`Module ${name} declares a part name twice: ${parts.join(', ')}`)
  if (requires.includes(name)) throw new TypeError(`Module ${name} requires itself`)
  for (const path of data)
    if (!parts.includes(path.split('.')[0]!) || !path.includes('.'))
      throw new TypeError(`Module ${name} declares data in no field of its parts: ${path}`)
  return Object.freeze({
    ...descriptor,
    requires: Object.freeze([...requires]),
    parts: Object.freeze([...parts]),
    data: Object.freeze([...data]),
    switches: Object.freeze({ ...switches }),
    views: Object.freeze([...views]),
  })
}

/** The refusal of a module option, naming the module, what was wrong and the forms allowed. */
function refuse(module: string, what: string, value: unknown) {
  return new EngineError(
    'INVALID_MODULE_OPTION',
    `Module ${module}: ${what} ${JSON.stringify(value) ?? String(value)}; a module takes true, false, ` +
      `or an object of its parts, each true, false or an object of that part's fields`,
    { module, value },
  )
}

/**
 * The one reading of a module's option: `true` is on with every part at its default, `false` off,
 * `undefined` or `null` no word (`undefined` is returned), an object on with its parts switched or
 * set. Anything else is refused: an unknown part name, a non-object, a part value that is not
 * `true`, `false` or an object.
 */
export function resolveModuleOption(
  descriptor: ModuleDescriptor,
  value: ModuleOption,
): ModuleDecision | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value === 'boolean') return value ? { parts: {} } : false
  if (!isRecord(value)) throw refuse(descriptor.name, 'unexpected option', value)
  for (const [part, setting] of Object.entries(value)) {
    if (!descriptor.parts.includes(part))
      throw refuse(descriptor.name, `unknown part "${part}" in`, value)
    if (typeof setting !== 'boolean' && !isRecord(setting))
      throw refuse(
        descriptor.name,
        `part "${part}" takes neither a boolean nor an object, got`,
        setting,
      )
  }
  return { parts: currentModuleOption(value) }
}

/**
 * `option`, a module's word, with each part's field written under the name it had before it was
 * renamed (a saved scene's sky, a page's word) under its new one (`currentKeys`: said once, the new
 * name holding where both are given): the word a source holds and a saved scene writes back.
 * `option` itself where none was, its identity kept. Nothing is checked here: `resolveModuleOption`
 * refuses.
 */
export function currentModuleOption<T extends ModuleOption>(option: T): T {
  if (!isRecord(option)) return option
  let parts = option as ModuleParts
  for (const [part, setting] of Object.entries(parts)) {
    if (!isRecord(setting)) continue
    const current = currentKeys(setting)
    if (current !== setting) parts = { ...parts, [part]: current }
  }
  return parts as T
}

/**
 * The parts of `descriptor` across the decisions of the sources that left it on, strongest first.
 * Per part and per field the strongest source that sets it wins; a part the strongest source to name
 * it switched off stays off, whatever a weaker one sets. The fields are not checked here: the
 * module's own part resolvers do.
 */
export function mergeModuleParts(
  descriptor: ModuleDescriptor,
  decisions: readonly { readonly parts: ModuleParts }[],
): Record<string, false | ModulePartFields> {
  const merged: Record<string, false | ModulePartFields> = {}
  for (const part of descriptor.parts) {
    let fields: Record<string, unknown> = {},
      named = false,
      off = false
    for (const { parts } of decisions) {
      if (!Object.hasOwn(parts, part)) continue
      const setting = parts[part]
      if (setting === false) off ||= !named
      else {
        named = true
        if (setting !== true) fields = { ...setting, ...fields }
      }
      if (off) break
    }
    merged[part] = off ? false : fields
  }
  return merged
}

/** `holder` with the field at `keys` passed through `read`, the objects on its way copied; as it
 *  is where the way stops short. */
function withField(
  holder: unknown,
  keys: readonly string[],
  read: (value: unknown) => unknown,
): unknown {
  const [key, ...rest] = keys
  if (!isRecord(holder) || !Object.hasOwn(holder, key!)) return holder
  const value: unknown = holder[key!]
  return { ...holder, [key!]: rest.length ? withField(value, rest, read) : read(value) }
}

/** `option` with each field `descriptor` declares as data (`ModuleDescriptor.data`) passed through
 *  `read`, the objects on its way copied, the others kept: a saved world's word, its data saved as
 *  arrays of numbers, hands them back as the arrays the module reads (`Float32Array`). */
export function withModuleData(
  descriptor: ModuleDescriptor,
  option: ModuleOption,
  read: (value: unknown) => unknown,
): ModuleOption {
  let held: unknown = option
  for (const path of descriptor.data ?? []) held = withField(held, path.split('.'), read)
  return held as ModuleOption
}
