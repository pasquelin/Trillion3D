// The engine side of the wide boxes' proof (`descent-wide.gpu.ts`): the play of the cells' proof
// (`descentPagesPage.ts`: a field of casters before a lit wall, one that moves, one at a lamp, under two
// shadowed suns and a shadowed point lamp) on two engines, each on a device of its own. One as it
// ships, whose shadow views see a box too wide for a test of its pages untested
// (`traversalWgsl.ts`, `pagedShadowBoxPastPageLevel`), its descent's readout counting the boxes its main pass
// sees so; one whose descent tests every box page by page, as before that rule — the rule struck from
// its text in both passes —, its readout counting nothing.
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'
import { COUNTED, patchDevice, play, type DescentPlay } from './descentPagesPage.ts'

/** The descent's rule in its main pass and in its post pass (`traversalWgsl.ts`, `pagedShadowDescentHidden`). */
const WIDE_MAIN = 'if(pagedShadowBoxPastPageLevel(cull,texels)){return false;}',
  WIDE_POST = 'let wide=pagedShadowBoxPastPageLevel(box.cull,texels);'

/** `code`, which must hold `text` once: a rewrite that finds nothing would prove nothing. */
function holdsOnce(code: string, text: string) {
  if (code.split(text).length !== 2) throw new Error(`the descent's text holds not once: ${text}`)
  return code
}

/** The descent as it ships, each box its main pass sees too wide counted. */
const countWide = (code: string) =>
  holdsOnce(code, WIDE_MAIN)
    .replaceAll(COUNTED, '')
    .replace(WIDE_MAIN, WIDE_MAIN.replace('{return', `{${COUNTED}return`))

/** The descent before the rule: every box tested page by page, in both passes; nothing counted. */
const pageByPage = (code: string) =>
  holdsOnce(holdsOnce(code, WIDE_MAIN), WIDE_POST)
    .replaceAll(COUNTED, '')
    .replace(WIDE_MAIN, '')
    .replace(WIDE_POST, 'let wide=false;')

export type DescentWideProof = {
  /** The engine as it ships, its wide boxes counted, and the one that tests every box's pages. */
  wide: DescentPlay
  pages: DescentPlay
}

/** Both engines, each on a device of its own: a compiled kernel is the device's. */
export const run = () =>
  runOnDevice<DescentWideProof>(async (device, events, result) => {
    const shipped = patchDevice(device, undefined, countWide)
    const other = await openGpuDevice()
    if (!other) throw new Error('no second device')
    try {
      const before = patchDevice(other.device, undefined, pageByPage)
      result.wide = await play(device, events, shipped)
      result.pages = await play(other.device, events, before)
    } finally {
      await other.fermer()
    }
  })
