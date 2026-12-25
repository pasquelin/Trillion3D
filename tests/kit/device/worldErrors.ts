// The GPU errors a world's own device raises: a world asks for its device itself (`holdWorldDevice`), which
// the proof's device errors (`runOnDevice`) do not see. Listened for from the adapter's grant, before the world
// is made; the proof asserts the list is empty.
import { hookAfter, type Proto } from '../../../bench/dawn/page/hook.ts'
import { onGrantedDevices } from './grantedDevices.ts'
import { aMillisecond } from '../turns.ts'

/** What the devices granted since a call of `listenToWorldDevices` raise and make. */
type WorldSink = {
  errors: string[]
  made: Map<string, GPUBuffer>
  textures: Map<string, GPUTexture>
}

/** The sink the next granted device fills; the hook is installed once a process. */
let current: WorldSink | undefined
/** The devices granted and not lost: the engine may keep one past its world for the next. */
const granted = new Set<GPUDevice>()

let followed = false
/** The devices granted from now on kept while they live (`granted`), once a process. */
export function followDevices() {
  if (followed) return
  followed = true
  onGrantedDevices((device) => {
    granted.add(device)
    void device.lost.then(() => granted.delete(device))
  })
}

/** How long the devices' last work is waited for, ms: one that answers neither its work nor its loss lets the proof's own failure out. */
const LATE_WITHIN_MS = 5000

/** The devices granted and followed (`followDevices`) finished the work submitted to them, and the errors
 *  it raised came: a proof's run waits for it as it ends (`runOnDawn`), so its own checks read them;
 *  `within` ms at most. */
export async function lateErrorsIn(within = LATE_WITHIN_MS) {
  // A device whose work never ends — lost, destroyed — answers its loss; one that refuses holds nothing.
  let bound: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    Promise.all(
      [...granted].map((device) =>
        Promise.race([device.queue.onSubmittedWorkDone(), device.lost]).catch(() => {}),
      ),
    ),
    new Promise((late) => (bound = setTimeout(late, within))),
  ])
  clearTimeout(bound)
  // The errors the work raised are dispatched as tasks of their own: one task more lets them in.
  await aMillisecond()
}

/** Listens on every device the page's WebGPU grants: the errors it raises from now on fill the list, and
 *  the buffers and textures it makes from now on are kept by label (`made`, `textures`), for a proof that
 *  reads one. The page's WebGPU is hooked once a process: a family proof draws every case in one process,
 *  and each case's call gives what the devices raise and make from then on a sink of its own — a device
 *  granted to an earlier case included, which the engine keeps resting after its last world
 *  (`DEVICE_REST_MS`) and hands the next world: where each device filled the sink of the case it was
 *  granted in, every case after the first read its predecessor's lists, its own reflection target among
 *  none of them. The sink changes once the devices granted finished the work submitted to them: an error
 *  the case before raised as its last work ran fills its list, where it came after and filled the next. */
export async function listenToWorldDevices() {
  await lateErrorsIn()
  const hooked = current !== undefined
  current = { errors: [], made: new Map(), textures: new Map() }
  if (hooked) return current
  followDevices()
  onGrantedDevices((device) => {
    device.addEventListener('uncapturederror', (event) => current!.errors.push(event.error.message))
    const keep =
      (into: 'made' | 'textures') =>
      (_device: object, [descriptor]: never[], resource: unknown) => {
        const label = (descriptor as GPUObjectDescriptorBase).label
        if (label) (current![into] as Map<string, unknown>).set(label, resource)
      }
    hookAfter(device as unknown as Proto, 'createBuffer', keep('made'))
    hookAfter(device as unknown as Proto, 'createTexture', keep('textures'))
  })
  return current
}

/** The newest resource of `made` (a list `listenToWorldDevices` keeps) whose label passes `test`. */
export const latestMade = <T>(made: Map<string, T>, test: (label: string) => boolean) =>
  [...made].reverse().find(([label]) => test(label))?.[1]
