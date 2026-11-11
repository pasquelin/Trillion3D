// The fields a form draws of the engine's objects — a material, a light, a camera, a mesh, a spline
// mesh, a physics body, the physics world, a page's streaming source, a sound and its settings, an
// audio volume, the listener, a sound class's mix, the world's clock, a character's body, head and
// spring arm, each effect pass —, read from their declarations as Unreal's header tool reads a
// class's properties: a colour (`Color`, or `ColorInput` a parameter takes), or a writable switch,
// number, word, fixed list of numbers or set of switches (`lightingChannels`), each as `DrawnField`
// holds it. The objects' defaults (`../build/shared-rules/objectDefaults.ts`) publish a default and
// a schema for each, held by `object-defaults.test.ts`; the fields a material, a light, a mesh and
// an effect pass take by name (`../build/shared-rules/fieldTables.ts`) are the same, a material's
// its own and its parameters' (`MATERIAL_PARAMETERS`).
import { join } from 'node:path'
import ts from 'typescript'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { namesOf } from './declared-names.ts'
import {
  SETTING_UNITS,
  type SettingUnit,
} from '../../packages/sdk-core/src/contracts/settingRules.ts'

/** The declarations a form is drawn from, by the type it reads. */
export const OBJECT_DECLARATIONS = {
  Material: 'packages/sdk-core/src/world/material/material.ts',
  Light: 'packages/sdk-core/src/world/light/light.ts',
  Camera: 'packages/sdk-core/src/world/camera/camera.ts',
  Mesh: 'packages/sdk-core/src/world/object/mesh.ts',
  SplineMesh: 'packages/sdk-core/src/world/spline/splineMesh.ts',
  PhysicsBodyOptions: 'packages/sdk-core/src/physics/options.ts',
  WorldPhysicsOptions: 'packages/sdk-browser/src/physics/worldPhysicsOptions.ts',
  PhysicsFields: 'packages/sdk-browser/src/physics/physicsByName.ts',
  PartitionSourceFields: 'packages/sdk-browser/src/api/sourceByName.ts',
  Sound: 'packages/sdk-core/src/world/object/sound.ts',
  SoundAttenuation: 'packages/sdk-core/src/world/object/soundSettings.ts',
  SoundConcurrency: 'packages/sdk-core/src/world/object/soundSettings.ts',
  SoundReverb: 'packages/sdk-core/src/world/object/soundSettings.ts',
  SoundAmbientZone: 'packages/sdk-core/src/world/object/soundSettings.ts',
  AudioVolume: 'packages/sdk-core/src/world/object/audioVolume.ts',
  WorldListener: 'packages/sdk-browser/src/audio/listener.ts',
  WorldClock: 'packages/sdk-browser/src/session/world/frames/worldClock.ts',
  SoundClassMix: 'packages/sdk-browser/src/audio/mix.ts',
  CharacterSettings: 'packages/sdk-core/src/collision/characterSettings.ts',
  HeadSettings: 'packages/sdk-browser/src/camera/controls/look.ts',
  CharacterArmSettings: 'packages/sdk-browser/src/camera/controls/characterArm.ts',
  Bloom: 'packages/sdk-core/src/world/effect/bloom.ts',
  DepthOfField: 'packages/sdk-core/src/world/effect/depthOfField.ts',
  MotionBlur: 'packages/sdk-core/src/world/effect/motionBlur.ts',
  Outline: 'packages/sdk-core/src/world/effect/outline.ts',
} as const
/** A type whose drawn fields the table holds. */
export type ObjectType = keyof typeof OBJECT_DECLARATIONS
/** What a page passes to a material member: its kinds' own parameters (a physical one's `ior`)
 *  beside the material's fields. */
export const MATERIAL_PARAMETERS = {
  file: 'packages/sdk-core/src/world/material/materialParameters.ts',
  name: 'MaterialParameters',
} as const

