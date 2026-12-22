// Runs whole WGSL functions — vectors, swizzles, matrices, loops — in JavaScript, where
// `shaderFunctions` (`shaderRule.fixture.ts`) takes scalar ones. The shipped text is parsed, not
// matched: an edit of the shader is what the test runs.
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { reachedFunctions } from './shaderRule.fixture.ts'
import { builtins } from './shaderRunBuiltins.fixture.ts'
import { structMakers, structZero } from './shaderRunStructs.fixture.ts'
import { Translator } from './shaderRunTranslator.fixture.ts'
import { tokens } from './shaderRunTokens.fixture.ts'
import { programTypes } from './shaderRunProgramTypes.fixture.ts'
import { gatherOver } from './shaderRunGather.fixture.ts'
import { type WgslSource, wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'

const NAMED =
  /^(const|var<private>|override(?= \w+:\w+=(?:true|false|\d+u?);)) (\w+)(?::[\w<>]+)?=([^;]+);/gm

/** Each program's compiled run, by its text, the functions asked and the scope's names: a test that
 *  runs a program again — a fake device's every dispatch — calls it with its new scope values. */
const compiled = new Map<
  string,
  { run: (...values: unknown[]) => unknown; zero: unknown; makers: object }
>()

/** A generator function's constructor: what a scope's function that may wait is made by. */
const Generator = Object.getPrototypeOf(function* () {}).constructor as FunctionConstructor

/** The names of `scope` bound to a function that may wait: one written `function*`. */
const waitsOf = (scope: object) =>
  Object.entries(scope).flatMap(([name, value]) => (value instanceof Generator ? [name] : []))

/** The names `waits` and every function of `functions`, each its name and its text, that calls one,
 *  through any other. */
function waitingFunctions(waits: readonly string[], functions: readonly (readonly string[])[]) {
  const waiting = new Set(waits)
  for (let size = 0; size < waiting.size;) {
    size = waiting.size
    const calls = new RegExp(`\\b(?:${[...waiting].join('|')})\\(`)
    for (const [name, text] of functions)
      if (calls.test(text.slice(text.indexOf(')')))) waiting.add(name)
  }
  return waiting
}

/** `values` with no zero signed: the sign of a zero a run answers is the device's own — WGSL's
 *  negation of 0.0 is −0.0, which an implementation may drop —, so a test compares none. */
export const unsignedZeros = (values: readonly number[]) => values.map((value) => value + 0)

/** The functions `names` of a shipped WGSL text, run in JavaScript: vectors as arrays, matrices
 *  as `Mat`, arithmetic by component, scalars broadcast, built-ins by `shaderRunBuiltins.fixture`,
 *  a structure's constructor by its declaration, bindings by `scope`, constants by it or the text
 *  — an override at its literal default, a private variable at its initial value. A scope's
 *  function written `function*` may wait: each function that reaches it is a generator too, whose
 *  caller drives it from one `yield` to the next (`inLockstep`, `rejectionNetwork.fixture.ts`). */
export function shaderRun<T>(input: WgslSource, names: string[], scope: object): T {
  const source = wgslSource(input)
  const waits = waitsOf(scope)
  const key = `${names.join(',')}\n${Object.keys(scope).join(',')}\n${waits.join(',')}\n${source}`
  let held = compiled.get(key)
  if (!held) {
    const zero = structZero(source),
      makers = structMakers(source),
      types = programTypes(source)
    const all: Record<string, unknown> = {
      ...builtins,
      ...makers,
      $zero: zero,
      textureGather: gatherOver(scope),
      ...scope,
    }
    const text = reachedFunctions(source, names, all).replace(/bitcast<(\w+)>/g, 'bitcast_$1')
    const functions = [...text.matchAll(/(?:@\w+(?:\([^)]*\))?\s*)*fn (\w+)\(/g)].map(
      (header, i, all) => [header[1], text.slice(header.index, all[i + 1]?.index)] as const,
    )
    const waiting = waits.length ? waitingFunctions(waits, functions) : undefined
    const js = functions
      .map(([, written]) => new Translator(tokens(written), types, waiting).functionText())
      .join('\n')
    // A private variable with an initial value is a variable the functions may write, its own. A
    // constant is taken where the functions name it or a constant taken names it (`const LV_LOBE_L0 = PI`),
    // after the constants it names: WGSL's module scope holds in any order — a fragment's constant may
    // name one its program declares below it (`SP_TILE_SIDE` of `SP_GROUP`) —, JavaScript's `const`
    // is read only once written. The text's order where none names another.
    const listed = [...source.matchAll(NAMED)].filter(([, , name]) => !(name in all))
    const declared: typeof listed = []
    while (listed.length) {
      const at = listed.findIndex(([, , name, by]) =>
        listed.every(([, , other]) => other === name || !new RegExp(`\\b${other}\\b`).test(by)),
      )
      appendAll(declared, listed.splice(Math.max(at, 0), 1))
    }
    const named = (name: string, by: string) => new RegExp(`\\b${name}\\b`).test(by)
    const taken = new Set<string>()
    const wanted = (name: string) =>
      named(name, text) || declared.some(([, , other, by]) => taken.has(other) && named(name, by))
    for (let grew = true; grew;) {
      grew = false
      for (const [, , name] of declared)
        if (!taken.has(name) && wanted(name)) {
          taken.add(name)
          grew = true
        }
    }
    const constants = declared
      .filter(([, , name]) => taken.has(name))
      .map(
        ([, kind, name, value]) =>
          `${kind === 'var<private>' ? 'let' : 'const'} ${name}=${new Translator(tokens(value), types).expression().js};`,
      )
    const body = `${constants.join('')}${js};return {${names}};`
    held = {
      run: new Function(...Object.keys(all), body) as (...values: unknown[]) => unknown,
      zero,
      makers,
    }
    compiled.set(key, held)
  }
  // The same names in the same order as the compile's: `textureGather` on this scope's reads.
  const all: Record<string, unknown> = {
    ...builtins,
    ...held.makers,
    $zero: held.zero,
    textureGather: gatherOver(scope),
    ...scope,
  }
  return held.run(...Object.values(all)) as T
}
