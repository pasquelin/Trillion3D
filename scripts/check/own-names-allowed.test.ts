import test from 'node:test'
import assert from 'node:assert/strict'
import { ownNameHits, pathHits } from './check-own-names.ts'
import { allow } from './own-names-allowed.ts'

test('an allowed line passes, the rest of its file is counted, and an idle entry is reported', () => {
  const guard = 'packages/x/programs.test.ts'
  const text = 'assert.doesNotMatch(text, /Unreal|Epic|Lumen|Nanite|Substrate/)\n// as Unreal does'
  const guarded = { file: guard, line: /unreal\|epic/i }
  const idle = { file: 'packages/x/gone.test.ts', line: /unreal\|epic/i }
  const { kept, unused } = allow(ownNameHits(guard, text), [guarded, idle])
  assert.deepEqual(
    kept.map((hit) => [hit.line, hit.term]),
    [[2, 'Unreal']],
  )
  assert.deepEqual(unused, [idle])
})

test('a prefix entry allows every path under it, a path hit included, and its idle one is reported', () => {
  const text = '// a Unity scene, as Unreal does'
  const hits = [
    ...ownNameHits('driver/unity/a.rs', text),
    ...ownNameHits('driver/other.rs', text),
    ...pathHits(['driver/Unity-things/a.rs']),
  ]
  const under = { under: 'driver/unity', terms: ['Unity'] }
  const folder = { under: 'driver/Unity', terms: ['Unity'] }
  const idle = { under: 'nowhere/' }
  const { kept, unused } = allow(hits, [under, folder, idle])
  assert.deepEqual(
    kept.map((hit) => [hit.file, hit.term]),
    [
      ['driver/unity/a.rs', 'Unreal'],
      ['driver/other.rs', 'Unity'],
      ['driver/other.rs', 'Unreal'],
    ],
  )
  assert.deepEqual(unused, [idle])
})

test('an entry with terms allows those terms and no other, one without allows every term', () => {
  const hits = ownNameHits('a.ts', 'unityScene(); // as Unreal does, with three.js')
  assert.deepEqual(
    hits.map((hit) => hit.term),
    ['Unity', 'Unreal', 'three.js'],
  )
  const some = { file: 'a.ts', terms: ['Unity', 'three.js'] }
  const missing = { file: 'a.ts', terms: ['Godot'] }
  const partial = allow(hits, [some, missing])
  assert.deepEqual(
    partial.kept.map((hit) => hit.term),
    ['Unreal'],
  )
  assert.deepEqual(partial.unused, [missing])
  const all = { file: 'a.ts' }
  assert.deepEqual(allow(hits, [all]), { kept: [], unused: [] })
})
