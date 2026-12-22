// The modules a view's plane makes (`visWgsl.ts`, `visVoxelWgsl.ts`): the builtin clip distance on
// a device that has it, the distance tested in the fragment stage on one that has none, the plane
// read in a voxel brick's cells; a view without a plane draws with a module that holds none of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { visShader, visXrayShader } from './visWgsl.ts'
import { VIS_SHADER } from './visShader.fixture.ts'
import { visVoxelShader } from './visVoxelWgsl.ts'

test('a device that has clip distances compiles the builtin, one that has none tests the distance in the fragment stage, a view without a plane draws with a module that holds neither', () => {
  const native = visShader({ clipping: 'distance', wide: true }),
    pixel = visShader({ clipping: 'pixel', wide: true })
  assert.ok(native.includes('enable clip_distances;'))
  assert.ok(
    native.indexOf('enable clip_distances;') < native.indexOf('struct VSOut'),
    'a directive first',
  )
  assert.ok(native.includes('@builtin(clip_distances) clipDistances:array<f32,1>'))
  assert.ok(native.includes('fn vis_vs(') && native.includes('->VSOutClipped{'))
  assert.ok(native.includes('VSOutWithClip(out,planeDistance(uni.clipPlane,world.xyz))'))
  assert.ok(
    !native.includes('in.clip<0.0') && !native.includes('clip:f32'),
    'the fragment stage tests none',
  )
  assert.ok(!native.includes('VSOutClipped(') || native.includes('struct VSOutClipped'))
  assert.ok(
    pixel.includes('@location(3) clip:f32,') &&
      pixel.includes('if(in.clip<0.0){return VisCut(false,gx,gy,slope);}') &&
      !pixel.includes('clip_distances'),
  )
  // The derivatives the cutout reads come before the pixel may leave: the quad still runs.
  assert.ok(
    pixel.indexOf('dpdx(in.tc.xy)') <
      pixel.indexOf('if(in.clip<0.0){return VisCut(false,gx,gy,slope);}'),
  )
  // A device without the 64-bit word discards the pixel the cut leaves instead: its stages return an output.
  const left = visShader({ clipping: 'pixel' })
  assert.ok(left.includes('let cut=visCut(in);if(!cut.kept){return visLeft();}'))
  assert.ok(left.includes('if(!visCut(in).kept){return visLeftId();}'))
  assert.ok(
    left.indexOf('dpdx(in.tc.xy)') <
      left.indexOf('if(in.clip<0.0){return VisCut(false,gx,gy,slope);}'),
  )
  assert.ok(visXrayShader('pixel').includes('if(in.clip<0.0){discard;}'))
  assert.ok(
    !visXrayShader('distance').includes('in.clip<0.0') &&
      visXrayShader('distance').includes('enable clip_distances;'),
  )
  // The module of a view without a plane: no distance, no test, no plane read, none of the struct.
  for (const plain of [VIS_SHADER, visXrayShader()])
    for (const code of ['clip_distances', 'VSOutClipped', 'in.clip', 'out.clip', 'uni.clipPlane'])
      assert.ok(!plain.includes(code), `${code} is not in the module without a plane`)
})

test('a voxel hit behind the view’s plane is none: the plane is read in the brick’s cells, where the ray is', () => {
  const code = visVoxelShader('pixel', undefined, true)
  assert.ok(code.includes('out.plane=transpose(cells)*uni.clipPlane;'))
  assert.ok(
    code.includes('let cells=page.world*voxelCarry(page,brick)*voxelCells(page,brick);') &&
      code.includes('let m=uni.viewProj*cells;'),
    'the matrix the ray is drawn by is the one the plane is read by, the brick’s cells carried',
  )
  // The module of a view without a plane holds none of it.
  for (const text of ['uni.clipPlane', 'in.plane', 'out.plane'])
    assert.ok(!visVoxelShader().includes(text), `${text} is not in the plain voxel module`)
  const stage = code.slice(code.indexOf('@fragment')),
    cut = 'if(planeDistance(in.plane,in.start+in.dir*hit.t)<0.0){return;}'
  assert.ok(
    stage.indexOf('hit.found') < stage.indexOf(cut) &&
      stage.indexOf(cut) < stage.indexOf('visKey('),
  )
})
