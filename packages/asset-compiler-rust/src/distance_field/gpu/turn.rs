//! The device's turns: one mesh's voxels at a time, its buffers a batch's worth rather than a mesh's.
use std::sync::{Mutex, MutexGuard, PoisonError, TryLockError};
use std::time::Duration;

static ONE_MESH: Mutex<()> = Mutex::new(());
/// The worker next in line for the device.
static NEXT_MESH: Mutex<()> = Mutex::new(());

/// How long a worker with nothing else to do waits before it asks for its place in line again.
const TURN_POLL: Duration = Duration::from_millis(1);

/// The device, once it is free. The worker next in line waits for it and does nothing else, so a
/// mesh in line is never kept from a free device by work its worker took meanwhile. The ones behind
/// it run the pool's other work, the textures and the doubtful voxels of the mesh before: they hold
/// nothing across the wait, so what they take may ask for the device too, and they join the line
/// when that work ends.
pub(super) fn device_turn() -> MutexGuard<'static, ()> {
    let _next = loop {
        match NEXT_MESH.try_lock() {
            Ok(next) => break next,
            Err(TryLockError::Poisoned(poisoned)) => break poisoned.into_inner(),
            Err(TryLockError::WouldBlock) => {
                if rayon::yield_now() != Some(rayon::Yield::Executed) {
                    std::thread::sleep(TURN_POLL);
                }
            }
        }
    };
    ONE_MESH.lock().unwrap_or_else(PoisonError::into_inner)
}
