// `pnpm run check:held`: what a module keeps between two calls — a binding, a record, a table at
// the top of an engine module — outlives every session that wrote it, so an object a function
// writes there keeps that session's world alive after its close, until another session writes over
// it, or for good (`docs/engine/rules-across-files.md`, the frame record rule). This gate reads,
// through the compiler, every write a function makes to module state of the engine's sources:
// - a module `let` a function sets to an object or a function;
// - a part of a module object or list (`x.a = v`, `x[i] = v`, `x.push(v)`) a function sets to an
//   object, the module's own value not made by `frameRecord`, which puts it back at every close;
// - a module `Map` or `Set` a function fills with an object (`set`, `add`), never a `WeakMap` or a
//   `WeakSet`, whose objects go with their keys.
// Each such state is let go at a session's close, or is device-wide by design: the reviewed ones
// are named with why in `check-held-baseline.json`. A write the baseline does not name fails,
// and so does a name of the baseline nothing writes any more.
import { readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import ts from 'typescript'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { parseProject, projectProgram } from './ts-projects.ts'
import { HELD_BASELINE, isHeldSource } from './held-sources.ts'

/** The engine's projects and the sources the gate reads in them: what a page runs. */
const PROJECTS = ['tsconfig.browser.json', 'tsconfig.core.json'] as const
export const BASELINE = resolve(REPOSITORY_ROOT, HELD_BASELINE)

/** One module state a function writes an object to: `file:name`, how it is written, and where. */
export type HeldWrite = { key: string; kind: 'binding' | 'record' | 'table'; at: string }

/** Whether a value of `type` can name what a session made: an object or a function, alone or in a
 *  union; `any` and `unknown` too, which say nothing. */
function namesObjects(checker: ts.TypeChecker, type: ts.Type): boolean {
  if (type.isUnion()) return type.types.some((member) => namesObjects(checker, member))
  // A weak reference keeps nothing alive.
  if (type.getSymbol()?.getName() === 'WeakRef') return false
  if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return true
  // A type parameter names what its constraint lets it be: anything, unconstrained.
  if (type.flags & ts.TypeFlags.TypeParameter) {
    const constraint = checker.getBaseConstraintOfType(type)
    return !constraint || constraint === type || namesObjects(checker, constraint)
  }
  return !!(type.flags & (ts.TypeFlags.Object | ts.TypeFlags.NonPrimitive)) || type.isIntersection()
}

/** The declaration `node` names, through an import too. */
function declarationOf(checker: ts.TypeChecker, node: ts.Node) {
  const symbol = checker.getSymbolAtLocation(node)
  const named =
    symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
  return named?.valueDeclaration
}

/** The module-level variable `node` names, through an import too: its declaration, if a top-level
 *  `let` or `const` of an engine source. */
function moduleVariable(checker: ts.TypeChecker, node: ts.Node) {
  const declaration = declarationOf(checker, node)
  if (!declaration || !ts.isVariableDeclaration(declaration)) return undefined
  const statement = declaration.parent.parent
  if (!ts.isVariableStatement(statement) || !ts.isSourceFile(statement.parent)) return undefined
  return declaration
}

/** The expression `node` is a part of: the identifier under its property and element reads. */
function rootOf(node: ts.Expression): ts.Expression {
  while (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
    node = node.expression
  return node
}

/** The reads of a table's or a list's part. */
const PART_READS = new Set(['get', 'at'])

/** `node` under the casts and parentheses that wrap it. */
function skipCasts(node: ts.Expression): ts.Expression {
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isSatisfiesExpression(node)
  )
    node = node.expression
  return node
}

/** The type of `node`'s value past `undefined`, and its name: `Map`, `WeakMap`, a class's. */
function valueType(checker: ts.TypeChecker, node: ts.Node) {
  const type = checker.getNonNullableType(checker.getTypeAtLocation(node))
  return { type, name: type.getSymbol()?.getName() }
}

/** The module states an identifier names: a module variable, or the module states a factory's
 *  local was made for (`madeStates`). */
type Owners = (identifier: ts.Identifier) => ts.VariableDeclaration[]

/** The module variable `identifier` names, alone: a module state. */
const moduleOwners = (checker: ts.TypeChecker, identifier: ts.Identifier) => {
  const module = moduleVariable(checker, identifier)
  return module ? [module] : []
}

/** What a factory called at a module's top keeps in its own scope, by its local: the factory, and
 *  the module states its calls there made — what the closures it returns write in it lives as long
 *  as the page, as a module state does. */
type Made = Map<ts.VariableDeclaration, { factory: ts.Node; owners: ts.VariableDeclaration[] }>

/** The function `callee` names, through an import too, if its body is at hand. */
function factoryOf(checker: ts.TypeChecker, callee: ts.Expression) {
  const declaration = declarationOf(checker, callee)
  if (declaration && ts.isFunctionDeclaration(declaration)) return declaration
  const made = declaration && ts.isVariableDeclaration(declaration) && declaration.initializer
  return made && (ts.isArrowFunction(made) || ts.isFunctionExpression(made)) ? made : undefined
}

/** The locals of each factory a module's top calls (`const reader = contextReader(rules)`). */
function madeStates(checker: ts.TypeChecker, files: readonly ts.SourceFile[]): Made {
  const made: Made = new Map()
  for (const statement of files.flatMap((file) => file.statements)) {
    if (!ts.isVariableStatement(statement)) continue
    for (const owner of statement.declarationList.declarations) {
      const call = owner.initializer && skipCasts(owner.initializer)
      const factory = call && ts.isCallExpression(call) && factoryOf(checker, call.expression)
      if (!factory || !factory.body || !ts.isBlock(factory.body)) continue
      for (const local of factory.body.statements)
        if (ts.isVariableStatement(local))
          for (const declaration of local.declarationList.declarations) {
            const entry = made.get(declaration) ?? { factory, owners: [] }
            entry.owners.push(owner)
            made.set(declaration, entry)
          }
    }
  }
  return made
}

/** The module variables `node` reaches: the one it names, else what the local `const` it names
 *  was made of — a module variable, a part of one (`const input = inputs.point`), either of two
 *  (`a ? x : y`, `x ?? y`) —, so a write through the local is a write to them. */
function moduleRoots(
  checker: ts.TypeChecker,
  node: ts.Expression,
  depth = 0,
  owners: Owners = (identifier) => moduleOwners(checker, identifier),
): ts.VariableDeclaration[] {
  if (depth > 4) return []
  node = skipCasts(node)
  if (ts.isConditionalExpression(node))
    return [node.whenTrue, node.whenFalse].flatMap((side) =>
      moduleRoots(checker, side, depth, owners),
    )
  if (
    ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
      node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  )
    return [node.left, node.right].flatMap((side) => moduleRoots(checker, side, depth, owners))
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
    return moduleRoots(checker, rootOf(node), depth, owners)
  // What a table or a list holds, read from it (`map.get(key)`, `list.at(i)`): a part of it — never
  // of a `WeakMap`, whose values live by their key.
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    PART_READS.has(node.expression.name.text) &&
    valueType(checker, node.expression.expression).name !== 'WeakMap'
  )
    return moduleRoots(checker, node.expression.expression, depth, owners)
  if (!ts.isIdentifier(node)) return []
  const states = owners(node)
  if (states.length) return states
  const local = checker.getSymbolAtLocation(node)?.valueDeclaration
  const aliases =
    local &&
    ts.isVariableDeclaration(local) &&
    local.initializer &&
    ts.isVariableDeclarationList(local.parent) &&
    local.parent.flags & ts.NodeFlags.Const
  return aliases ? moduleRoots(checker, local.initializer!, depth + 1, owners) : []
}

