// The body shadows' light directions keep one group of the lightmap a view reads: a lightmap the
// baked light module's stop retired is let go by the next image that derives them, its record — and
// the file's bytes it holds — no longer named by the view.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { BakedLightVolumeGpu } from '../../bakedLight/engine.ts'
import { letGoUnusedReads, lightmapGroupOf } from './frame.ts'
import { createCapsuleGroups, type CapsuleView } from './view.ts'

/** A device that makes a group of its descriptor's label, counting them. */
function labelledDevice() {
  const made: string[] = []
  const device = {
    createBindGroup: ({ label }: GPUBindGroupDescriptor) => (made.push(label!), { label }),
  } as unknown as GPUDevice
  return { device, made }
}

const LAYOUT = {} as GPUBindGroupLayout
const PROGRAMS = { noLightmapLayout: {} as GPUBindGroupLayout }

/** Whether a group `view` keeps was made over `lightmap`. */
const names = (view: CapsuleView, lightmap: object) =>
  Object.values(view.groups)
    .flat()
    .some((kept) => kept.over.includes(lightmap))

/** A view whose group was made over a lightmap, on a device that lists the groups it makes. */
function readingLightmap() {
  const view = { groups: createCapsuleGroups() } as unknown as CapsuleView
  const { device, made } = labelledDevice()
  const lightmap = { entries: () => [] } as unknown as BakedLightVolumeGpu
  const first = lightmapGroupOf(view, device, LAYOUT, PROGRAMS, lightmap)
  return { view, device, made, lightmap, first }
}

test('the lightmap a view stops reading is let go by the next image; the same one keeps its group', () => {
  const { view, device, made, lightmap, first } = readingLightmap()
  assert.equal(lightmapGroupOf(view, device, LAYOUT, PROGRAMS, lightmap), first, 'kept')
  assert.ok(names(view, lightmap), 'the lightmap read is named')
  lightmapGroupOf(view, device, LAYOUT, PROGRAMS, undefined)
  assert.equal(names(view, lightmap), false, 'the retired lightmap held no more')
  assert.deepEqual(
    view.groups.lightmap.over,
    [undefined],
    'one group of the lightmap, over none now, none kept beside it',
  )
  assert.deepEqual(made, [
    'Trillion3D body shadows lightmap',
    'Trillion3D body shadows no lightmap',
  ])
})

test('a lightmap group no pass of the image bound is let go at its end; one bound stays', () => {
  const { view, made, lightmap, first } = readingLightmap()
  letGoUnusedReads(view)
  assert.equal(view.groups.lightmap.group, first, 'bound this image: kept')
  // The baked light stopped: the next image derives no direction from it.
  letGoUnusedReads(view)
  assert.deepEqual(
    [names(view, lightmap), view.groups.lightmap.group],
    [false, undefined],
    'unbound: let go with the lightmap it named',
  )
  assert.equal(made.length, 1)
})