/** What a drawn field holds: a colour, a switch, a number, a word, a fixed list of numbers (a
 *  camera arm's offset, `[right, up, back]`) or a set of switches (`lightingChannels`). */
type FieldKind = 'color' | 'boolean' | 'number' | 'string' | 'numbers' | 'switches'

/** A field a form draws: its name, kind, the names a word takes where its type lists them, a list's
 *  length, a set's switches, whether it may be unset, whether it is only read, its documentation on
 *  one line, its `@defaultValue` text ('' where it has none), and the unit its `@unit` tag names
 *  (`SettingUnit`), where it has one. */
export interface DrawnField {
  readonly name: string
  readonly kind: FieldKind
  readonly choices?: readonly string[]
  readonly length?: number
  readonly switches?: readonly { readonly name: string; readonly description: string }[]
  readonly optional: boolean
  readonly readOnly: boolean
  readonly description: string
  readonly defaultText: string
  readonly unit?: SettingUnit
}

/** `field`'s kind as the table of the fields by name holds it (`fieldTables.ts`): the names a word
 *  takes, so many numbers, a set's switches, or its kind. */
export const tableKind = ({ kind, choices, length, switches }: DrawnField) =>
  choices ??
  (switches ? { switches: switches.map((one) => one.name) } : length ? { numbers: length } : kind)

/** The type `node` declares its field of, where it writes one. */
const typeNodeOf = (node: ts.Declaration): ts.TypeNode | undefined =>
  ts.isPropertySignature(node) || ts.isPropertyDeclaration(node) || ts.isGetAccessor(node)
    ? node.type
    : undefined

/** The documentation of `symbol`, on one line. */
const meaningOf = (checker: ts.TypeChecker, symbol: ts.Symbol) =>
  ts.displayPartsToString(symbol.getDocumentationComment(checker)).replace(/\s+/g, ' ').trim()

/** `type`'s switches, each its name and meaning, by name — a mapped type's keys come in the order
 *  the checker met them —, where it is an object of required switches and nothing else. */
function switchesOf(checker: ts.TypeChecker, type: ts.Type) {
  const object = type.flags & ts.TypeFlags.Object && !checker.isArrayLikeType(type)
  const members = object && !type.getCallSignatures().length ? type.getProperties() : []
  const isSwitch = (member: ts.Symbol) =>
    !(member.flags & ts.SymbolFlags.Optional) &&
    checker.isTypeAssignableTo(checker.getTypeOfSymbol(member), checker.getBooleanType())
  if (!members.length || !members.every(isSwitch)) return undefined
  const switches = members.map((one) => ({ name: one.name, description: meaningOf(checker, one) }))
  return switches.sort((a, b) => a.name.localeCompare(b.name))
}

/** The kind a form draws a field of `type`, declared by `node`, as: a colour, or a writable switch,
 *  number, word, tuple of numbers or set of switches; `null` for any other. */
function drawn(
  checker: ts.TypeChecker,
  type: ts.Type,
  node: ts.Declaration,
  writable: boolean,
): Pick<DrawnField, 'kind' | 'choices' | 'length' | 'switches'> | null {
  const declared = typeNodeOf(node)
  if (checker.typeToString(type) === 'Color' || declared?.getText() === 'ColorInput')
    return { kind: 'color' }
  if (!writable) return null
  const parts = type.isUnion()
    ? type.types.filter((t) => !(t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)))
    : [type]
  const all = (flag: ts.TypeFlags) => parts.every((t) => t.flags & flag)
  if (parts.length === 1 && checker.isTupleType(parts[0]!)) {
    const items = checker.getTypeArguments(parts[0] as ts.TypeReference)
    const numbers = items.every((t) => t.flags & ts.TypeFlags.NumberLike)
    return numbers ? { kind: 'numbers', length: items.length } : null
  }
  const switches = parts.length === 1 ? switchesOf(checker, parts[0]!) : undefined
  if (switches) return { kind: 'switches', switches }
  if (all(ts.TypeFlags.BooleanLike)) return { kind: 'boolean' }
  if (all(ts.TypeFlags.NumberLike)) return { kind: 'number' }
  if (!all(ts.TypeFlags.StringLike)) return null
  if (!parts.every((t) => t.isStringLiteral())) return { kind: 'string' }
  const names = declared && namesOf(checker, declared)
  if (names?.length !== parts.length)
    throw new Error(`${node.getText()}: its names are not read in the order it writes them`)
  return { kind: 'string', choices: names }
}

