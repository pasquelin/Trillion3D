// Whether the machine may play (`machine.ts`): its power source and its GPU driver's memory read off
// the system's own words, and the play refused on battery or with the driver holding far more than
// it uses, each refusal lifted by its option alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { driverMemory, machineRefusals, powerSource } from './machine.ts'

const MAINS = `Now drawing from 'AC Power'
 -InternalBattery-0 (id=4653155)	100%; charged; 0:00 remaining present: true`
const BATTERY = `Now drawing from 'Battery Power'
 -InternalBattery-0 (id=4653155)	87%; discharging; 6:12 remaining present: true`
/** The accelerator's statistics as `ioreg` prints them, the driver's own use named first. */
const IOREG =
  '"PerformanceStatistics" = {"In use system memory (driver)"=310378496,' +
  '"Alloc system memory"=30000000000,"Device Utilization %"=3,"In use system memory"=2000000000}'

test('the power source is the one the system names, none where it names none', () => {
  assert.equal(powerSource(MAINS), 'AC Power')
  assert.equal(powerSource(BATTERY), 'Battery Power')
  assert.equal(powerSource(''), null)
})

test("the driver's allocation and its use are read by their exact names", () => {
  assert.deepEqual(driverMemory(IOREG), { allocBytes: 30e9, inUseBytes: 2e9 })
  assert.equal(driverMemory('"Device Utilization %"=3'), null, 'none said: none read')
})

const reading = (power: string | null, allocGb: number, inUseGb: number) => ({
  power,
  driver: { allocBytes: allocGb * 1e9, inUseBytes: inUseGb * 1e9 },
})
const asked = { onBattery: false, allocGapGb: 24 }

test('a play is refused on battery unless asked, and with the driver past its gap', () => {
  assert.deepEqual(machineRefusals(reading('AC Power', 18, 2), asked), [])
  const battery = machineRefusals(reading('Battery Power', 18, 2), asked)
  assert.equal(battery.length, 1)
  assert.match(battery[0], /^SITE_PLAY_ON_BATTERY/)
  const allowed = { ...asked, onBattery: true }
  assert.deepEqual(machineRefusals(reading('Battery Power', 18, 2), allowed), [])
  const held = machineRefusals(reading('AC Power', 30, 2), asked)
  assert.equal(held.length, 1)
  assert.match(held[0], /^SITE_PLAY_DRIVER_HELD: the GPU driver holds 28\.0 GB above its use/)
})

test('the gap is the allocation above the use, its bound itself allowed, and lifted by off', () => {
  const bound = machineRefusals(reading('AC Power', 30, 6), asked)
  assert.deepEqual(bound, [], '24 GB: the bound itself')
  assert.equal(machineRefusals(reading('AC Power', 30.1, 6), asked).length, 1)
  assert.deepEqual(machineRefusals(reading('AC Power', 60, 1), { ...asked, allocGapGb: null }), [])
  assert.deepEqual(machineRefusals({ power: null, driver: null }, asked), [], 'unread: no refusal')
})
