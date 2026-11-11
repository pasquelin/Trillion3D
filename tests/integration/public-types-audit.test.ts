import test from 'node:test'
import assert from 'node:assert/strict'
import { relative, resolve } from 'node:path'
import ts from 'typescript'
import { REPOSITORY_ROOT } from '../../scripts/git/repository-files.ts'

const FACADES = ['packages/sdk/index.ts', 'packages/sdk/browser.ts', 'packages/sdk/node.mts']

/** A named signature contract: the compiler assigns it one canonical `Type` per declaration,
 *  unlike an anonymous object type. */
type NamedContract =
  ts.InterfaceDeclaration | ts.TypeAliasDeclaration | ts.ClassDeclaration | ts.EnumDeclaration

function isNamedContract(declaration: ts.Declaration): declaration is NamedContract {
  return (
    ts.isInterfaceDeclaration(declaration) ||
    ts.isTypeAliasDeclaration(declaration) ||
    ts.isClassDeclaration(declaration) ||
    ts.isEnumDeclaration(declaration)
  )
}

/** `Type.id`: the internal dedup key every compiler `Type` carries, absent from the public
 *  `typescript` API — there is no other way to break cycles while walking it. `typeArguments`
 *  is likewise only declared on `TypeReference`, though every `Type` may carry it. */
type TypeWithId = ts.Type & { id: number; typeArguments?: readonly ts.Type[] }

/** A `private` or `#private` member: the emitted declarations drop its type, so it reaches no
 *  caller. */
function isPrivate(declaration: ts.Declaration): boolean {
  const name = ts.getNameOfDeclaration(declaration)
  return (
    (name !== undefined && ts.isPrivateIdentifier(name)) ||
    (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Private) !== 0
  )
}

/** The type node a parameter or a property is declared with, where it names one: its read type may
 *  have lost the alias — an optional one's is joined with `undefined`, a union made anew; an alias
 *  of a literal union (`TexelFormat`, `keyof typeof …`) is the union, made before it —, so the
 *  declared node is read too. */
const declaredTypeNode = (declaration: ts.Declaration) =>
  ts.isParameter(declaration) ||
  ts.isPropertySignature(declaration) ||
  ts.isPropertyDeclaration(declaration)
    ? declaration.type
    : undefined

/** The programs made, one a root file: each check of a facade reads the one program. */
const programs = new Map<string, ReturnType<typeof programOf>>()

/** The checker of the program `file` roots, and the symbols `file` exports, made once a file. */
function exportsOf(file: string) {
  let made = programs.get(file)
  if (!made) programs.set(file, (made = programOf(file)))
  return made
}

/** The canonical symbol of `symbol`: the one an alias (a re-export) names. */
const canonicalOf = (checker: ts.TypeChecker, symbol: ts.Symbol) =>
  symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol

/** The checker of the program `file` roots, and the symbols `file` exports. */
function programOf(file: string) {
  const program = ts.createProgram([resolve(REPOSITORY_ROOT, file)], {
    allowImportingTsExtensions: true,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    types: ['node', '@webgpu/types'],
  })
  const checker = program.getTypeChecker()
  const source = program.getSourceFile(resolve(REPOSITORY_ROOT, file))
  if (!source) throw new Error(`${file}: not part of the program`)
  const module = checker.getSymbolAtLocation(source)
  if (!module) throw new Error(`${file}: has no module symbol`)
  return { checker, exports: checker.getExportsOfModule(module) }
}

/** The named contracts `file` exports that carry no JSDoc summary of their own — a comment over the
 *  constant above a `typeof` alias is that constant's, not the type's —, each with its module: the
 *  site's API reference is generated from those summaries. */
function undocumentedContracts(file: string): string[] {
  const { checker, exports } = exportsOf(file)
  const bare: string[] = []
  for (const symbol of exports) {
    const canonical = canonicalOf(checker, symbol)
    const declaration = canonical.declarations?.[0]
    if (!declaration || !isNamedContract(declaration)) continue
    const summaries = ts
      .getJSDocCommentsAndTags(declaration)
      .filter((doc) => ts.isJSDoc(doc) && ts.getTextOfJSDocComment(doc.comment)?.trim())
    if (!summaries.length)
      bare.push(
        `${canonical.name} (${relative(REPOSITORY_ROOT, declaration.getSourceFile().fileName)})`,
      )
  }
  return bare.sort()
}

