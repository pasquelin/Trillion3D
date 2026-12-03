// The program the pass-site scan reads (`../passSites.fixture.ts`): the engine's sources parsed as
// text by TypeScript's parser, no type check, and indexed by name — the calls of each name, the
// values each property is given, the methods, functions and types each name declares, the names
// handed to a call — with the pass sites in the order they are written. What the other readings ask
// of a function's syntax is here too: its name, what holds it, what it returns, the calls it fits.
import { readdirSync, readFileSync } from 'node:fs'
import ts from 'typescript'
import type { Value } from './value.fixture.ts'

/** The calls that take a pass's label: the encoder's begins, and an encoder's making — the work
 *  outside the images is timed under its encoder's label (`diagnostic/time/gpu/outside.ts`). */
export const BEGIN_CALLS = new Set(['beginComputePass', 'beginRenderPass', 'createCommandEncoder'])
/** The properties that make an object a render pass descriptor. */
const ATTACHMENTS = ['colorAttachments', 'depthStencilAttachment']
/** How deep a value, a type or a re-export is followed. */
export const MAX_DEPTH = 40

/** A named type of the tree: its members are read for the type of an object's property. */
export type TypeDeclaration =
  ts.InterfaceDeclaration | ts.ClassDeclaration | ts.TypeAliasDeclaration

/** The tree's sources by path from its root, the calls and the properties of each name, its pass
 *  sites, and what the scan has read of its values. */
export interface Tree {
  readonly sources: ReadonlyMap<string, ts.SourceFile>
  readonly calls: ReadonlyMap<string, readonly (ts.CallExpression | ts.NewExpression)[]>
  readonly holders: ReadonlyMap<string, readonly ts.Expression[]>
  readonly methods: ReadonlyMap<string, readonly ts.SignatureDeclaration[]>
  readonly handed: ReadonlyMap<string, readonly ts.Identifier[]>
  readonly types: ReadonlyMap<string, readonly TypeDeclaration[]>
  readonly functions: ReadonlyMap<string, readonly ts.SignatureDeclaration[]>
  /** The nodes a pass takes its label at, source by source, in the order they are written. */
  readonly sites: readonly ts.Node[]
  /** What each declaration and each function's return is worth, read once. */
  readonly values: Map<ts.Node, Value[]>
  /** What the tree's objects give each property path held at run time, read once. */
  readonly held: Map<string, Value[]>
}

/** `name`'s list in `map`, made on first use. */
function listOf<T>(map: Map<string, T[]>, name: string): T[] {
  let list = map.get(name)
  if (!list) map.set(name, (list = []))
  return list
}

/** The name a call reaches: its function's, its method's, or its class's. */
function calleeName(call: ts.CallExpression | ts.NewExpression): string | undefined {
  const callee = call.expression
  if (ts.isIdentifier(callee)) return callee.text
  return ts.isPropertyAccessExpression(callee) ? callee.name.text : undefined
}

/** What gives the property named by `node` a value: `name: value`, `name` alone, `x.name = value`, a
 *  class's `name = value`. */
export function heldValue(node: ts.Node): [string, ts.Expression] | undefined {
  if (ts.isPropertyAssignment(node) && !ts.isComputedPropertyName(node.name))
    return [node.name.text, node.initializer]
  if (ts.isShorthandPropertyAssignment(node)) return [node.name.text, node.name]
  if (ts.isPropertyDeclaration(node) && node.initializer && ts.isIdentifier(node.name))
    return [node.name.text, node.initializer]
  const assigned =
    ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
  if (assigned && ts.isPropertyAccessExpression(node.left)) return [node.left.name.text, node.right]
  return undefined
}

/** The method `node` declares, by its name: a class's or an object's, a property given a function. */
function methodOf(node: ts.Node): [string, ts.SignatureDeclaration] | undefined {
  if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) return [node.name.text, node]
  if (!ts.isPropertyAssignment(node) || !ts.isIdentifier(node.name)) return undefined
  const init = node.initializer
  return ts.isArrowFunction(init) || ts.isFunctionExpression(init)
    ? [node.name.text, init]
    : undefined
}

/** The function `decl` declares, a constant bound to one included. */
export function functionOf(decl: ts.Node | undefined): ts.SignatureDeclaration | undefined {
  if (decl && ts.isFunctionLike(decl)) return decl
  const init = decl && ts.isVariableDeclaration(decl) ? decl.initializer : undefined
  return init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) ? init : undefined
}

/** What holds the function expression `fn`: the node its value lands in, through parentheses, a
 *  type assertion, a default (`raw ?? ((d) => …)`), a branch. */
export function holderOf(fn: ts.Node): ts.Node {
  let at = fn.parent
  const through = (node: ts.Node) =>
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isConditionalExpression(node) ||
    (ts.isBinaryExpression(node) && node.operatorToken.kind !== ts.SyntaxKind.EqualsToken)
  while (through(at)) at = at.parent
  return at
}

/** Whether `node` is a call of `joined` given one part (`sdk-core/src/runtime/joined.ts`): the
 *  object it makes has that part's members, so the scan reads the call as the part, as it reads
 *  through parentheses. */
export const isJoinedCall = (node: ts.Node): node is ts.CallExpression =>
  ts.isCallExpression(node) &&
  ts.isIdentifier(node.expression) &&
  node.expression.text === 'joined' &&
  node.arguments.length === 1

/** The one part a call of `joined` makes its object of (`isJoinedCall`). */
export const joinedPart = (node: ts.Node) => (isJoinedCall(node) ? node.arguments[0] : undefined)

