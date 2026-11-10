// A list spread into the arguments of a call that takes any number of them: every item becomes one
// argument on the stack, and past about 100,000 V8 throws "Maximum call stack size exceeded" — the
// global distance field stopped the forest of 96,000 trees so (#1286). Each is one AST selector of
// `no-restricted-syntax` (`eslint.config.ts`), refused in every file, its message naming the walk to
// call instead (`packages/math/src/sequence/lists.ts`). A spread into a call that takes a fixed
// count is left alone: TypeScript accepts only a tuple there, its length written in its type.
// `scripts/lint/lint-spread.test.ts` plants each form and lints it through the config.

/** The calls that take a list of any length as their arguments: an array's growth, the extremes,
 *  a string or a typed array made of items, a node's children. */
const SINKS =
  'push|unshift|splice|concat|max|min|fromCharCode|fromCodePoint|of|add|remove|append|prepend|replaceChildren'
const SINK = `/^(${SINKS})$/`

const message =
  'A spread into a call of any number of arguments overflows the stack past ~100,000 items: ' +
  '`appendAll`, `spliceAll`, `maxOf`, `minOf` (`packages/math/src/sequence/lists.ts`), a loop, or a ' +
  'typed array made `from` an array.'

/** The `no-restricted-syntax` entries of the spreads into a call. */
export const UNBOUNDED_SPREADS = [
  {
    selector: `CallExpression[callee.type='MemberExpression'][callee.property.name=${SINK}] > SpreadElement.arguments`,
    message,
  },
  {
    // `(far ? Math.max : Math.min)(...values)`: the callee chosen, the spread the same.
    selector: `CallExpression[callee.type=/^(ConditionalExpression|LogicalExpression)$/] > SpreadElement.arguments`,
    message,
  },
  {
    selector: `CallExpression[callee.property.name='apply'][callee.object.type='MemberExpression'][callee.object.property.name=${SINK}]`,
    message,
  },
  {
    selector: `CallExpression[callee.object.name='Reflect'][callee.property.name='apply'][arguments.0.type='MemberExpression'][arguments.0.property.name=${SINK}]`,
    message,
  },
  { selector: `NewExpression[callee.name='Array'] > SpreadElement.arguments`, message },
]