function missingNamedContracts(file: string): string[] {
  const { checker, exports } = exportsOf(file)
  const publicNames = new Set(exports.map((symbol) => symbol.name))
  const missing = new Set<string>()
  const seen = new Set<number>()

  const sdkDeclaration = (declaration: ts.Declaration): boolean =>
    declaration.getSourceFile().fileName.includes('/packages/sdk-')

  /** The type of `symbol` as read at `declaration`, and as declared there where a node names it. */
  function visitSymbol(symbol: ts.Symbol, declaration: ts.Declaration): void {
    const node = declaredTypeNode(declaration)
    if (node) visitNode(node)
    visit(checker.getTypeOfSymbolAtLocation(symbol, declaration))
  }

  /** `symbol` is a named contract of the SDK no facade exports. */
  function checkSymbol(symbol: ts.Symbol): void {
    if (publicNames.has(symbol.name)) return
    const declarations = symbol.declarations ?? []
    if (
      declarations.some(
        (declaration) => isNamedContract(declaration) && sdkDeclaration(declaration),
      )
    )
      missing.add(symbol.name)
  }

  /** The contracts a declared type node names: an alias the checker resolves to a type made before
   *  it (`keyof typeof …`, a literal union), which carries no alias, is found by its name. */
  function visitNode(node: ts.TypeNode): void {
    if (ts.isTypeReferenceNode(node)) {
      const named = checker.getSymbolAtLocation(node.typeName)
      if (named) checkSymbol(canonicalOf(checker, named))
      node.typeArguments?.forEach(visitNode)
    } else if (ts.isUnionTypeNode(node) || ts.isIntersectionTypeNode(node))
      node.types.forEach(visitNode)
    else if (ts.isArrayTypeNode(node)) visitNode(node.elementType)
    visit(checker.getTypeFromTypeNode(node))
  }

  function visit(type: ts.Type | undefined): void {
    if (!type || seen.has((type as TypeWithId).id)) return
    seen.add((type as TypeWithId).id)
    const symbols = [type.aliasSymbol, type.symbol].filter((symbol): symbol is ts.Symbol =>
      Boolean(symbol),
    )
    symbols.forEach(checkSymbol)
    for (const argument of [
      ...(type.aliasTypeArguments ?? []),
      ...((type as TypeWithId).typeArguments ?? []),
    ])
      visit(argument)
    // A union's or an intersection's own members (`map`, `filter`… of `number[] | Float32Array`)
    // are synthesized from its constituents, anew at each read: walking them never ends.
    if (type.isUnionOrIntersection()) return type.types.forEach(visit)
    const declarations = symbols.flatMap((symbol) => symbol.declarations ?? [])
    if (
      declarations.length > 0 &&
      declarations.every((declaration) => !sdkDeclaration(declaration))
    )
      return
    for (const property of checker.getPropertiesOfType(type)) {
      const declaration = property.valueDeclaration ?? property.declarations?.[0]
      if (declaration && !isPrivate(declaration)) visitSymbol(property, declaration)
    }
    for (const signature of [...type.getCallSignatures(), ...type.getConstructSignatures()]) {
      visit(signature.getReturnType())
      for (const parameter of signature.parameters) {
        const declaration = parameter.valueDeclaration ?? parameter.declarations?.[0]
        if (declaration) visitSymbol(parameter, declaration)
      }
    }
  }

  for (const symbol of exports) {
    const canonical = canonicalOf(checker, symbol)
    const declaration = canonical.valueDeclaration ?? canonical.declarations?.[0]
    if (!declaration) continue
    const type = isNamedContract(declaration)
      ? checker.getDeclaredTypeOfSymbol(canonical)
      : checker.getTypeOfSymbolAtLocation(canonical, declaration)
    visit(type)
  }
  return [...missing].sort()
}

test('SDK-owned named signature contracts are reachable from every matching facade', () => {
  for (const facade of FACADES) assert.deepEqual(missingNamedContracts(facade), [])
})

test('every named contract a facade publishes has a JSDoc summary of its own', () => {
  for (const facade of FACADES) assert.deepEqual(undocumentedContracts(facade), [], facade)
})

test('the audit tells a type documented by the comment over its constant alone', () => {
  const bare = undocumentedContracts('tests/integration/public-types-union.fixture.ts')
  assert.ok(
    bare.some((name) => name.startsWith('Undocumented ')),
    bare.join(),
  )
  assert.ok(!bare.some((name) => name.startsWith('Documented ')), bare.join())
})

test('the audit walks a union through its members, not the members it synthesizes, and reads a parameter by its declared type, the alias a literal union loses', () => {
  const missing = missingNamedContracts('tests/integration/public-types-union.fixture.ts')
  assert.ok(missing.includes('Box3'), missing.join())
  assert.ok(missing.includes('StoredLayout'), missing.join())
})
