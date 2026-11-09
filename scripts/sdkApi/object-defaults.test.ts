// Every field a form can draw of the engine's objects — a material, a light, a camera, a mesh, a
// spline mesh, a physics body, the physics world, a sound, its settings, an audio volume and the
// listener — says its default (`@defaultValue`), read from the declarations as the editor's
// schema reads them: a field with none would show empty until written.
import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import ts from 'typescript'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'

/** The declarations a form is drawn from, by the type it reads. */
const OBJECTS: Readonly<Record<string, string>> = {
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

/** The fields of `name` a form draws, each with its `@defaultValue` text ('' where it has none). */
function defaultsOf(program: ts.Program, file: string, name: string) {
  const checker = program.getTypeChecker()
  let found: ts.ClassDeclaration | ts.InterfaceDeclaration | undefined
  const visit = (node: ts.Node) => {
    if (
      (ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node)) &&
      node.name?.text === name
    )
      found = node
    else ts.forEachChild(node, visit)
  }
  visit(program.getSourceFile(file)!)
  const fields: Record<string, string> = {}
  for (const symbol of checker.getTypeAtLocation(found!.name!).getProperties()) {
    const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0]
    if (!declaration || /^[_#]|^is[A-Z]/.test(symbol.name)) continue
    const modifiers = ts.canHaveModifiers(declaration) ? (ts.getModifiers(declaration) ?? []) : []
    const closed = [
      ts.SyntaxKind.ReadonlyKeyword,
      ts.SyntaxKind.PrivateKeyword,
      ts.SyntaxKind.ProtectedKeyword,
    ]
    const writable = !modifiers.some((m) => closed.includes(m.kind))
    if (!drawn(checker, checker.getTypeOfSymbolAtLocation(symbol, declaration), writable)) continue
    const tag = symbol.getJsDocTags(checker).find((t) => t.name === 'defaultValue')
    fields[symbol.name] = ts.displayPartsToString(tag?.text).trim()
  }
  return fields
}

test('every field a form draws of a material, a light, a camera, a mesh, a spline mesh, the physics and the sound says its default', () => {
  const files = Object.values(OBJECTS).map((file) => join(REPOSITORY_ROOT, file))
  const program = ts.createProgram(files, {
    allowImportingTsExtensions: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  })
  for (const [name, file] of Object.entries(OBJECTS)) {
    const fields = defaultsOf(program, join(REPOSITORY_ROOT, file), name)
    assert.ok(Object.keys(fields).length > 0, `${name} has fields`)
    const silent = Object.keys(fields).filter((field) => !fields[field])
    assert.deepEqual(silent, [], `${name}: fields with no @defaultValue`)
  }
})
