//! The compile's one GPU: one headless device per process, opened the first time an HLOD step
//! needs it and shared by every job (`open`). Each job packs, uploads, submits and waits for its
//! own work while others do theirs: no job waits for another's submissions, which the device runs
//! between its own (`submit`). Three programs run on it, each compiled the first time it is asked
//! for and kept with the device: the atlas bake (`bake/gpu.rs`), of an approximated shell's atlas
//! and of a merged or simplified layer's flattened materials, the approximated shell's point
//! queries (`approximate/gpu.rs`), and the voxels of a mesh's distance field
//! (`distance_field/gpu.rs`).
//! What they share — the layout's common constants, the bindings, the compile, the packing of
//! positions and tree links, and the batches a pass runs in, two at once (`batches`) — is written
//! once here (`layout`, `pack`, `batches`).
//!
//! Every large buffer is destroyed as soon as its job is done with it (`Owned`), the device then
//! polled: a dropped buffer would wait for some later poll to give its memory back.
//!
//! Without an adapter no HLOD can be built: the compile fails with `GPU_UNAVAILABLE`. The device
//! is opened once per process and never again: lost, every later bake or query of the process
//! fails with `GPU_BAKE_FAILED`, as does a program that does not compile. A distance field is the
//! one step that does not need it: its build falls back to the CPU's when the device is missing or
//! fails, and goes there at once when the processor emulates it (`distance_field/build.rs`).
use std::collections::BTreeSet;
use std::sync::{Arc, Mutex, OnceLock, PoisonError};
pub(crate) mod backend;
mod batches;
mod keyed;
pub(crate) mod layout;
pub(crate) mod pack;
mod submit;
pub(crate) use backend::{
    BindGroup, Binding, Buffer, Encoder, Layout, Passes, Pipeline, Source, Usage,
};
pub(crate) use batches::{held_bytes, unwritten_bytes, Batches};
use keyed::Keyed;
pub(crate) use submit::{scoped, Pace, Reading};

/// The programs the device runs, each compiled once (`Device::passes`).
#[derive(Clone, Copy)]
pub(crate) enum Program {
    Bake = 0,
    Shell = 1,
    DistanceField = 2,
}

/// The most programs known by a key the device keeps (`Device::keyed_passes`): a job's graphs make
/// one, which the next job of the same graphs takes again; the least recently asked for goes.
const KEYED_PROGRAMS: usize = 4;

/// The process's device: its queue and its programs as compiled — the three of `Program`, those
/// known by a key, the latest asked for last (`keyed_passes`) —, and the keys of the programs it
/// found compile (`check`).
pub(crate) struct Device {
    gpu: backend::Gpu,
    programs: [OnceLock<Result<Passes, String>>; 3],
    keyed: Mutex<Keyed<Arc<Passes>>>,
    checked: Mutex<BTreeSet<String>>,
    /// Taken by each submission and each poll, and by nothing longer: a poll is one look at the
    /// device that takes no time (`Poll`, never a wait on it), so its maintenance never runs beside
    /// another job's submission — the device's own checks assume a queue it finds empty has finished
    /// what it saw done, which a submission in between breaks — while a wait is naps between polls,
    /// the turn free (`submit`).
    turn: std::sync::Mutex<()>,
}

/// `bytes` of the device's buffers as an admission counts them: all where the process's measure of
/// its memory holds them (`rss::counts_device_buffers`), none where it does not — an estimate
/// follows what the measure reads.
pub(crate) fn counted(bytes: usize) -> usize {
    if crate::support::perf::rss::counts_device_buffers() {
        bytes
    } else {
        0
    }
}

impl Device {
    /// The passes of `program`, compiled from `source` the first time — tried once, never again —,
    /// or why they could not be.
    pub(crate) fn passes(
        &self,
        program: Program,
        source: impl FnOnce() -> Source,
    ) -> crate::Result<&Passes> {
        let compiled = self.programs[program as usize].get_or_init(|| self.gpu.compile(source()));
        compiled.as_ref().map_err(failed)
    }

    /// The passes of the program known by `key` — a bake's reading material graphs, by its text
    /// (`bake::sources::GraphProgram`) —, compiled from `source` the first time, with no lock held,
    /// and kept with the device, the `KEYED_PROGRAMS` latest asked for: an older one is let go once
    /// no library holds it. A program that does not compile is never kept: the device's reason is
    /// returned, which the stage tells (`hlod/chain/graphs.rs`).
    pub(crate) fn keyed_passes(
        &self,
        key: &str,
        source: impl FnOnce() -> Source,
    ) -> Result<Arc<Passes>, String> {
        let keyed = || self.keyed.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(passes) = keyed().get(key) {
            return Ok(passes);
        }
        let passes = Arc::new(self.gpu.compile(source())?);
        Ok(keyed().keep(key, passes))
    }

