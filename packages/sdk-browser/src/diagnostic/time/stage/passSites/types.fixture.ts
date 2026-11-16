// The types the pass-site scan reads (`../passSites.fixture.ts`), as written, no type check: the
// annotation of a variable, a parameter or a property, a member's along a property path in the
// tree's interfaces, classes and aliases (`Pick`, `Omit` and their kind read through, an intersection
// opened, `ReturnType<typeof f>` read in what `f` returns, each part of a `joined` object it
// returns), what a call returns, the type an object literal or a method's object is declared with (a
// callback's literal by the type arguments its call writes, a part's of a `joined` object that
// object's), and the strings a union of string literals says.
import ts from 'typescript'
import {
  fits,
  functionOf,
  heldValue,
  holderOf,
  isJoinedCall,
  isMethod,
  joinedOf,
  MAX_DEPTH,
  nameOf,
  returnedExpressions,
  type Tree,
  type TypeDeclaration,
} from './program.fixture.ts'
import { resolved } from './scope.fixture.ts'

/** The type the expression `expr` is declared with, as written: its variable's, parameter's or
 *  property's (`this.x` its class's), a member's along a property path, a cast's, the class it is
 *  made of (`new C()`), what its call returns. */
export function declaredType(tree: Tree, expr: ts.Expression, depth = 0): string | undefined {
  const next = depth + 1
  if (depth > MAX_DEPTH) return undefined
  if (ts.isParenthesizedExpression(expr) || ts.isNonNullExpression(expr))
    return declaredType(tree, expr.expression, next)
  if (ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr)) return expr.type.getText()
  if (ts.isNewExpression(expr)) {
    const args = expr.typeArguments?.map((one) => one.getText()).join(', ')
    return args ? `${expr.expression.getText()}<${args}>` : expr.expression.getText()
  }
  if (ts.isCallExpression(expr)) return returnedType(tree, expr)
  // A default or a kept value (`held ??= make()`): what either side is.
  if (ts.isBinaryExpression(expr))
    return declaredType(tree, expr.right, next) ?? declaredType(tree, expr.left, next)
  if (ts.isIdentifier(expr)) {
    const decl = resolved(tree, expr)
    return decl && declarationType(tree, decl, next)
  }
  if (!ts.isPropertyAccessExpression(expr)) return undefined
  if (expr.expression.kind === ts.SyntaxKind.ThisKeyword) {
    const own = ts
      .findAncestor(expr, ts.isClassLike)
      ?.members.find((m) => m.name?.getText() === expr.name.text)
    return own && declarationType(tree, own, next)
  }
  const of = declaredType(tree, expr.expression, next)
  return of === undefined ? undefined : memberType(tree, of, expr.name.text)
}

/** The type the declaration `decl` gives its name, as written: its annotation, its property's in a
 *  typed object it is destructured from, its value's. */
function declarationType(tree: Tree, decl: ts.Node, depth: number): string | undefined {
  const type = (decl as { type?: ts.TypeNode }).type
  if (type) return type.getText()
  if (ts.isBindingElement(decl) && ts.isObjectBindingPattern(decl.parent)) {
    const whole = decl.parent.parent
    const of = ts.isBindingElement(whole)
      ? declarationType(tree, whole, depth)
      : (whole.type?.getText() ??
        (whole.initializer && declaredType(tree, whole.initializer, depth)))
    return of === undefined
      ? undefined
      : memberType(tree, of, (decl.propertyName ?? decl.name).getText())
  }
  const init =
    ts.isVariableDeclaration(decl) || ts.isPropertyDeclaration(decl) ? decl.initializer : undefined
  return init && declaredType(tree, init, depth)
}

/** The type `type` is, as written, its nullish alternatives dropped (`Hook | null`: `Hook`). */
function bare(type: string): string {
  const kept = type
    .split('|')
    .map((one) => one.trim())
    .filter((one) => one && one !== 'null' && one !== 'undefined')
  return kept.length === 1 ? kept[0]! : type.trim()
}