/** Whether `node` is a call of `frameRecord`, which keeps its record and the parts it holds. */
const isRecordCall = (node: ts.CallExpression) =>
  ts.isIdentifier(node.expression) && node.expression.text === 'frameRecord'

/** The objects `frameRecord` puts back at every session's close — a module's or a factory's own —:
 *  each record, and each object named in it at any depth — a part its rest walks (`frameRecord.ts`). */
function frameRecords(checker: ts.TypeChecker, files: readonly ts.SourceFile[]) {
  const kept = new Set<ts.VariableDeclaration>()
  // The record itself, whatever it is, and what it holds that its rest walks: a plain object or a
  // list, never a table — `frameRecord` clears a table that is the record, not one a part holds.
  const keep = (node: ts.Node, nested: boolean): void => {
    if (ts.isIdentifier(node) || ts.isShorthandPropertyAssignment(node)) {
      // A part it holds, a module's, an import's or a factory's own (`skyPass`'s descriptor), named
      // as a value or in short (`{ attachment }`).
      const declaration = ts.isIdentifier(node)
        ? declarationOf(checker, node)
        : checker.getShorthandAssignmentValueSymbol(node)?.valueDeclaration
      if (!declaration || !ts.isVariableDeclaration(declaration) || kept.has(declaration)) return
      if (nested && TABLES.has(valueType(checker, declaration.name).name ?? '')) return
      kept.add(declaration)
      if (declaration.initializer) keep(declaration.initializer, true)
      return
    }
    // A part is a value the record holds — never what a call or a function makes of one, nor what a
    // spread copies out of one: the record holds the copy, which its rest walks, not the source.
    if (ts.isCallExpression(node) && !isRecordCall(node)) return
    if (ts.isFunctionLike(node) || ts.isSpreadAssignment(node) || ts.isSpreadElement(node)) return
    ts.forEachChild(node, (child) => keep(child, true))
  }
  const visit = (node: ts.Node): void => {
    if (!ts.isCallExpression(node) || !isRecordCall(node)) return ts.forEachChild(node, visit)
    for (const argument of node.arguments) keep(argument, false)
    // The record itself: the module variable its call, under a cast or not, makes.
    let made: ts.Node = node.parent
    while (
      ts.isAsExpression(made) ||
      ts.isParenthesizedExpression(made) ||
      ts.isSatisfiesExpression(made)
    )
      made = made.parent
    if (ts.isVariableDeclaration(made)) kept.add(made)
  }
  files.forEach(visit)
  return kept
}

