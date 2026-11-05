// The regions a clipmap composites again are those of the placements' boxes that reach it, in the order they were named.
import test from 'node:test'
import assert from 'node:assert/strict'
import { reachingRegions } from './regionBounds.ts'

const CLIPMAP = [-10, -10, -10, 10, 10, 10]

test('a box reaches a clipmap within the influence, exact edge left out, each as its own region', () => {
  const near = [11, 0, 0, 13, 2, 4]
  const far = [100, 0, 0, 101, 1, 1]
  const edge = [12, 0, 0, 14, 1, 1]
  assert.deepEqual(reachingRegions([...near, ...far, ...edge, ...near], CLIPMAP, 2), [
    { center: [12, 1, 2], extent: [1, 1, 2], expand: true },
    { center: [12, 1, 2], extent: [1, 1, 2], expand: true },
  ])
})

test('the distance is taken on every axis at once, each region told apart by its own six numbers', () => {
  const corner = [11, 11, 11, 12, 12, 12]
  assert.deepEqual(reachingRegions(corner, CLIPMAP, Math.sqrt(3)), [], 'just out')
  const regions = reachingRegions([...corner, 0, 0, 0, 2, 4, 6], CLIPMAP, Math.sqrt(3) + 0.001)
  assert.deepEqual(regions, [
    { center: [11.5, 11.5, 11.5], extent: [0.5, 0.5, 0.5], expand: true },
    { center: [1, 2, 3], extent: [1, 2, 3], expand: true },
  ])
})

test('no box names no region', () => {
  assert.deepEqual(reachingRegions([], CLIPMAP, 5), [])
})
