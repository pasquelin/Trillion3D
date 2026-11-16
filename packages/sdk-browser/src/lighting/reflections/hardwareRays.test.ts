// Which images cast the reflections' sharp rays through the scene's triangles (`reflectionSceneRays`, `frame.ts`, over `wants`, `wanted.ts`): by
// default those the meshes' fields stage answers, where the scene holds its acceleration structures without a read — the meshes cut at run time
// always, a compiled scene's only once its file is read, none asked for —; every ray the field's march came near a surface with where the project
// asks. The program's side, which rays the scene stage lists, is `../../modules/reflections/trace/meshesNear.test.ts`'s.
import test from 'node:test'
import assert from 'node:assert/strict'
import { rayTracingTreeOf } from '../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { REFLECTION_MESH_TRACE_STORAGE_BUFFERS } from '../bounce/screen/meshStage.ts'
import { reflectionSceneRays } from './frame.ts'

const tree = rayTracingTreeOf([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2])!
const FRAME = 7
/** The scene rays the lighting made for the image (`mirrorRaysOf` hands them on). */
const rays = { frame: FRAME }
const granting = (maxStorageBuffersPerShaderStage: number) =>
  ({ limits: { maxStorageBuffersPerShaderStage } }) as unknown as GPUDevice
const device = granting(REFLECTION_MESH_TRACE_STORAGE_BUFFERS)
/** The reflections' settings: the scene traced, and the project's switch of every ray through the triangles. */
const settings = (switched = false) =>
  ({ marchesField: true, sceneTraces: true, hardwareTraces: switched }) as never

/** The main view over one root, which places a run-time primitive with its tree where `placed`, beside a compiled file `file` read or not; and
 *  how many times the file was asked for. */
function scene({ placed = true, file }: { placed?: boolean; file?: 'unread' | 'read' } = {}) {
  let asked = 0
  const view = {}
  const rt = {
    views: { active: view, main: view },
    context: {
      ...(file && { rayTracingFile: () => (asked++, new Promise(() => {})) }),
      ...(file === 'read' && { rayTracing: {} }),
    },
    layout: {
      selectionRoots: [{ mesh: 0, primitive: 0, rayTracing: placed ? tree : undefined }],
      ranksEpoch: 0,
    },
    surfaceCache: { lighting: { rays } },
    run: { frame: FRAME },
    diag: { engineDiagnostic: () => {} },
  }
  return { rt: rt as never, asked: () => asked }
}

test("a run-time mesh's sharp rays the meshes' fields answer go through its triangles, the switch off", () => {
  assert.equal(reflectionSceneRays(scene().rt, device, settings()), rays)
})

test('a compiled scene whose file is not read casts none through the triangles, and asks for none', () => {
  const unread = scene({ file: 'unread' })
  assert.equal(reflectionSceneRays(unread.rt, device, settings()), undefined)
  assert.equal(unread.asked(), 0)
})

test('a compiled scene whose file the page read casts them; a scene with neither file nor tree casts none', () => {
  assert.equal(
    reflectionSceneRays(scene({ placed: false, file: 'read' }).rt, device, settings()),
    rays,
  )
  assert.equal(reflectionSceneRays(scene({ placed: false }).rt, device, settings()), undefined)
})

test("where the meshes' fields stage does not trace the reflections, only the project's switch casts them", () => {
  const short = granting(REFLECTION_MESH_TRACE_STORAGE_BUFFERS - 1)
  assert.equal(reflectionSceneRays(scene().rt, short, settings()), undefined)
  assert.equal(reflectionSceneRays(scene().rt, short, settings(true)), rays)
})
