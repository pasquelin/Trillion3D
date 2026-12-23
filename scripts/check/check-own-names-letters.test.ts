import test from 'node:test'
import assert from 'node:assert/strict'
import { found, termsOf } from './check-own-names.fixture.ts'

test('a word is made of the letters of any script with case, a letter without case parts words', () => {
  // Cut at their accent, `reçue` and `conçue` read `ue`, the initials of a product.
  assert.deepEqual(found('reçue, conçue, Blumentöpfe, nửa, größe, ŞEKİL'), [])
  // An accent written apart (`c` and U+0327) is its letter's.
  assert.deepEqual(found('rec\u0327ue'), [])
  assert.deepEqual(termsOf('Unity가 وUnity Unityの'), ['Unity', 'Unity', 'Unity'])
  // Glued to a letter with case, a word is in a name of code; to a letter without case, it is not.
  assert.deepEqual(termsOf('lumenÖl heterogeneousÖl'), ['Lumen', 'heterogeneous'])
  assert.deepEqual(found('lumen가 heterogeneous가'), [])
  assert.deepEqual(found('worldStaticé éworldStatic ÉWORLD_STATIC'), [])
  assert.deepEqual(termsOf('worldStatic가 WORLD_STATICé'), ['worldStatic', 'worldStatic'])
  // ASCII text reads as it always did.
  assert.deepEqual(termsOf('Unreal UE5 ue5Build lumenScene'), ['Unreal', 'UE', 'UE', 'Lumen'])
  assert.deepEqual(found('a queue, a true value, a lumen'), [])
})

test('a letter written with an accent apart glues a name as the same letter written whole', () => {
  const MARK = '\u0301'
  // Glued to a letter that carries a mark, a word is in a name of code.
  assert.deepEqual(termsOf('e' + MARK + 'Heterogeneous'), ['heterogeneous'])
  // The same word glued to nothing is not.
  assert.deepEqual(termsOf('Heterogeneous'), [])
  // A mark with no letter under it glues nothing.
  assert.deepEqual(termsOf(' ' + MARK + 'Heterogeneous'), [])
  assert.deepEqual(termsOf('worldStatic'), ['worldStatic'])
  // A mark after the name: the name goes on.
  assert.deepEqual(termsOf('worldStatic' + MARK), [])
  // A letter with a mark before the name: the name started earlier.
  assert.deepEqual(termsOf('e' + MARK + 'worldStatic'), [])
  // The constant is reported under the camel name.
  assert.deepEqual(termsOf('WORLD_STATIC'), ['worldStatic'])
  // A mark after the constant: the constant goes on.
  assert.deepEqual(termsOf('WORLD_STATIC' + MARK), [])
  // A capital with a mark before the constant: the constant started earlier.
  assert.deepEqual(termsOf('E' + MARK + 'WORLD_STATIC'), [])
  // A capital that carries a mark opens the next word: the capital before it is no initials.
  assert.deepEqual(termsOf('UE' + MARK + 'tat'), [])
})

test('the letters of a digest spell nothing, the same letters beside one do', () => {
  assert.deepEqual(termsOf('"pipelines": "boUE5sny6a8A 314"'), [])
  assert.notDeepEqual(termsOf('"boUE5sny6a8A 314", "UE5"'), [])
  assert.notDeepEqual(termsOf('"pipelines": "boUE5sny6a8A"'), [])
})