/** The call of `joined` the expression `node` is a part of, of any number of parts
 *  (`joined({ … }, passes(…))`), where it is one. */
export function joinedOf(node: ts.Node): ts.CallExpression | undefined {
  const call = node.parent
  const joins =
    ts.isCallExpression(call) &&
    ts.isIdentifier(call.expression) &&
    call.expression.text === 'joined' &&
    call.arguments.includes(node as ts.Expression)
  return joins ? call : undefined
}

/** The name the function `fn` is called by: its own, its constant's, its property's, its class's. */
export function nameOf(fn: ts.SignatureDeclaration): string | undefined {
  if (ts.isConstructorDeclaration(fn)) return fn.parent.name?.text
  if (fn.name && ts.isIdentifier(fn.name)) return fn.name.text
  const owner = holderOf(fn)
  if (ts.isVariableDeclaration(owner) && ts.isIdentifier(owner.name)) return owner.name.text
  if (ts.isBinaryExpression(owner) && ts.isPropertyAccessExpression(owner.left))
    return owner.left.name.text
  return ts.isPropertyAssignment(owner) && ts.isIdentifier(owner.name) ? owner.name.text : undefined
}

/** Whether `fn` is a method: its calls are told by the object they are made on. */
export const isMethod = (fn: ts.SignatureDeclaration) =>
  ts.isMethodDeclaration(fn) || ts.isPropertyAssignment(holderOf(fn))

/** Whether `call` gives `fn` as many arguments as its parameters take. */
export function fits(fn: ts.SignatureDeclaration, call: ts.CallExpression | ts.NewExpression) {
  const given = call.arguments?.length ?? 0
  const needed = fn.parameters.filter(
    (p) => !p.initializer && !p.questionToken && !p.dotDotDotToken,
  )
  const rest = fn.parameters.some((p) => p.dotDotDotToken)
  return given >= needed.length && (rest || given <= fn.parameters.length)
}

/** The expressions `pick` takes from the nodes of `body` (what it returns, what it yields), its
 *  inner functions' left out. */
export function ownExpressions(
  body: ts.Node,
  pick: (node: ts.Node) => ts.Expression | undefined,
): ts.Expression[] {
  const out: ts.Expression[] = []
  const visit = (node: ts.Node) => {
    const picked = pick(node)
    if (picked) out.push(picked)
    else if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit)
  }
  visit(body)
  return out
}

/** The expressions `body` returns, its inner functions' left out. */
export const returnedExpressions = (body: ts.Node) =>
  ownExpressions(body, (node) => (ts.isReturnStatement(node) ? node.expression : undefined))

/** Whether `node` is a pass site: a call of an encoder's begin given a descriptor, a variable typed
 *  a pass descriptor and given one, an object with a render pass's attachments. */
function isSite(node: ts.Node): boolean {
  if (ts.isCallExpression(node))
    return (
      ts.isPropertyAccessExpression(node.expression) &&
      BEGIN_CALLS.has(node.expression.name.text) &&
      node.arguments.length > 0
    )
  if (ts.isVariableDeclaration(node))
    return !!node.initializer && /PassDescriptor\b/.test(node.type?.getText() ?? '')
  return (
    ts.isObjectLiteralExpression(node) &&
    node.properties.some((one) => ATTACHMENTS.includes(one.name?.getText() ?? ''))
  )
}

/** Whether `node` declares a named type: an interface, a class, an alias. */
const isTypeDeclaration = (node: ts.Node): node is TypeDeclaration =>
  ts.isInterfaceDeclaration(node) || ts.isClassDeclaration(node) || ts.isTypeAliasDeclaration(node)

/** The sources under `root` (its `.ts` files, no test nor fixture), indexed, their pass sites. */
export function readTree(root: URL): Tree {
  const sources = new Map<string, ts.SourceFile>()
  const calls = new Map<string, (ts.CallExpression | ts.NewExpression)[]>()
  const holders = new Map<string, ts.Expression[]>()
  const methods = new Map<string, ts.SignatureDeclaration[]>()
  const handed = new Map<string, ts.Identifier[]>()
  const types = new Map<string, TypeDeclaration[]>()
  const functions = new Map<string, ts.SignatureDeclaration[]>()
  const sites: ts.Node[] = []
  const visit = (node: ts.Node) => {
    const fn =
      ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)
        ? functionOf(node)
        : undefined
    const named = fn && nameOf(fn)
    if (named) listOf(functions, named).push(fn)
    if (isTypeDeclaration(node) && node.name) listOf(types, node.name.text).push(node)
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const name = calleeName(node)
      if (name) listOf(calls, name).push(node)
      for (const arg of node.arguments ?? [])
        if (ts.isIdentifier(arg)) listOf(handed, arg.text).push(arg)
    }
    const held = heldValue(node)
    if (held) listOf(holders, held[0]).push(held[1])
    const method = methodOf(node)
    if (method) listOf(methods, method[0]).push(method[1])
    if (isSite(node)) sites.push(node)
    ts.forEachChild(node, visit)
  }
  for (const path of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!path.endsWith('.ts') || /\.(test|fixture|d)\.ts$/.test(path)) continue
    const code = readFileSync(new URL(path, root), 'utf8')
    const tree = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true)
    sources.set(path, tree)
    visit(tree)
  }
  const values = new Map<ts.Node, Value[]>()
  return {
    sources,
    calls,
    holders,
    methods,
    handed,
    types,
    functions,
    sites,
    values,
    held: new Map(),
  }
}
