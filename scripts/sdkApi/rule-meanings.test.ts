// The comment a rule entry mirrors from its meaning (`rule-comments.ts`, written by
// `rule-meanings.ts`): the meaning's first sentence, what the rule takes and its default, wrapped
// at the width, put above its entry in place of the one there — and nothing else of the source moves.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  commentAbove,
  commentEdit,
  commentLines,
  commentText,
  declaredSentences,
  defaultText,
  unpublishedOf,
  firstSentence,
  takesText,
  withComments,
} from './rule-comments.ts'
import ts from 'typescript'
import { keyedBy } from './rule-pairings.ts'
import { besideTables, declarationOf } from './rule-sources.ts'
import {
  ANY_NUMBER,
  choiceSetting,
  flagSetting,
  integerSetting,
  nonNegativeSetting,
  numberSetting,
  vectorSetting,
} from '../../packages/sdk-core/src/contracts/settingRules.ts'

test('the first sentence ends at a full stop a capital or a figure follows, never inside one', () => {
  assert.equal(firstSentence('Metres around the eye. 0 for none.'), 'Metres around the eye.')
  assert.equal(firstSentence('Whether it is on. False keeps it off.'), 'Whether it is on.')
  assert.equal(firstSentence('A factor of 0.5, e.g. half'), 'A factor of 0.5, e.g. half.')
  assert.equal(firstSentence('  Spread\n   over lines.  '), 'Spread over lines.')
})

test('a default is written as the source would: numbers and switches as they are, names quoted', () => {
  assert.equal(defaultText(0.25), '0.25')
  assert.equal(defaultText(true), 'true')
  assert.equal(defaultText('filmic'), '"filmic"')
  assert.equal(defaultText([1, 0, 0]), '[1, 0, 0]')
})

test('what a rule takes is said where its type leaves it open, and never an unbounded end', () => {
  assert.equal(takesText(flagSetting('on', true)), null)
  assert.equal(takesText(numberSetting('scale', 1, [0, 2])), 'a number from 0 to 2')
  assert.equal(takesText(numberSetting('offset', 0, ANY_NUMBER)), null)
  assert.equal(
    takesText(integerSetting('rows', 4, [1, Number.MAX_SAFE_INTEGER])),
    'a whole number of at least 1',
  )
  assert.equal(takesText(nonNegativeSetting('length', 2)), 'a finite number of at least 0')
  assert.equal(takesText(choiceSetting('mode', 'low', ['low', 'high'])), "one of 'low', 'high'")
  assert.equal(takesText(vectorSetting('at', [0, 0, 0])), 'an array of 3 finite numbers')
})

