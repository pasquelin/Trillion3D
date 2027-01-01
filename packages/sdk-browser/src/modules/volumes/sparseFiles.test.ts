// Each volumes file a scene's caches announce is read on its own: one refused is said and takes no
// other's volumes away, and one whose cache left while it was read says nothing.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { FileVolumes, FollowedVolumes, SparseVolumesReader } from './file/sparseVolumeLoad.ts'
import type { SceneState } from './liveShadingState.ts'
import { readSparse } from './sparseFiles.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** A file of the cache `cache` that cites a volume at `node`, answered or refused by the test. */
function fileOf(cache: string, node: number) {
  let answer = () => {},
    refuse = (_: Error) => {}
  const entry = { node }
  const read = new Promise<FileVolumes>((resolve, reject) => {
    answer = () => resolve({ volumes: [entry], frame: () => cache } as unknown as FileVolumes)
    refuse = reject
  })
  const file: FollowedVolumes = { cache, read: Object.assign(() => read, { forget() {} }) }
  return { file, entry, answer: () => answer(), refuse: (error: Error) => refuse(error) }
}

/** A scene that reads the files of a reader the test writes, and what it says of them. */
function sceneReading(...first: FollowedVolumes[]) {
  let files: readonly FollowedVolumes[] = first,
    revision = 1
  const reader = { files: () => files, revision: () => revision } as SparseVolumesReader
  const said: string[] = []
  let images = 0
  const rt = {
    run: { gate: { resourcesChanged: () => void images++ } },
    diag: {
      diagnosticFailure: (code: string, error: Error) => said.push(`${code} ${error.message}`),
    },
  } as unknown as WebgpuPagesRuntime
  const scene = { closed: false, uploads: new Map(), landed: new Map() } as unknown as SceneState
  return {
    ...{ scene, said, images: () => images },
    read: () => readSparse(rt, scene, reader),
    follow(...next: FollowedVolumes[]) {
      files = next
      revision++
    },
  }
}

test('a volumes file refused is said by its folder, and the others answer', async () => {
  const smoke = fileOf('smoke/', 1),
    fire = fileOf('fire/', 2)
  const { scene, said, images, read } = sceneReading(smoke.file, fire.file)
  read()
  smoke.refuse(new Error('404'))
  fire.answer()
  await turns(2)
  assert.deepEqual(said, ['sparse-volumes-load-failed the volumes of smoke/: Error: 404'])
  assert.equal(scene.sparse?.volumeOfNode(2), fire.entry)
  assert.equal(scene.sparse?.volumeOfNode(1), undefined)
  assert.ok(images() > 0, 'the view is drawn again')
})

test('a file still read holds back none of those read', async () => {
  const slow = fileOf('slow/', 1),
    fire = fileOf('fire/', 1)
  const { scene, read } = sceneReading(slow.file, fire.file)
  read()
  fire.answer()
  await turns(2)
  assert.equal(scene.sparse?.volumeOfNode(1), fire.entry)
  slow.answer()
  await turns(2)
  assert.equal(scene.sparse?.volumeOfNode(1), slow.entry, 'the first that joined answers')
})

test('a model that leaves while its file is read says nothing, and brings nothing', async () => {
  const smoke = fileOf('smoke/', 1),
    fire = fileOf('fire/', 2)
  const { scene, said, read, follow } = sceneReading(smoke.file, fire.file)
  read()
  follow(fire.file)
  smoke.refuse(new DOMException('let go', 'AbortError'))
  await turns(2)
  read()
  fire.answer()
  await turns(2)
  assert.deepEqual(said, [])
  assert.deepEqual(scene.sparse?.volumes, [fire.entry])
})

test('a model that leaves gives its volumes back at once, one refused beside it or not', async () => {
  const smoke = fileOf('smoke/', 1),
    broken = fileOf('broken/', 2)
  const { scene, read, follow } = sceneReading(smoke.file, broken.file)
  read()
  smoke.answer()
  broken.refuse(new Error('404'))
  await turns(2)
  follow(broken.file)
  read()
  assert.deepEqual(scene.sparse?.volumes, [])
  assert.deepEqual([...scene.landed.keys()], [broken.file])
})