    /// What the device finds of the program `source` (`Checked`): made as a bake makes it — its
    /// module, its layout and each pass's pipeline under the out-of-memory, internal and validation
    /// scopes (`Gpu::compile`) —, a program that compiled known by `key` and never compiled again,
    /// its passes kept by that key (`keyed_passes`), which a bake of the very program takes; one
    /// refused with the device's reason, compiled again at every ask.
    pub(crate) fn check(&self, key: &str, source: impl FnOnce() -> Source) -> Checked {
        let checked = || self.checked.lock().unwrap_or_else(PoisonError::into_inner);
        if checked().contains(key) {
            return Checked::Known;
        }
        let passes = match self.gpu.compile(source()) {
            Ok(passes) => passes,
            Err(reason) => return Checked::Refused(reason),
        };
        checked().insert(key.to_owned());
        let mut keyed = self.keyed.lock().unwrap_or_else(PoisonError::into_inner);
        keyed.keep(key, Arc::new(passes));
        Checked::Compiled
    }

    /// The name of the adapter where the processor emulates it: the device then runs on the cores
    /// the CPU's own way would take, only slower.
    pub(crate) fn software(&self) -> Option<&str> {
        self.gpu.software()
    }

    /// The largest page: one storage binding, in whole words.
    pub(crate) fn page_bytes(&self) -> u64 {
        let limits = self.gpu.limits();
        limits.binding_bytes.min(limits.buffer_bytes) & !3
    }

    /// A buffer of `bytes` bytes, at least 256 so no binding falls below its shader's least size,
    /// refused past the adapter's largest buffer.
    pub(crate) fn buffer(&self, label: &str, bytes: u64, usage: Usage) -> crate::Result<Buffer> {
        let size = bytes.max(256).next_multiple_of(COPY_ALIGNMENT);
        let largest = self.gpu.limits().buffer_bytes;
        if size > largest {
            return Err(failed(format!(
                "its {label} take {} MB, past the GPU's largest buffer, {} MB",
                size >> 20,
                largest >> 20
            )));
        }
        Ok(self.gpu.buffer(label, size, usage))
    }

    /// The bind group of `layout` binding `buffers` whole, in their order from binding zero.
    pub(crate) fn bind<'a>(
        &self,
        label: &str,
        layout: &Layout,
        buffers: impl IntoIterator<Item = &'a Buffer>,
    ) -> BindGroup {
        self.gpu.bind(label, layout, buffers)
    }

    /// `bytes` written into `buffer` at `offset`: the queue writes them before the next submission,
    /// after every submission before it.
    pub(crate) fn write(&self, buffer: &Buffer, offset: u64, bytes: &[u8]) {
        self.gpu.write(buffer, offset, bytes);
    }

    /// An empty submission's encoder.
    pub(crate) fn encoder(&self) -> Encoder {
        self.gpu.encoder()
    }
}

/// What `Device::check` finds of a program: known to compile, an earlier check having compiled
/// it; compiled by this check; or refused, with the device's reason.
pub(crate) enum Checked {
    Known,
    Compiled,
    Refused(String),
}

/// The alignment of a buffer's size and of a copy, WebGPU's.
const COPY_ALIGNMENT: u64 = 4;

/// Buffers destroyed when dropped, the device then polled (`Device::free`).
pub(crate) struct Owned(pub(crate) Vec<Buffer>);

impl Drop for Owned {
    fn drop(&mut self) {
        if let Some(Ok(device)) = DEVICE.get() {
            device.free(&self.0);
        }
    }
}

/// The process's one device, or why it could not be opened: tried once, never again.
static DEVICE: OnceLock<Result<Device, String>> = OnceLock::new();

/// The device opened, its programs compiled when first asked for.
fn open() -> Result<Device, String> {
    Ok(Device {
        gpu: backend::Gpu::open()?,
        programs: Default::default(),
        keyed: Mutex::new(Keyed::new(KEYED_PROGRAMS)),
        checked: Default::default(),
        turn: Default::default(),
    })
}

/// The device, opened the first time — or why it could not be.
pub(crate) fn device() -> crate::Result<&'static Device> {
    DEVICE.get_or_init(open).as_ref().map_err(|reason| {
        crate::CompilerError::new(
            "GPU_UNAVAILABLE",
            format!("HLOD building needs a GPU: {reason}"),
        )
    })
}

/// A failure on the device, of a bake or of a shell's queries.
pub(crate) fn failed(reason: impl std::fmt::Display) -> crate::CompilerError {
    crate::CompilerError::new(
        "GPU_BAKE_FAILED",
        format!("an HLOD step failed on the GPU: {reason}"),
    )
}
