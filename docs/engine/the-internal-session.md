# The internal session

A world opens one session on itself (`openMeasuredWorld`, `src/session/explorer.ts`); options
beyond `WorldOptions` serve the bench and the proofs, and a published world runs the defaults.

## One device for every world

Every world that names no device draws on the engine's one WebGPU device, as the reference renders
every viewport of a process with one device (`session/world/sharedDevice.ts`, `shareWorldDevice`):
the first world asks it (`holdWorldDevice`, `session/world/device.ts`), every later one draws on it,
and the last one disposed gives it back. Each world keeps its own sessions, scene, sky, exposure,
display curve, controls, pools and page cache; each session creates through its own handle, whose
tag names it in every label, and its ledger counts what it made beside the device's shared caches
(`gpu/core/sessionHandle.ts`, `gpu/core/deviceLedger.ts`). A session closing destroys what its
handle made and nothing of another's (`sweepSession`); errors go to the session their labels name
(`gpu/core/deviceOwners.ts`), and one that names none (the page's own work on its device) is a
warning, `gpu-unowned-error`, that closes no world; the retire list keeps what another session's
open encoders may still bind (`gpu/core/frameRetire.ts`). A world's `world.budget.gpu` holds its
session's own allocations and the device's shared caches, never another world's.

A loss reaches every world on the device: the device is destroyed at once, each world's session
hears it and closes, and each reopens on the next device, asked once for all of them after the
wait the losses in a row set (`REGRANT_WAITS_MS`). A device refused for good (`WEBGPU_UNAVAILABLE`,
`webgpuLost`) is handed to no later world, which asks one anew.

A page may hand its worlds a device of its own (`WorldOptions.device`, `pageWorldDevice`): every
world given it shares it and none destroys it. Lost, the engine asks for no other in the page's
place: each world reopens and fails by name (`WEBGPU_LOST`, `final`).

