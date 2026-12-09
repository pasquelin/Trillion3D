// The names a word a form draws takes, read from the type its declaration writes, in the order it
// writes them (`object-fields.ts`): a union of string literals, through the aliases and constants
// it names. And where a published type is declared: the name of its class, interface or alias.
import ts from 'typescript'

/** The name of the class, interface or type alias `name` declared in `source`, the first met;
 *  `undefined` where none is. */
export function declaredName(source: ts.Node, name: string): ts.Identifier | undefined {
  let found: ts.Identifier | undefined
  const visit = (node: ts.Node) => {
    const declares =
      ts.isClassDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node)
    if (declares && node.name?.text === name) found = node.name
    else if (!found) ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

/** The names a word declared of type `node` takes, in the order its declaration writes them: a
 *  union of string literals, through the aliases it names and a constant's members
 *  (`(typeof LIST)[number]`, `(typeof TABLE)[keyof typeof TABLE]`) and keys (`keyof typeof
 *  TABLE`); `undefined` where it is none of those. `null` and `undefined` name
 *  none. The type checker's own order of a union is the order it met its members in, which
 *  differs between two readings. */
export function namesOf(checker: ts.TypeChecker, node: ts.TypeNode): string[] | undefined {
  if (ts.isParenthesizedTypeNode(node)) return namesOf(checker, node.type)
  if (node.kind === ts.SyntaxKind.UndefinedKeyword) return []
  if (ts.isLiteralTypeNode(node))
    return ts.isStringLiteral(node.literal)
      ? [node.literal.text]
      : node.literal.kind === ts.SyntaxKind.NullKeyword
        ? []
        : undefined
  if (ts.isUnionTypeNode(node)) {
    const parts = node.types.map((part) => namesOf(checker, part))
    return parts.every((part) => part !== undefined) ? parts.flat() : undefined
  }
  if (ts.isTypeOperatorNode(node) && node.operator === ts.SyntaxKind.KeyOfKeyword)
    return checker
      .getTypeAtLocation(node.type)
      .getProperties()
      .map(({ name }) => name)
  if (ts.isIndexedAccessTypeNode(node)) {
    const held = checker.getTypeAtLocation(node.objectType)
    const members = checker.isTupleType(held)
      ? checker.getTypeArguments(held as ts.TypeReference)
      : held.getProperties().map((member) => checker.getTypeOfSymbol(member))
    const names = members.flatMap((t) => (t.isStringLiteral() ? [t.value] : []))
    return names.length === members.length ? [...new Set(names)] : undefined
  }
  if (!ts.isTypeReferenceNode(node)) return undefined
  let symbol = checker.getSymbolAtLocation(node.typeName)
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
  const alias = symbol?.declarations?.find(ts.isTypeAliasDeclaration)
  return alias ? namesOf(checker, alias.type) : undefined
}