/** The types whose members are their first argument's. */
const PICKS = new Set(['Pick', 'Omit', 'Readonly', 'Partial', 'Required', 'NonNullable'])

/** The name of the type declaration `type` (as written) stands for: `Door`, `SessionHook | null`,
 *  `Omit<Runtime, 'services'>` (its first argument's); none for another shape. */
function namedType(type: string): string | undefined {
  const one = bare(type)
  const picked = /^([A-Za-z_$][\w$]*)<([A-Za-z_$][\w$]*)\s*(?:,.*)?>$/s.exec(one)
  if (picked && PICKS.has(picked[1]!)) return picked[2]
  return /^[A-Za-z_$][\w$]*$/.test(one) ? one : undefined
}

/** The members of the type declaration `decl`: an interface's, a class's, a type literal's (an
 *  intersection's parts too). */
function membersOf(decl: TypeDeclaration): readonly (ts.TypeElement | ts.ClassElement)[] {
  if (!ts.isTypeAliasDeclaration(decl)) return decl.members
  const parts = ts.isIntersectionTypeNode(decl.type) ? decl.type.types : [decl.type]
  return parts.flatMap((part) => (ts.isTypeLiteralNode(part) ? part.members : []))
}

/** The type of the property `name` of an object of the type `type`, as written: its member's in the
 *  tree's declaration of that type. */
export function memberType(tree: Tree, type: string, name: string): string | undefined {
  const made = /^ReturnType<typeof ([A-Za-z_$][\w$]*)>$/.exec(bare(type))
  if (made) return madeMemberType(tree, made[1]!, name)
  const named = namedType(type)
  for (const decl of (named && tree.types.get(named)) || []) {
    const opaque = ts.isTypeAliasDeclaration(decl) && !membersOf(decl).length
    if (opaque && decl.type.getText() !== type) return memberType(tree, decl.type.getText(), name)
    const one = membersOf(decl).find((m) => m.name?.getText() === name)
    if (!one) continue
    if (ts.isMethodSignature(one) || ts.isMethodDeclaration(one)) return undefined
    const written = (one as { type?: ts.TypeNode }).type
    if (written) return written.getText()
    const init = ts.isPropertyDeclaration(one) ? one.initializer : undefined
    return init && ts.isNewExpression(init) ? init.expression.getText() : undefined
  }
  return undefined
}

/** The parts the returned `expr` makes its object of, the last first (its member wins): itself, or
 *  each part of a `joined` call, of any number of parts (`joined(target, { … })`). */
const madePartsOf = (expr: ts.Expression): readonly ts.Expression[] =>
  ts.isParenthesizedExpression(expr)
    ? [expr.expression]
    : ts.isCallExpression(expr) &&
        ts.isIdentifier(expr.expression) &&
        expr.expression.text === 'joined'
      ? [...expr.arguments].reverse()
      : [expr]

/** The type of the property `name` of the objects the function `fn` (by name) returns, as written:
 *  what the value its object literal gives the property is declared with. */
function madeMemberType(tree: Tree, fn: string, name: string): string | undefined {
  for (const one of tree.functions.get(fn) ?? []) {
    const body = (one as ts.FunctionLikeDeclaration).body
    const returned = !body ? [] : ts.isBlock(body) ? returnedExpressions(body) : [body]
    for (const expr of returned)
      for (const literal of madePartsOf(expr)) {
        const given = ts.isObjectLiteralExpression(literal)
          ? literal.properties.map(heldValue).find((held) => held?.[0] === name)
          : undefined
        const type = given && declaredType(tree, given[1])
        if (type !== undefined) return type
      }
  }
  return undefined
}

/** Whether a statement of the block that is the body of `fn` returns what `is` says. */
function returnsOwn(fn: ts.Node | undefined, is: (returned?: ts.Expression) => boolean): boolean {
  const body = (fn as ts.FunctionLikeDeclaration | undefined)?.body
  return (
    !!body &&
    ts.isBlock(body) &&
    body.statements.some((one) => ts.isReturnStatement(one) && is(one.expression))
  )
}

