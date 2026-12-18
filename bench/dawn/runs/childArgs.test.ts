import assert from 'node:assert/strict'
import { test } from 'node:test'
import { childArgs, withEngine, withoutOption } from './childArgs.ts'

// What a child of the run takes of the parent's arguments: the run's own options, none the parent decides.
for (const [name, args, kept] of [
  [
    'a child keeps the run’s own options and drops what the parent decides',
    [
      'a-page',
      '--scenario',
      'world',
      '--dissect',
      'pagedShadow.projection',
      '--profile',
      'mobile',
      '--features-off',
      'subgroups',
      '--dirty',
      '--engine',
      'x',
      '--switch',
      'a=1',
      '--scale=page',
      '--repeat',
      '3',
    ],
    [
      '--profile',
      'mobile',
      '--features-off',
      'subgroups',
      '--dirty',
      '--switch',
      'a=1',
      '--scale=page',
    ],
  ],
  [
    'an A/B’s two checkouts are no options of a child',
    ['page', '--ab', 'A', 'B', '--rounds', '4', '--warm', '40'],
    ['--warm', '40'],
  ],
  [
    'the flag that takes no image is carried without eating the next token',
    ['page', '--no-capture', '--warm', '40'],
    ['--no-capture', '--warm', '40'],
  ],
  [
    'the A/B images flag is the parent’s: no child takes it',
    ['page', '--ab', 'A', 'B', '--ab-images', '--warm', '40'],
    ['--warm', '40'],
  ],
] as const)
  test(name, () => assert.deepEqual(childArgs([...args]), kept))

test('a run’s plays read the engine it resolved, in place of what --engine named', () => {
  assert.deepEqual(withEngine(['page', '--engine', 'HEAD~2', '--repeat', '3'], '/x/export'), [
    'page',
    '--repeat',
    '3',
    '--engine',
    '/x/export',
  ])
  assert.deepEqual(withEngine(['page', '--engine=HEAD', '--dirty'], '/x'), [
    'page',
    '--dirty',
    '--engine',
    '/x',
  ])
  assert.deepEqual(withEngine(['page'], '/repo'), ['page', '--engine', '/repo'])
})

test('an option taken out goes with its value, or alone in its = form; one that only begins alike stays', () => {
  assert.deepEqual(
    withoutOption(['page', '--scale', '0.5', '--warm', '40', '--scale=page', '--scaled'], 'scale'),
    ['page', '--warm', '40', '--scaled'],
  )
})