/** The `Object3D` fields that are the scene graph's bookkeeping, never a parameter of an object. */
const OBJECT3D_BOOKKEEPING: ReadonlySet<string> = new Set([
  'matrixWorldNeedsUpdate',
  'matrixAutoUpdate',
])

/** Whether `symbol` is a trigger with nothing behind it: an accessor whose getter only returns a
 *  literal (`set needsUpdate`, of which only a write of `true` is heard), no state a form could show. */
function holdsNothing(symbol: ts.Symbol) {
  return (symbol.declarations ?? []).some((declaration) => {
    if (!ts.isGetAccessor(declaration) || declaration.body?.statements.length !== 1) return false
    const [only] = declaration.body.statements
    const value = ts.isReturnStatement(only!) ? only.expression : undefined
    return (
      value !== undefined &&
      (ts.isLiteralExpression(value) ||
        value.kind === ts.SyntaxKind.FalseKeyword ||
        value.kind === ts.SyntaxKind.TrueKeyword)
    )
  })
}

/** The class, interface or type alias `name` declared in `source`. */
function declared(source: ts.SourceFile, name: string) {
  let found: ts.ClassDeclaration | ts.InterfaceDeclaration | ts.TypeAliasDeclaration | undefined
  const visit = (node: ts.Node) => {
    if (
      (ts.isClassDeclaration(node) ||
        ts.isInterfaceDeclaration(node) ||
        ts.isTypeAliasDeclaration(node)) &&
      node.name?.text === name
    )
      found = node
    else ts.forEachChild(node, visit)
  }
  visit(source)
  if (!found?.name) throw new Error(`No ${name} declared in ${source.fileName}`)
  return found.name
}

/** Modifiers that close a field to a page's writes. */
const CLOSED = [
  ts.SyntaxKind.ReadonlyKeyword,
  ts.SyntaxKind.PrivateKeyword,
  ts.SyntaxKind.ProtectedKeyword,
]

/** The unit `symbol`'s `@unit` tag names, as Unreal's `meta=(Units=…)`; none without one; one
 *  that is no `SettingUnit` refused by name. */
function unitOf(checker: ts.TypeChecker, symbol: ts.Symbol): SettingUnit | undefined {
  const tag = symbol.getJsDocTags(checker).find((t) => t.name === 'unit')
  if (!tag) return undefined
  const unit = ts.displayPartsToString(tag.text).trim()
  if (!(SETTING_UNITS as readonly string[]).includes(unit))
    throw new Error(`${symbol.name}: @unit ${unit} is none of ${SETTING_UNITS.join(', ')}`)
  return unit as SettingUnit
}

