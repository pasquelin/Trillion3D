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
  if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return true
  // A type parameter names what its constraint lets it be: anything, unconstrained.
  if (type.flags & ts.TypeFlags.TypeParameter) {
    const constraint = checker.getBaseConstraintOfType(type)
    return !constraint || constraint === type || namesObjects(checker, constraint)
  }
  return !!(type.flags & (ts.TypeFlags.Object | ts.TypeFlags.NonPrimitive)) || type.isIntersection()
}

/** The module-level variable `node` names, through an import too: its declaration, if a top-level
 *  `let` or `const` of an engine source. */
function moduleVariable(checker: ts.TypeChecker, node: ts.Node) {
  let symbol = checker.getSymbolAtLocation(node)
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
  const declaration = symbol?.valueDeclaration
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

/** The module variables `node` reaches: the one it names, else what the local `const` it names
 *  was made of — a module variable, a part of one (`const input = inputs.point`), either of two
 *  (`a ? x : y`, `x ?? y`) —, so a write through the local is a write to them. */
function moduleRoots(
  checker: ts.TypeChecker,
  node: ts.Expression,
  depth = 0,
): ts.VariableDeclaration[] {
  if (depth > 4) return []
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node))
    return moduleRoots(checker, node.expression, depth)
  if (ts.isConditionalExpression(node))
    return [node.whenTrue, node.whenFalse].flatMap((side) => moduleRoots(checker, side, depth))
  if (
    ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
      node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  )
    return [node.left, node.right].flatMap((side) => moduleRoots(checker, side, depth))
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
    return moduleRoots(checker, rootOf(node), depth)
  // What a table or a list holds, read from it (`map.get(key)`, `list.at(i)`): a part of it — never
  // of a `WeakMap`, whose values live by their key.
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    PART_READS.has(node.expression.name.text) &&
    typeName(checker, node.expression.expression) !== 'WeakMap'
  )
    return moduleRoots(checker, node.expression.expression, depth)
  if (!ts.isIdentifier(node)) return []
  const module = moduleVariable(checker, node)
  if (module) return [module]
  const local = checker.getSymbolAtLocation(node)?.valueDeclaration
  const aliases =
    local &&
    ts.isVariableDeclaration(local) &&
    local.initializer &&
    ts.isVariableDeclarationList(local.parent) &&
    local.parent.flags & ts.NodeFlags.Const
  return aliases ? moduleRoots(checker, local.initializer!, depth + 1) : []
}

/** Whether `node` is a call of `frameRecord`, which keeps its record and the parts it holds. */
const isRecordCall = (node: ts.CallExpression) =>
  ts.isIdentifier(node.expression) && node.expression.text === 'frameRecord'

/** The module objects `frameRecord` puts back at every session's close: each record, and each
 *  module object named in it at any depth — a part its rest walks (`frameRecord.ts`). */
function frameRecords(checker: ts.TypeChecker, files: readonly ts.SourceFile[]) {
  const kept = new Set<ts.VariableDeclaration>()
  const keep = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) {
      const declaration = moduleVariable(checker, node)
      if (declaration && !kept.has(declaration)) {
        kept.add(declaration)
        if (declaration.initializer) keep(declaration.initializer)
      }
      return
    }
    // A part is a value the record holds — never what a call or a function makes of one, nor what a
    // spread copies out of one: the record holds the copy, which its rest walks, not the source.
    if (ts.isCallExpression(node) && !isRecordCall(node)) return
    if (ts.isFunctionLike(node) || ts.isSpreadAssignment(node) || ts.isSpreadElement(node)) return
    ts.forEachChild(node, keep)
  }
  const visit = (node: ts.Node): void => {
    if (!ts.isCallExpression(node) || !isRecordCall(node)) return ts.forEachChild(node, visit)
    node.arguments.forEach(keep)
    // The record itself: the module variable its call, under a cast or not, makes.
    let made: ts.Node = node.parent
    while (
      ts.isAsExpression(made) ||
      ts.isParenthesizedExpression(made) ||
      ts.isSatisfiesExpression(made)
    )
      made = made.parent
    if (ts.isVariableDeclaration(made) && moduleVariable(checker, made.name)) kept.add(made)
  }
  files.forEach(visit)
  return kept
}

/** Whether `declaration`'s value is a module table: a `Map` or a `Set` made at its top. */
function tableOf(declaration: ts.VariableDeclaration) {
  const init = declaration.initializer
  if (!init || !ts.isNewExpression(init) || !ts.isIdentifier(init.expression)) return undefined
  return ['Map', 'Set'].includes(init.expression.text) ? init.expression.text : undefined
}

const LIST_ADDS = new Set(['push', 'unshift', 'splice', 'fill'])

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

/** The name of the type of `node`'s value, past `undefined`: `Map`, `WeakMap`, a class's. */
const typeName = (checker: ts.TypeChecker, node: ts.Expression) =>
  checker.getNonNullableType(checker.getTypeAtLocation(node)).getSymbol()?.getName()

/** Whether `method` called on `target` keeps its arguments: a `Map`'s `set`, a `Set`'s `add`, a
 *  list's additions — never a `WeakMap`'s or a `WeakSet`'s, which hold nothing alive. */
function fillsWith(checker: ts.TypeChecker, target: ts.Expression, method: string) {
  const name = typeName(checker, target)
  if (name === 'Map') return method === 'set'
  if (name === 'Set') return method === 'add'
  const type = checker.getNonNullableType(checker.getTypeAtLocation(target))
  return LIST_ADDS.has(method) && (checker.isArrayType(type) || checker.isTupleType(type))
}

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
): HeldWrite[] {
  const writes: HeldWrite[] = []
  const inFunction = (node: ts.Node) => !!ts.findAncestor(node.parent, ts.isFunctionLike)
  const objects = (value: ts.Expression) => namesObjects(checker, checker.getTypeAtLocation(value))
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
      // A binding set: only a module `let` can be; a local set is no module state.
      const binding = root === node.left && moduleVariable(checker, root)
      if (binding) writes.push({ key: keyOf(binding), kind: 'binding', at: site(node) })
      else if (root !== node.left)
        for (const declaration of moduleRoots(checker, root))
          if (!kept.has(declaration))
            writes.push({ key: keyOf(declaration), kind: 'record', at: site(node) })
      return
    }
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return
    const method = node.expression.name.text,
      target = node.expression.expression
    if (!fillsWith(checker, target, method) || !node.arguments.some(objects)) return
    // The module table itself, or a part of a module state: a table or a list it holds.
    const whole = ts.isIdentifier(skipCasts(target)) && !!moduleVariable(checker, skipCasts(target))
    for (const declaration of moduleRoots(checker, target))
      if (whole && tableOf(declaration))
        writes.push({ key: keyOf(declaration), kind: 'table', at: site(node) })
      else if (!kept.has(declaration))
        writes.push({ key: keyOf(declaration), kind: 'record', at: site(node) })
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
  const kept = frameRecords(checker, files)
  for (const file of files)
    for (const write of fileWrites(checker, file, kept))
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