const LIST_ADDS = new Set(['push', 'unshift', 'splice', 'fill'])

/** The tables a record's rest clears only where one is the record itself. */
const TABLES = new Set(['Map', 'Set', 'WeakMap', 'WeakSet'])

/** Whether `method` called on `target` keeps its arguments: a `Map`'s `set`, a `Set`'s `add`, the
 *  additions of a list or of whatever else takes them by those names — never a `WeakMap`'s nor a
 *  `WeakSet`'s, which hold none alive. */
function keeps(checker: ts.TypeChecker, target: ts.Expression, method: string) {
  const { name } = valueType(checker, target)
  if (name === 'Map') return method === 'set'
  if (name === 'Set') return method === 'add'
  return name !== 'WeakMap' && name !== 'WeakSet' && LIST_ADDS.has(method)
}

/** Whether `declaration` is itself a module table: a `Map` or a `Set`. */
const isTable = (checker: ts.TypeChecker, declaration: ts.VariableDeclaration) =>
  ['Map', 'Set'].includes(valueType(checker, declaration.name).name ?? '')

/** `file:line` of `node` from the repository. */
function site(node: ts.Node) {
  const file = node.getSourceFile()
  const { line } = file.getLineAndCharacterOfPosition(node.getStart())
  return `${relative(REPOSITORY_ROOT, file.fileName)}:${line + 1}`
}

/** The key a module state is named by in the baseline: its file and its name. */
const keyOf = (declaration: ts.VariableDeclaration) =>
  `${relative(REPOSITORY_ROOT, declaration.getSourceFile().fileName)}:${declaration.name.getText()}`

