// `pnpm run check:joined`: a joined object (`packages/sdk-core/src/runtime/joined.ts`) holds no own
// property — every member is on its prototype —, so whatever reads own properties sees nothing of
// it: an object spread or rest, `Object.keys`/`values`/`entries` and their kin, `Object.assign`
// from it, `structuredClone`, `JSON.stringify`, `for…in`. Each one gives an empty object or an
// empty list, silently. `joined` brands its result (`JoinedObject`); this gate reads the type of
// each of those reads through the compiler and refuses it when the type, or any member of its
// union or intersection, carries the brand. It refuses too a function, a variable or a field
// declared as a type without the brand that is given a branded value: the brand would stop there,
// and a read of it further on would pass unseen. An array spread reads the iterator, not the
// members: it is not one of them.
import { existsSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import ts from 'typescript'
import { outDir } from '../build/engine-dist.ts'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { parseProject, projectProgram, readsDist } from './ts-projects.ts'

/** The projects whose programs hold every TypeScript file of the tree: the packages
 *  (`tsconfig.browser.json` and `tsconfig.core.json` are parts of `tsconfig.json`), and the
 *  scripts, tests and benches, the browser SDK's tests in two projects of their own. */
export const JOINED_PROJECTS = [
  'tsconfig.json',
  'tsconfig.tools.json',
  'tsconfig.tests.browser.json',
  'tsconfig.tests.browser-systems.json',
] as const

/** The calls that read the own properties of their first argument, by object and name;
 *  `Object.assign` reads those of every argument after its target. */
const OWN_READERS: Record<string, readonly string[]> = {
  Object: [
    'keys',
    'values',
    'entries',
    'getOwnPropertyNames',
    'getOwnPropertySymbols',
    'getOwnPropertyDescriptors',
    'hasOwn',
  ],
  Reflect: ['ownKeys'],
  JSON: ['stringify'],
}

/** Whether `declaration` is the brand's member: `[JOINED]` of the type `JoinedObject`, read from
 *  the sources or from their declarations under `dist/`. */
const isBrand = (declaration: ts.Declaration): boolean =>
  ts.isPropertySignature(declaration) &&
  ts.isComputedPropertyName(declaration.name) &&
  ts.isIdentifier(declaration.name.expression) &&
  declaration.name.expression.text === 'JOINED' &&
  ts.isTypeLiteralNode(declaration.parent) &&
  ts.isTypeAliasDeclaration(declaration.parent.parent) &&
  declaration.parent.parent.name.text === 'JoinedObject'

/** Whether `type` carries the brand: itself, a member of its union or intersection, or the
 *  constraint of a type parameter. */
export function carriesBrand(
  checker: ts.TypeChecker,
  type: ts.Type,
  seen = new Set<ts.Type>(),
): boolean {
  if (seen.has(type)) return false
  seen.add(type)
  if (type.isUnionOrIntersection()) return type.types.some((t) => carriesBrand(checker, t, seen))
  if (type.flags & ts.TypeFlags.TypeParameter) {
    const constraint = checker.getBaseConstraintOfType(type)
    return !!constraint && carriesBrand(checker, constraint, seen)
  }
  if (!(type.flags & ts.TypeFlags.Object)) return false
  return checker.getPropertiesOfType(type).some((member) => !!member.declarations?.some(isBrand))
}

/** Whether a declared `type` names members a value is read by: not `any`, `unknown`, `object`, a
 *  type parameter or a primitive, which keep nothing of the value's shape to lose. */
function namesMembers(type: ts.Type): boolean {
  if (type.isUnion()) return type.types.some(namesMembers)
  return !!(type.flags & ts.TypeFlags.Object) || type.isIntersection()
}

/** The reads of own properties `node` makes: what each is, and the expression it reads. */
function ownReads(node: ts.Node): [string, ts.Node][] {
  if (ts.isSpreadAssignment(node)) return [['an object spread of', node.expression]]
  if (ts.isObjectBindingPattern(node) && node.elements.some((e) => e.dotDotDotToken))
    return [['an object rest of', node]]
  if (ts.isForInStatement(node)) return [['for…in over', node.expression]]
  if (!ts.isCallExpression(node) || !node.arguments.length) return []
  const [first, ...others] = node.arguments
  const callee = node.expression
  if (ts.isIdentifier(callee))
    return callee.text === 'structuredClone' ? [['structuredClone of', first!]] : []
  if (!ts.isPropertyAccessExpression(callee) || !ts.isIdentifier(callee.expression)) return []
  const owner = callee.expression.text,
    name = callee.name.text
  if (owner === 'Object' && name === 'assign')
    return others.map((source) => ['Object.assign from', source])
  return OWN_READERS[owner]?.includes(name) ? [[`${owner}.${name} of`, first!]] : []
}

/** The type `node` declares a value given to it as — a function's return or an arrow's body under
 *  a return annotation, a variable's or a field's initializer under its own — and that value. */
function declaredAs(checker: ts.TypeChecker, node: ts.Node): [ts.Type, ts.Expression] | undefined {
  if ((ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) && node.type)
    return node.initializer && [checker.getTypeFromTypeNode(node.type), node.initializer]
  const value = ts.isReturnStatement(node)
    ? node.expression
    : ts.isArrowFunction(node) && !ts.isBlock(node.body)
      ? node.body
      : undefined
  const declared = value && ts.findAncestor(node, ts.isFunctionLike)?.type
  const type = declared && checker.getContextualType(value)
  return type ? [type, value] : undefined
}

/** `file:line:col` of `node` from `root`. */
function site(node: ts.Node, root: string): string {
  const file = node.getSourceFile()
  const { line, character } = file.getLineAndCharacterOfPosition(node.getStart())
  return `${relative(root, file.fileName)}:${line + 1}:${character + 1}`
}

/** Every read of a joined object's own properties in `file`, and every declaration that drops
 *  its brand, one line each. */
function fileHits(checker: ts.TypeChecker, file: ts.SourceFile, root: string): string[] {
  const hits: string[] = []
  const branded = (node: ts.Node) => carriesBrand(checker, checker.getTypeAtLocation(node))
  const visit = (node: ts.Node): void => {
    for (const [read, of] of ownReads(node))
      if (branded(of))
        hits.push(`${site(of, root)}: ${read} a joined object sees none of its members.`)
    const [type, value] = declaredAs(checker, node) ?? []
    if (type && namesMembers(type) && !carriesBrand(checker, type) && branded(value!)) {
      const name = checker.typeToString(type).slice(0, 80)
      hits.push(`${site(value!, root)}: a joined object declared as ${name} loses its brand.`)
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return hits
}

/** Every hit in the files of `program` (no declaration file, nothing under `node_modules`). */
export function joinedHits(program: ts.Program, root = REPOSITORY_ROOT): string[] {
  const checker = program.getTypeChecker()
  return program
    .getSourceFiles()
    .filter((file) => !file.isDeclarationFile && !file.fileName.includes('/node_modules/'))
    .flatMap((file) => fileHits(checker, file, root))
}

/** The hits of every project of `projects`, each once. A project that reads the `trillion3d`
 *  package from the build reads its types there: without a build they would be missing, and the
 *  reads of them unchecked, so the gate stops instead of passing. */
export function checkJoined(projects: readonly string[] = JOINED_PROJECTS): string[] {
  const parses = new Map<string, ts.SourceFile>()
  const hits = new Set<string>()
  for (const name of projects) {
    const project = parseProject(resolve(REPOSITORY_ROOT, name))
    if (readsDist(project) && !existsSync(resolve(outDir, 'sdk/index.d.ts')))
      throw new Error(`${name} reads trillion3d from dist/: run \`pnpm run build\` first.`)
    for (const hit of joinedHits(projectProgram(project, undefined, undefined, parses)))
      hits.add(hit)
  }
  return [...hits]
}

if (import.meta.main) {
  const hits = checkJoined()
  for (const hit of hits) console.error(hit)
  if (hits.length)
    console.error(
      'Read a joined object by its members, by name; give a type a joined object is declared as `& JoinedObject`.',
    )
  console.log(`check:joined: ${hits.length ? `${hits.length} hits` : 'ok'}`)
  process.exit(hits.length ? 1 : 0)
}
