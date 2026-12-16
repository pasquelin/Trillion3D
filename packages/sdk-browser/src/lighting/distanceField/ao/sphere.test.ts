// The bounding sphere the occlusion's scatter and the meshes' trace draw (`boundingSphere`, `sphere.ts`) is the device's tenure's: a session
// that made the meshes' trace's programs (`startMeshGridPrograms`, at its preparation) and closed with no teardown — a preparation that failed
// tears nothing down — leaves its ledger nothing forgotten; the next session draws the same buffers; the tenure's end destroys them.
// Mutant: the sphere made on the session's handle (`oncePerDevice`, as before) — the close names its two buffers forgotten.
import test from 'node:test'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { startMeshGridPrograms } from '../../rays/meshTrace/gridPasses.ts'
import { boundingSphere } from './sphere.ts'
import { tenureStandIns } from '../../../gpu/core/tenureStandIns.fixture.ts'

installGpuGlobals()

const SPHERE = /sphere (vertices|indices)/

test("a session that made the meshes' trace's programs and closed without a teardown forgets nothing; the tenure's end destroys the sphere", () => {
  // The first session's preparation makes the trace's programs, which draw the sphere; the next one
  // only asks for the sphere.
  let prepared = false
  const made = (device: GPUDevice) => {
    if (!prepared) startMeshGridPrograms(device)
    prepared = true
    return boundingSphere(device)
  }
  tenureStandIns(made, SPHERE, 2)
})