test('a comment is the sentence, the rule it takes and its default, one line where it fits', () => {
  const rule = numberSetting('scale', 1, [0, 2])
  assert.equal(
    commentText('The factor on the distance. Below one, nearer.', rule),
    'The factor on the distance. Takes a number from 0 to 2. @defaultValue 1',
  )
  assert.equal(
    commentText('Ends a */ comment.', flagSetting('on', false)),
    'Ends a *\\/ comment. @defaultValue false',
  )
  assert.deepEqual(commentLines('Short. @defaultValue 1', '    '), [
    '    /** Short. @defaultValue 1 */',
  ])
  const words = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ')
  const lines = commentLines(words, '    ')
  assert.ok(lines.length > 1)
  assert.ok(
    lines.every((line) => line.length <= 100),
    lines.join('\n'),
  )
  assert.match(lines[0]!, /^ {4}\/\*\* word0 /)
  assert.ok(lines.slice(1).every((line) => line.startsWith('     *  ')))
  assert.ok(lines.at(-1)!.endsWith(' */'))
  assert.equal(
    lines
      .join(' ')
      .replace(/\/\*\*|\*\/|\s\*\s/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .join(' '),
    words,
  )
})

test('the comment above an entry is replaced, one is put above a bare entry, and on a shared line', () => {
  const text = "rulesOf({\n  /** Old. */\n  a: flag('a', true),\n  b: flag('b', true),\n})\n"
  const a = text.indexOf('  a:') + 2,
    b = text.indexOf('  b:') + 2
  assert.deepEqual(commentAbove(text, text.indexOf('  a:')), [
    text.indexOf('  /**'),
    text.indexOf('  a:'),
  ])
  assert.equal(commentAbove(text, text.indexOf('  b:')), null)
  assert.equal(
    withComments(text, [commentEdit(text, a, 'New.'), commentEdit(text, b, 'Other.')]),
    "rulesOf({\n  /** New. */\n  a: flag('a', true),\n  /** Other. */\n  b: flag('b', true),\n})\n",
  )
  const inline = "rulesOf({ a: flag('a', true) })\n"
  assert.equal(
    withComments(inline, [commentEdit(inline, inline.indexOf('a:'), 'New.')]),
    "rulesOf({ \n  /** New. */\n  a: flag('a', true) })\n",
  )
  // A comment that is no block of its own above the entry is left where it is.
  const line = "rulesOf({\n  // Why.\n  a: flag('a', true),\n})\n"
  assert.equal(commentAbove(line, line.indexOf('  a:')), null)
})

test('a rule published as a field takes the sentence of its declaration, its own file first', () => {
  const option = { at: 'a/options.ts:30', description: 'Metres around the camera.' }
  const handle = { at: 'a/world.ts:145', description: 'The range of the running world.' }
  const empty = { at: 'a/other.ts:9', description: '' }
  assert.deepEqual(declaredSentences([handle, option], 'a/options.ts'), [option.description])
  assert.deepEqual(declaredSentences([empty, handle], 'a/options.ts'), [handle.description])
  assert.deepEqual(declaredSentences([handle, option], 'a/elsewhere.ts'), [
    handle.description,
    option.description,
  ])
  assert.deepEqual(declaredSentences([empty], 'a/other.ts'), [])
  assert.deepEqual(declaredSentences([handle, { ...handle, at: 'b.ts:1' }], 'c.ts'), [
    handle.description,
  ])
})

test('the declaration of a published field and of a member of its set of numbers is found', () => {
  assert.match(
    declarationOf('Bloom', ['intensity'])!,
    /^packages\/sdk-core\/src\/world\/effect\/bloom\.ts:\d+$/,
  )
  assert.match(
    declarationOf('WorldPhysicsOptions', ['budget', 'bodies'])!,
    /^packages\/sdk-core\/src\/physics\/options\.ts:\d+$/,
  )
  assert.equal(declarationOf('Bloom', ['noSuchField']), null)
})

test("a meanings table typed by its rules' keys names its table, read only or partial", () => {
  const typeOf = (text: string) => {
    const source = ts.createSourceFile('m.ts', `const M: ${text} = {}`, ts.ScriptTarget.ESNext)
    const statement = source.statements[0] as ts.VariableStatement
    return keyedBy(statement.declarationList.declarations[0]!.type)?.text ?? null
  }
  assert.equal(typeOf('Record<keyof typeof SHAPE_RULES, string>'), 'SHAPE_RULES')
  assert.equal(typeOf('Readonly<Record<keyof typeof SHAPE_RULES, string>>'), 'SHAPE_RULES')
  assert.equal(typeOf('Readonly<Partial<Record<keyof typeof SHAPE_RULES, string>>>'), 'SHAPE_RULES')
  assert.equal(typeOf('Readonly<Record<keyof SceneFog, string>>'), null)
  assert.equal(typeOf('Readonly<Record<keyof typeof SHAPE_RULES, number>>'), null)
  assert.equal(typeOf('Readonly<Record<ShapeField, string>>'), null)
})

test('a table written beside its options interface takes the sentences of its members', () => {
  const beside = [...besideTables.values()].filter(({ at }) =>
    at.startsWith('packages/sdk-core/src/contracts/streamingSourceOptions.ts:'),
  )
  assert.ok(beside.length >= 7, `${beside.length} members`)
  assert.ok(beside.some(({ description }) => /^Its radius in metres/.test(description)))
  // The options interface is the one whose members are optional: a scene's height fog, never the
  // fog resolved, every field set, which names the same fields.
  const fog = [...besideTables.values()].filter(({ at }) =>
    at.startsWith('packages/sdk-core/src/scene/core/fogHeight.ts:'),
  )
  const owners = new Set(fog.map(({ node }) => (node.parent as ts.InterfaceDeclaration).name.text))
  assert.deepEqual([...owners].sort(), [
    'SceneFogDirectional',
    'SceneHeightFog',
    'SceneSkyLightScattering',
  ])
})

test('a table says why the kit publishes some of its rules, or none of them, in an @unpublished tag', () => {
  assert.deepEqual(unpublishedOf('a, b: published as one pair, `ab`.'), {
    fields: ['a', 'b'],
    reason: 'published as one pair, `ab`.',
  })
  assert.deepEqual(unpublishedOf('  name:\n   a label, no setting.'), {
    fields: ['name'],
    reason: 'a label, no setting.',
  })
  assert.deepEqual(unpublishedOf('Every rule here is read by the host alone: none is a setting.'), {
    fields: null,
    reason: 'Every rule here is read by the host alone: none is a setting.',
  })
})