/** The field `symbol` declares, where a form draws it. */
function drawnField(checker: ts.TypeChecker, symbol: ts.Symbol): DrawnField | null {
  const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0]
  if (!declaration || /^[_#]/.test(symbol.name)) return null
  if (OBJECT3D_BOOKKEEPING.has(symbol.name) || holdsNothing(symbol)) return null
  const type = checker.getTypeOfSymbolAtLocation(symbol, declaration)
  // A type's mark (`isMaterial`, always `true`) tells it apart; a switch named so is a field.
  if (/^is[A-Z]/.test(symbol.name) && checker.typeToString(type) === 'true') return null
  const modifiers = ts.canHaveModifiers(declaration) ? (ts.getModifiers(declaration) ?? []) : []
  const kind = drawn(checker, type, declaration, !modifiers.some((m) => CLOSED.includes(m.kind)))
  if (!kind) return null
  const tag = symbol.getJsDocTags(checker).find((t) => t.name === 'defaultValue')
  const unit = unitOf(checker, symbol)
  // A field its declaration lets hold nothing — `| null` or `| undefined` — may be unset.
  const unset = ts.TypeFlags.Null | ts.TypeFlags.Undefined
  const nullable = type.isUnion() && type.types.some((t) => t.flags & unset)
  // A getter alone gives a value only read, but a colour it holds, set in place (`color.set`), is
  // written as a readonly colour field is (`light.sunDiskTint`, `light.color`).
  const getter = symbol.flags & ts.SymbolFlags.GetAccessor && kind.kind !== 'color'
  return {
    name: symbol.name,
    ...kind,
    optional: !!(symbol.flags & ts.SymbolFlags.Optional) || nullable,
    readOnly: !!getter && !(symbol.flags & ts.SymbolFlags.SetAccessor),
    description: meaningOf(checker, symbol),
    defaultText: ts.displayPartsToString(tag?.text).trim(),
    ...(unit && { unit }),
  }
}

/** The fields of `name` a form draws, in the order its type lists them. */
function drawnFields(program: ts.Program, file: string, name: string): DrawnField[] {
  const checker = program.getTypeChecker()
  const type = checker.getTypeAtLocation(declared(program.getSourceFile(file)!, name))
  return type.getProperties().flatMap((symbol) => drawnField(checker, symbol) ?? [])
}

/** The program of the declarations, made once: some seconds of the type checker. */
let program: ts.Program | undefined
const programOf = () =>
  (program ??= ts.createProgram(
    Object.values(OBJECT_DECLARATIONS).map((file) => join(REPOSITORY_ROOT, file)),
    {
      allowImportingTsExtensions: true,
      // A field's `null` is read as its declaration writes it: a `number | null` may be unset.
      strictNullChecks: true,
      noEmit: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    },
  ))

/** The fields a form draws of each type, read from its declarations. */
export function objectFields(): Record<ObjectType, DrawnField[]> {
  return Object.fromEntries(
    Object.entries(OBJECT_DECLARATIONS).map(([name, file]) => [
      name,
      drawnFields(programOf(), join(REPOSITORY_ROOT, file), name),
    ]),
  ) as Record<ObjectType, DrawnField[]>
}

/** The fields of `name` a form draws, declared in `file` outside the objects' table (a vehicle's
 *  machine, `VehicleSpec`), read as `objectFields` reads theirs. */
export function declaredFields(file: string, name: string): DrawnField[] {
  const path = join(REPOSITORY_ROOT, file)
  return drawnFields(ts.createProgram([path], programOf().getCompilerOptions()), path, name)
}

/** The fields a page passes to a material member it draws (`MATERIAL_PARAMETERS`). */
export const materialParameterFields = () =>
  drawnFields(
    programOf(),
    join(REPOSITORY_ROOT, MATERIAL_PARAMETERS.file),
    MATERIAL_PARAMETERS.name,
  )

/** The string literals of the union type alias `name` declared beside `type` — a mesh's primitives
 *  —, or of its `property` — a camera's projections. */
export function declaredLiterals(type: ObjectType, name: string, property?: string): string[] {
  const checker = programOf().getTypeChecker()
  const source = programOf().getSourceFile(join(REPOSITORY_ROOT, OBJECT_DECLARATIONS[type]))!
  const named = checker.getTypeAtLocation(declared(source, name))
  const held = property ? named.getProperty(property) : undefined
  const union = held ? checker.getTypeOfSymbol(held) : named
  return (union.isUnion() ? union.types : [union]).flatMap((t) =>
    t.isStringLiteral() ? [t.value] : [],
  )
}
