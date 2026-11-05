import test from 'node:test'
import assert from 'node:assert/strict'
import { absoluteAddresses } from './absolutePrimitive.ts'

const BASES = [
  'http://site.test/a/b/',
  'http://site.test/a/b/manifest.json',
  'http://site.test/a/b/?v=1#top',
  'https://site.test:8080/',
  'http://site.test',
  'file:///a/b/',
]
const URLS = [
  'page.bin',
  'objects/0a1b.bin',
  '../../objects/0a1b.bin',
  './objects/0a1b.bin',
  'a/../b/./c.bin',
  '/rooted/page.bin',
  '//other.test/page.bin',
  '//other.test',
  '//page.bin',
  '///page.bin',
  'http://other.test/page.bin',
  'http://other.test',
  'http://other.test/',
  'https://other.test/x/../page.bin',
  'data:application/octet-stream,abc',
  'blob:http://site.test/0a1b',
  'page.bin?v=2',
  'page.bin#part',
  'a?b=c/page.bin',
  'a#b/page.bin',
  'a?b\\c/page.bin',
  'a#b c/page.bin',
  '.',
  '..',
  'x/.',
  'x/..',
  '',
  'a b/page c.bin',
  'a%20b/page%20c.bin',
  'é/é.bin',
  'a\\b\\c.bin',
  'a\\b/c.bin',
  ' page.bin',
  'page.bin ',
  'a\tb/c.bin',
]

test('an address made by folders is the one the URL parser writes, whatever the address and the base', () => {
  for (const base of BASES) {
    const at = absoluteAddresses(base)
    // Twice: the second reads the folder held.
    for (const url of [...URLS, ...URLS])
      assert.equal(at(url), new URL(url, base).href, `${JSON.stringify(url)} against ${base}`)
  }
})