/** Every write of an object to module state that a function of `file` makes. */
function fileWrites(
  checker: ts.TypeChecker,
  file: ts.SourceFile,
  kept: ReadonlySet<ts.VariableDeclaration>,
  made: Made,
): HeldWrite[] {
  const writes: HeldWrite[] = []
  const inFunction = (node: ts.Node) => !!ts.findAncestor(node.parent, ts.isFunctionLike)
  const objects = (value: ts.Expression) => namesObjects(checker, checker.getTypeAtLocation(value))
  /** The module states `identifier` names at `at`: a module variable, or a factory's local a
   *  closure it returned writes — never the factory as it makes its state. */
  const ownersAt =
    (at: ts.Node): Owners =>
    (identifier) => {
      const modules = moduleOwners(checker, identifier)
      if (modules.length) return modules
      const local = checker.getSymbolAtLocation(identifier)?.valueDeclaration
      // One `frameRecord` puts back at every session's close keeps nothing past it.
      if (!local || !ts.isVariableDeclaration(local) || kept.has(local)) return []
      const entry = made.get(local)
      return entry && ts.findAncestor(at.parent, ts.isFunctionLike) !== entry.factory
        ? entry.owners
        : []
    }
  const visit = (node: ts.Node): void => {
    ts.forEachChild(node, visit)
    if (!inFunction(node)) return
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      const root = rootOf(node.left)
      if (!objects(node.right)) return
      const owners = ownersAt(node)
      // A binding set: a module `let`, or a factory's own; a local set is no module state.
      if (root === node.left) {
        if (ts.isIdentifier(root))
          for (const binding of owners(root))
            writes.push({ key: keyOf(binding), kind: 'binding', at: site(node) })
      } else
        for (const declaration of moduleRoots(checker, root, 0, owners))
          if (!kept.has(declaration))
            writes.push({ key: keyOf(declaration), kind: 'record', at: site(node) })
      return
    }
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return
    const method = node.expression.name.text,
      target = node.expression.expression
    if (!keeps(checker, target, method) || !node.arguments.some(objects)) return
    // A module table itself, named or through a local, or a part of a module state: a table or a
    // list it holds. One `frameRecord` puts back at every session's close keeps nothing past it.
    const whole = ts.isIdentifier(skipCasts(target))
    for (const declaration of moduleRoots(checker, target, 0, ownersAt(node)))
      if (!kept.has(declaration)) {
        const kind = whole && isTable(checker, declaration) ? 'table' : 'record'
        writes.push({ key: keyOf(declaration), kind, at: site(node) })
      }
  }
  visit(file)
  return writes
}

/** Every write of an object to module state the functions of `program`'s engine sources make,
 *  each state's first, into `byKey`. */
export function heldWritesIn(program: ts.Program, byKey = new Map<string, HeldWrite>()) {
  const checker = program.getTypeChecker()
  const files = program
    .getSourceFiles()
    .filter((file) => isHeldSource(relative(REPOSITORY_ROOT, file.fileName)))
  const kept = frameRecords(checker, files),
    made = madeStates(checker, files)
  for (const file of files)
    for (const write of fileWrites(checker, file, kept, made))
      if (!byKey.has(write.key)) byKey.set(write.key, write)
  return byKey
}

/** Every write of an object to module state the engine's functions make, each state's first. */
export function heldWrites(): HeldWrite[] {
  const parses = new Map<string, ts.SourceFile>()
  const byKey = new Map<string, HeldWrite>()
  for (const name of PROJECTS) {
    const project = parseProject(resolve(REPOSITORY_ROOT, name))
    heldWritesIn(projectProgram(project, undefined, undefined, parses), byKey)
  }
  return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key))
}

/** The writes the baseline does not name, and the names it holds that nothing writes any more. */
export function heldVerdict(writes: readonly HeldWrite[], baseline: Record<string, string>) {
  const written = new Set(writes.map((write) => write.key))
  return {
    unnamed: writes.filter((write) => !(write.key in baseline)),
    stale: Object.keys(baseline).filter((key) => !written.has(key)),
  }
}

if (import.meta.main) {
  const writes = heldWrites()
  if (process.argv.includes('--list')) {
    for (const write of writes) console.log(`${write.kind}\t${write.key}\t${write.at}`)
    process.exit(0)
  }
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as Record<string, string>
  const { unnamed, stale } = heldVerdict(writes, baseline)
  for (const write of unnamed)
    console.error(
      `${write.at}: ${write.key} (${write.kind}) keeps an object a function writes; let it go at a session's close (\`frameRecord\`) or name why it may stay in ${relative(REPOSITORY_ROOT, BASELINE)}.`,
    )
  for (const key of stale)
    console.error(`${key}: named in the baseline, written by nothing: take it out.`)
  console.log(
    `check:held: ${unnamed.length + stale.length ? `${unnamed.length} unnamed, ${stale.length} stale` : 'ok'}`,
  )
  process.exit(unnamed.length + stale.length ? 1 : 0)
}
