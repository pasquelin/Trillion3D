// Every target of the front layer allows each way it is bound (#1679): the front pass draws its covering depth's companions, its
// flags, normals and lobes; the trace samples the flags, normals and lobes; the sampled lighting reads the lit layer's lobes by load
// as it reads the opaque surfaces' (`PHYSICAL_LOBES_TARGET`, a read-only storage texture); the trace's last pass and the pack of the
// suns' shadow write the traced radiance, which the blend reads by load (`FRONT_TRACED_LAYOUT`). Where the lobes were drawn and
// sampled alone, the lit layer's sampled lighting was refused them and the device was lost. The table of bindings is written from the
// binders' layouts; the second test finds every module that reads a front view, so that none is left out of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { frontLayerRig } from './frontDepth.fixture.ts'
import { PHYSICAL_LOBES_TARGET } from '../../materials/surface/physicalLobes.ts'
import { FRONT_TRACED_LAYOUT } from './frontLayer.ts'

installGpuGlobals()

/** The usage a binding of layout `entry` asks of its texture: a storage texture's, or a sampled one's. */
const asked = (entry: Pick<GPUBindGroupLayoutEntry, 'storageTexture' | 'texture'>) =>
  entry.storageTexture ? GPUTextureUsage.STORAGE_BINDING : GPUTextureUsage.TEXTURE_BINDING

test("each target of the front layer allows every binding of it, whatever the pass's outputs", () => {
  const { RENDER_ATTACHMENT, TEXTURE_BINDING } = GPUTextureUsage
  for (const outputs of [1, 2, 3] as const) {
    const { layer, bytes, front } = frontLayerRig()
    layer.begin(1, front, outputs, bytes)
    const textureOf = (view: GPUTextureView) => (view as unknown as { texture: GPUTexture }).texture
    const bindings: [string, GPUTextureView, number][] = [
      ['flags', layer.views.flags, RENDER_ATTACHMENT | TEXTURE_BINDING],
      ['normals', layer.views.normals, RENDER_ATTACHMENT | TEXTURE_BINDING],
      ['lobes', layer.views.lobes, RENDER_ATTACHMENT | TEXTURE_BINDING],
      ['lobes', layer.views.lobes, asked(PHYSICAL_LOBES_TARGET.layoutEntry())],
      ['traced', layer.views.traced, asked(FRONT_TRACED_LAYOUT)],
      // The depth sampled by the reflection group, the sampled lighting's marking and the suns' projection onto the layer.
      ['depth', layer.views.depth, TEXTURE_BINDING],
      // The front surface's resolved pixels, which the trace writes and reads by load.
      ['resolved', layer.views.resolved!, GPUTextureUsage.STORAGE_BINDING],
    ]
    for (const [name, view, usage] of bindings)
      assert.equal(textureOf(view).usage & usage, usage, `outputs ${outputs}: the ${name}`)
  }
})

/** Every read of a front layer's view in the engine's sources: a module and the view it names (`front.views.<name>`, or `views.<name>`
 *  where a module takes the layer's views apart), tests and fixtures aside. */
function frontViewReads() {
  const root = new URL('../../', import.meta.url)
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(
    (file) => file.endsWith('.ts') && !/\.(test|fixture)\.ts$/.test(file),
  )
  const reads = new Set<string>()
  for (const file of files) {
    const text = readFileSync(new URL(file, root), 'utf8')
    const taken = /const \{ views \} = front\b/.test(text)
    const pattern = taken ? /\b(?:front\.)?views\.(\w+)/g : /\bfront\.views\.(\w+)/g
    for (const [, name] of text.matchAll(pattern)) reads.add(`${file} ${name}`)
  }
  return [...reads].sort()
}

test('no module reads a front view the usage test above does not check: a new binder is added to it first', () => {
  // The binders the table above checks the usage of, by module and view. A module that comes to read a front view fails here until
  // its binding's usage is in the table — the table is the one list of the ways the layer's targets are bound.
  assert.deepEqual(frontViewReads(), [
    'blend/lighting.ts traced',
    'lighting/rays/view/group.ts depth',
    'modules/reflections/trace/traceGroups.ts flags',
    'modules/reflections/trace/traceGroups.ts lobes',
    'modules/reflections/trace/traceGroups.ts normals',
    'modules/reflections/trace/traceGroups.ts resolved',
    'modules/reflections/trace/traceGroups.ts traced',
    'modules/reflections/translucency/stage.ts normals',
    'modules/sampledLights/frame.ts depth',
    'modules/sampledLights/frame.ts lobes',
    'modules/sampledLights/frame.ts traced',
    'modules/sampledLights/sampledOutputs.ts depth',
    'modules/shadows/pagedShadow/frame/pagedShadowFrontShadow.ts depth',
    'modules/shadows/pagedShadow/frame/pagedShadowFrontShadow.ts flags',
    'modules/shadows/pagedShadow/frame/pagedShadowFrontShadow.ts normals',
    'modules/shadows/pagedShadow/frame/pagedShadowFrontShadow.ts traced',
  ])
})
