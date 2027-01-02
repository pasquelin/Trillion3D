import test from 'node:test'
import assert from 'node:assert/strict'
import { pagedShadowLayout } from '../layout.ts'
import { clipmapVirtualSpaceWgsl } from './clipmapVirtual.ts'

const code = clipmapVirtualSpaceWgsl(pagedShadowLayout({ fullMapCapacity: 0, coverMode: 'none' }))

test('the view reads the maps’ records, draws two fragment stages, fits the zoom to the allocated pages and mixes the level into the colour', () => {
  // the view reads the maps’ records, the page table and the allocated rects, and draws two fragment stages
  {
    for (const name of [
      'pagedShadowProjectionData',
      'pagedShadowMappedRects',
      'pagedShadowPageTableLoad',
    ])
      assert.match(code, new RegExp(name))
    assert.match(code, /fn fsClipmapDesaturate\(/)
    assert.match(code, /fn fsClipmapVirtualSpace\(/)
    assert.doesNotMatch(code.slice(code.indexOf('struct ClipmapView')), /`/)
  }
  // the zoom fits the finest level’s allocated pages, widened by the coarser levels’ rects, and the colour mixes the level three parts in four
  {
    assert.match(code, /bounds\.x<=bounds\.z&&bounds\.y<=bounds\.w/)
    assert.match(code, /zoom=max\(zoom,fit\/f32\(1u<<u32\(deepest-i\)\)\)/)
    assert.match(code, /,0\.75\)/)
  }
})
