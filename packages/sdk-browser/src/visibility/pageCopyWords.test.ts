// A copy's words in a drawn cluster's record (`PageInfo.random`, `fade`) are named in a program's
// struct where the program reads them, and only in a program of a session that draws copies: every
// other program declares the struct a default leaves unnamed (`PAGE_INFO_STRUCT_WGSL`), its text
// naming nothing of a copy. A reader without the named struct would compile on no device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ENGINE_SHADERS } from '../gpu/core/engineShaders.fixture.ts'
import { copyShaders } from '../gpu/core/engineShaders.copies.fixture.ts'
import { PAGE_INFO, PAGE_INFO_PLAIN } from './pageInfo.ts'

const NAMED = /struct PageInfo\{[^}]*random:f32,fade:u32,\}/
const READS = /\bpage\.(?:random|fade)\b/

test('the plain record keeps the same words, its copy words unnamed', () => {
  assert.equal(PAGE_INFO_PLAIN.words, PAGE_INFO.words)
  assert.doesNotMatch(PAGE_INFO_PLAIN.wgsl, /random|fade/)
  assert.match(PAGE_INFO.wgsl, NAMED)
})

test('a program names a copy’s words where it reads them, and none of a session that draws no copy does', () => {
  const copies = new Set(Object.keys(copyShaders()))
  let readers = 0
  for (const [name, text] of Object.entries(ENGINE_SHADERS)) {
    if (READS.test(text)) {
      readers++
      assert.match(text, NAMED, `${name} reads a copy’s words`)
    } else if (!copies.has(name)) assert.doesNotMatch(text, NAMED, `${name} reads none`)
  }
  assert.ok(readers >= 4, `${readers} readers: the decode, the two masked rasters, the shade`)
})
