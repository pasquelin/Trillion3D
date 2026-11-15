// Whether the machine may play a page now: on the mains, its GPU driver not holding far more than
// it uses (this machine's driver wedged machine-wide after device losses left it so), and how busy
// other programs keep the GPU (`bench/dawn/machine/gpuBusy.ts`), read before Chrome opens.
import { execFileSync } from 'node:child_process'
import { gpuBusy } from '../../dawn/machine/gpuBusy.ts'

const GB = 1e9

/** The power source `pmset -g batt` names (`AC Power`, `Battery Power`), `null` where it names
 *  none. */
export const powerSource = (text: string) => /drawing from '([^']+)'/.exec(text)?.[1] ?? null

/** What the accelerator's `ioreg` record says the driver allocated and uses, bytes; `null` where
 *  it says either not. */
export function driverMemory(text: string) {
  const alloc = /"Alloc system memory"=(\d+)/.exec(text)
  const used = /"In use system memory"=(\d+)/.exec(text)
  return alloc && used ? { allocBytes: Number(alloc[1]), inUseBytes: Number(used[1]) } : null
}

/** What the machine reads before a play: its power source, its driver's memory, the GPU's share
 *  other programs take (`gpuBusy`: median and highest, `busy` past 30 %). */
export interface MachineReading {
  power: string | null
  driver: ReturnType<typeof driverMemory>
  busy: Awaited<ReturnType<typeof gpuBusy>>
}

/** The refusals of `reading`: on battery unless `onBattery`; the driver's allocation above its use
 *  past `allocGapGb` (`null`: not judged). A reading the machine does not give refuses nothing. */
export function machineRefusals(
  reading: Pick<MachineReading, 'power' | 'driver'>,
  { onBattery, allocGapGb }: { onBattery: boolean; allocGapGb: number | null },
) {
  const refused: string[] = []
  if (reading.power === 'Battery Power' && !onBattery)
    refused.push('SITE_PLAY_ON_BATTERY: the machine draws on its battery (--on-battery to play)')
  const driver = reading.driver
  if (driver && allocGapGb !== null) {
    const gap = (driver.allocBytes - driver.inUseBytes) / GB
    if (gap > allocGapGb)
      refused.push(
        `SITE_PLAY_DRIVER_HELD: the GPU driver holds ${gap.toFixed(1)} GB above its use, past ` +
          `${allocGapGb} GB (the machine wedged so after device losses; --alloc-gap off to play)`,
      )
  }
  return refused
}

/** `command` run with `args`, its output; `''` where it cannot run (another system). */
function said(command: string, args: string[]) {
  try {
    return execFileSync(command, args, { encoding: 'utf8' })
  } catch {
    return ''
  }
}

/** The machine read now: power, the accelerator's memory (the record the GPU bench reads its use
 *  from), and two seconds of other programs' GPU use. */
export async function readMachine(): Promise<MachineReading> {
  return {
    power: powerSource(said('pmset', ['-g', 'batt'])),
    driver: driverMemory(said('ioreg', ['-r', '-d', '1', '-w', '0', '-c', 'IOAccelerator'])),
    busy: await gpuBusy(),
  }
}
