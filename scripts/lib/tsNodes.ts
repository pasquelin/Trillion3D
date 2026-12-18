// Readings of the TypeScript compiler's nodes the scripts' checks share.
import ts from 'typescript'

/** `node` under the parentheses, the type assertions (`as`, `satisfies`) and the non-null
 *  assertions that wrap it. */
export function skipCasts(node: ts.Expression): ts.Expression {
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isSatisfiesExpression(node)
  )
    node = node.expression
  return node
}