/** The type the call `call` returns, as written: its function's return type, or its object's where
 *  its method returns `this` (`run.begin(encoder)`). */
function returnedType(tree: Tree, call: ts.CallExpression): string | undefined {
  const callee = call.expression
  const fn = ts.isIdentifier(callee) ? functionOf(resolved(tree, callee)) : undefined
  if (fn) return returnType(fn)
  if (!ts.isPropertyAccessExpression(callee)) return undefined
  const recv = declaredType(tree, callee.expression)
  // A map's value is what its type says it holds.
  const held =
    recv && callee.name.text === 'get' && /^(?:Weak)?Map<[^,<>]+,\s*(.+)>$/s.exec(bare(recv))
  if (held) return held[1]
  const method = (tree.methods.get(callee.name.text) ?? []).find(
    (one) => ts.isClassLike(one.parent) && recv === one.parent.name?.text && fits(one, call),
  )
  const self = returnsOwn(method, (returned) => returned?.kind === ts.SyntaxKind.ThisKeyword)
  return self ? recv : method?.type?.getText()
}

/** The type of the object the method `fn` belongs to, as written: its class's name, or the type an
 *  object literal is declared with — a typed variable's, a typed object's property, a function's
 *  return type, an `as` or `satisfies`. */
export function ownerOf(tree: Tree, fn: ts.SignatureDeclaration): string | undefined {
  if (ts.isClassLike(fn.parent)) return fn.parent.name?.text
  const literal = ts.isMethodDeclaration(fn) ? fn.parent : holderOf(fn).parent
  return ts.isObjectLiteralExpression(literal) ? literalType(tree, literal) : undefined
}

/** The type the object literal `node` is declared with, as written, where it says one. */
export function literalType(tree: Tree, node: ts.Expression): string | undefined {
  const at = node.parent
  if (ts.isAsExpression(at) || ts.isSatisfiesExpression(at)) return at.type.getText()
  if (ts.isParenthesizedExpression(at) || isJoinedCall(at)) return literalType(tree, at)
  if (ts.isVariableDeclaration(at)) return at.type?.getText() ?? returnedName(at)
  if (ts.isBinaryExpression(at) && at.right === node) return declaredType(tree, at.left)
  if (ts.isPropertyAssignment(at) && ts.isObjectLiteralExpression(at.parent)) {
    const of = literalType(tree, at.parent)
    return of === undefined ? undefined : memberType(tree, of, at.name.getText())
  }
  const fn = ts.isReturnStatement(at) ? ts.findAncestor(at, ts.isFunctionLike) : at
  if (!fn || !ts.isFunctionLike(fn)) return undefined
  return joinedInto(tree, fn) ?? returnType(fn) ?? calledBackType(tree, fn)
}

/** The type of the object the function `fn` makes a part of, where its one call is a part of a
 *  `joined` object (`joined({ … }, passes(…))`): that object's, whose members its own are. */
function joinedInto(tree: Tree, fn: ts.SignatureDeclaration): string | undefined {
  const name = nameOf(fn)
  const calls = (name && tree.calls.get(name)) || []
  const joins = calls.length === 1 ? joinedOf(calls[0]!) : undefined
  return joins && literalType(tree, joins)
}

/** The type the callback `fn` returns, as the call it is given to writes it: the callee's
 *  parameter it lands in typed a function that returns one of the callee's type parameters
 *  (`extend?: (resources: S) => X`), the call's type argument for it
 *  (`ensureSet<DeepResources, DeepExtra>(…)`). */
