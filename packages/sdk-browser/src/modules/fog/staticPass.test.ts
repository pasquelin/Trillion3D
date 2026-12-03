// The fog's static term lets its groups go in an image that encodes none: the lightmap the baked
// light module's stop retired — its record holding the file's bytes — is no longer named by them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createProgramGroups } from '../../gpu/bind/programGroups.ts'
import { forgetStatic } from './staticPass.ts'

test('an image with no static term lets go of the lightmap its groups named', () => {
  const groups = { static: createProgramGroups() }
  const { identity } = groups.static
  const lightmap = {}
  identity.next[8] = lightmap
  assert.equal(identity.moved(), true, 'named as the term is encoded')
  groups.static.groups[identity.slot] = {} as GPUBindGroup
  forgetStatic(groups)
  assert.deepEqual([identity.next.length, groups.static.groups.length], [0, 0])
  identity.next[8] = lightmap
  assert.equal(identity.moved(), true, 'held no more: named again, it is new')
})

test('groups that name nothing are left as they are', () => {
  const groups = { static: createProgramGroups() }
  const group = {} as GPUBindGroup
  groups.static.groups[0] = group
  forgetStatic(groups)
  assert.equal(groups.static.groups[0], group)
})
