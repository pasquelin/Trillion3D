// The fields a form draws of the engine's objects — a material, a light, a camera, a mesh, a spline
// mesh, a physics body, the physics world, a sound and its settings, an audio volume, the listener
// and a sound class's mix —, read from their declarations as the editor's schema reads them: a
// colour (`Color`), or a writable switch, number or word. Each comes with its `@defaultValue` text. The
// table of the objects' defaults (`../build/shared-rules/objectDefaults.ts`) publishes a default for
// each, and its test (`object-defaults.test.ts`) holds every one to it.
import { join } from 'node:path'
import ts from 'typescript'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'

/** The declarations a form is drawn from, by the type it reads. */
export const OBJECT_DECLARATIONS = {
  Material: 'packages/sdk-core/src/world/material/material.ts',
  Light: 'packages/sdk-core/src/world/light/light.ts',
  Camera: 'packages/sdk-core/src/world/camera/camera.ts',
  Mesh: 'packages/sdk-core/src/world/object/mesh.ts',
  SplineMesh: 'packages/sdk-core/src/world/spline/splineMesh.ts',
  PhysicsBodyOptions: 'packages/sdk-core/src/physics/options.ts',
  WorldPhysicsOptions: 'packages/sdk-browser/src/physics/worldPhysicsOptions.ts',
  Sound: 'packages/sdk-core/src/world/object/sound.ts',
  SoundAttenuation: 'packages/sdk-core/src/world/object/soundSettings.ts',
  SoundConcurrency: 'packages/sdk-core/src/world/object/soundSettings.ts',
  SoundReverb: 'packages/sdk-core/src/world/object/soundSettings.ts',
  SoundAmbientZone: 'packages/sdk-core/src/world/object/soundSettings.ts',
  AudioVolume: 'packages/sdk-core/src/world/object/audioVolume.ts',
  WorldListener: 'packages/sdk-browser/src/audio/listener.ts',
  SoundClassMix: 'packages/sdk-browser/src/audio/mix.ts',
} as const
/** A type whose drawn fields the table holds. */
export type ObjectType = keyof typeof OBJECT_DECLARATIONS

/** A field a form draws: its name, and its `@defaultValue` text ('' where it has none). */
export interface DrawnField {
  readonly name: string
  readonly defaultText: string
}

/** Whether a field's type is one a form draws: a colour, or a writable switch, number or word. */
function drawn(checker: ts.TypeChecker, type: ts.Type, writable: boolean) {
  if (checker.typeToString(type) === 'Color') return true
  if (!writable) return false
  const parts = type.isUnion()
    ? type.types.filter((t) => !(t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)))
    : [type]
  const all = (flag: ts.TypeFlags) => parts.every((t) => t.flags & flag)
  return (
    all(ts.TypeFlags.BooleanLike) || all(ts.TypeFlags.NumberLike) || all(ts.TypeFlags.StringLike)
  )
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

/** The fields of `name` a form draws, in the order its type lists them. */
function drawnFields(program: ts.Program, file: string, name: string): DrawnField[] {
  const checker = program.getTypeChecker()
  const fields: DrawnField[] = []
  const type = checker.getTypeAtLocation(declared(program.getSourceFile(file)!, name))
  for (const symbol of type.getProperties()) {
    const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0]
    if (!declaration || /^[_#]|^is[A-Z]/.test(symbol.name)) continue
    if (OBJECT3D_BOOKKEEPING.has(symbol.name) || holdsNothing(symbol)) continue
    const modifiers = ts.canHaveModifiers(declaration) ? (ts.getModifiers(declaration) ?? []) : []
    const closed = [
      ts.SyntaxKind.ReadonlyKeyword,
      ts.SyntaxKind.PrivateKeyword,
      ts.SyntaxKind.ProtectedKeyword,
    ]
    const writable = !modifiers.some((m) => closed.includes(m.kind))
    if (!drawn(checker, checker.getTypeOfSymbolAtLocation(symbol, declaration), writable)) continue
    const tag = symbol.getJsDocTags(checker).find((t) => t.name === 'defaultValue')
    fields.push({ name: symbol.name, defaultText: ts.displayPartsToString(tag?.text).trim() })
  }
  return fields
}

/** The program of the declarations, made once: some seconds of the type checker. */
let program: ts.Program | undefined
const programOf = () =>
  (program ??= ts.createProgram(
    Object.values(OBJECT_DECLARATIONS).map((file) => join(REPOSITORY_ROOT, file)),
    {
      allowImportingTsExtensions: true,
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