function calledBackType(tree: Tree, fn: ts.SignatureDeclaration): string | undefined {
  const call = holderOf(fn)
  if (!ts.isCallExpression(call) || !call.typeArguments || !ts.isIdentifier(call.expression))
    return undefined
  const callee = functionOf(resolved(tree, call.expression))
  const type = callee?.parameters[call.arguments.indexOf(fn as ts.Expression)]?.type
  if (!type || !ts.isFunctionTypeNode(type)) return undefined
  const at = callee!.typeParameters?.findIndex((one) => one.name.text === type.type.getText())
  return at === undefined || at < 0 ? undefined : call.typeArguments[at]?.getText()
}

/** The type of the untyped variable `decl` where its function returns it (`return timing`). */
function returnedName(decl: ts.VariableDeclaration): string | undefined {
  const fn = ts.findAncestor(decl, ts.isFunctionLike)
  const name = decl.name.getText()
  return returnsOwn(fn, (returned) => returned?.getText() === name) ? returnType(fn!) : undefined
}

/** The type the function `fn` returns, as written: its annotation, else `ReturnType<typeof fn>`. */
function returnType(fn: ts.SignatureDeclaration): string | undefined {
  if (fn.type) return fn.type.getText()
  const name = nameOf(fn)
  return name && !isMethod(fn) ? `ReturnType<typeof ${name}>` : undefined
}

/** The type `type` names, as written, its indexed accesses (`Context['passes']`) read to the
 *  member's type, its nullish alternatives dropped. */
export function typeOf(tree: Tree, type: string): string | undefined {
  const indexed = /^([A-Za-z_$][\w$]*(?:\['[\w$]+'\])*)\['([\w$]+)'\]$/.exec(bare(type))
  if (!indexed) {
    const named = namedType(type)
    const alias = named && tree.types.get(named)?.find(ts.isTypeAliasDeclaration)
    const opaque =
      alias && !ts.isTypeLiteralNode(alias.type) && !ts.isIntersectionTypeNode(alias.type)
    return opaque ? typeOf(tree, alias.type.getText()) : (named ?? bare(type))
  }
  const of = typeOf(tree, indexed[1]!)
  const member = of === undefined ? undefined : memberType(tree, of, indexed[2]!)
  return member === undefined ? undefined : typeOf(tree, member)
}

/** The strings a value of the type `type` (as written) may be, where it says them all: a union of
 *  string literals (`'sh' | 'adhoc' | 'uniform'`), an alias of one followed; none for another type. */
function literalsIn(tree: Tree, type: string, depth = 0): string[] | undefined {
  const one = bare(type)
  const named = namedType(one)
  const alias = named && tree.types.get(named)?.find(ts.isTypeAliasDeclaration)
  if (alias)
    return depth < MAX_DEPTH ? literalsIn(tree, alias.type.getText(), depth + 1) : undefined
  const parts = one.split('|').map((part) => /^\s*(['"])([^'"]*)\1\s*$/.exec(part)?.[2])
  return parts.every((part) => part !== undefined) ? (parts as string[]) : undefined
}

/** The strings the parameter `param`, read along `path`, may be, where the types as written say
 *  them all (`mode: HairEnvironmentMode`, `view.environment.mode`); none otherwise. */
export function literalsOf(
  tree: Tree,
  param: ts.ParameterDeclaration,
  path: readonly (string | number)[],
): string[] | undefined {
  let type = param.type?.getText()
  for (const key of path) {
    if (type === undefined) return undefined
    const parts = partsOf(tree, type).map((part) => memberType(tree, part, String(key)))
    type = parts.find((part) => part !== undefined)
  }
  return type === undefined ? undefined : literalsIn(tree, type)
}

/** The parts of the intersection `type` (as written), a named one's opened, itself where it is none. */
export function partsOf(tree: Tree, type: string, depth = 0): string[] {
  return bare(type)
    .split('&')
    .map((part) => part.trim())
    .flatMap((part) => {
      const alias = tree.types.get(namedType(part) ?? '')?.find(ts.isTypeAliasDeclaration)
      const opened = alias && ts.isIntersectionTypeNode(alias.type) && depth < MAX_DEPTH
      return opened ? partsOf(tree, alias.type.getText(), depth + 1) : [part]
    })
}
