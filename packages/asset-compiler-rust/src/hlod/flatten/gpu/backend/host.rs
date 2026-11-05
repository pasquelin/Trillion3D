//! The backend over the page's WebGPU device, in WebAssembly: every object a handle the host keeps,
//! every call one import (`trillion3d_gpu`) the host answers before it returns — its order the
//! device's, whichever thread made it. A submission's copies and passes are recorded here and sent
//! with it, in one call. What the device ends later, a submission or a mapping, the host reports
//! by ticket to the next poll, which runs its callback, as wgpu's poll does. The error scopes are
//! the calling thread's own, as wgpu's are: the host keeps a stack per thread and files each error
//! of a call in the stack of the thread that made it.
use super::{Limits, Passes, Source, Usage};
use imports::*;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};

mod imports;

/// The top bit of a ticket a poll reports for a mapping that failed.
const FAILED: u32 = 1 << 31;
/// The most tickets one poll hands over.
const POLLED: usize = 256;
/// A recorded copy's kind, then its buffers and its two offsets and size, each as two words: nine
/// words (`COPY_WORDS`), as the host reads them.
const COPY: u32 = 0;
const COPY_WORDS: usize = 9;
/// A recorded pass's kind, then its pipeline, its bind group and its workgroups.
const DISPATCH: u32 = 1;

/// A host object, released when its last holder drops it, and the objects it keeps alive until
/// then: a bind group's buffers, as wgpu's does.
struct Handle {
    id: u32,
    _kept: Vec<Arc<Handle>>,
}

impl Handle {
    const fn of(id: u32) -> Self {
        Self {
            id,
            _kept: Vec::new(),
        }
    }
}

impl Drop for Handle {
    fn drop(&mut self) {
        // SAFETY: the import takes a handle by value and touches no memory of the module.
        unsafe { release(self.id) }
    }
}

/// A buffer on the device.
#[derive(Clone)]
pub(crate) struct Buffer(Arc<Handle>);
/// The buffers a pass binds.
#[derive(Clone)]
pub(crate) struct BindGroup(Arc<Handle>);
/// A program's bind group layout.
pub(crate) struct Layout(Handle);
/// One pass of a program.
pub(crate) struct Pipeline(Handle);
/// The work of one submission, recorded in order (`COPY`, `DISPATCH`), and the buffers and bind
/// groups it names, held until it is submitted.
pub(crate) struct Encoder {
    words: Vec<u32>,
    held: Vec<Arc<Handle>>,
}
/// The scopes a batch's work runs in (`Gpu::scopes`).
pub(crate) struct Scopes;

impl Buffer {
    /// The buffer's memory given back now, whoever still holds it.
    pub(crate) fn destroy(&self) {
        // SAFETY: a handle by value.
        unsafe { destroy(self.0.id) }
    }
}

/// What a later poll runs once the host reports its ticket.
enum Waiting {
    Done(Box<dyn FnOnce() + Send>),
    Mapped(Box<dyn FnOnce(Result<(), String>) + Send>),
}

/// The device's limits and the callbacks waiting for their tickets.
pub(crate) struct Gpu {
    limits: Limits,
    waiting: Mutex<(u32, HashMap<u32, Waiting>)>,
}

impl Gpu {
    /// The page's device, opened by the host with the storage buffers the bake binds, or why not.
    pub(crate) fn open() -> Result<Self, String> {
        use crate::hlod::flatten::bake::gpu::STORAGE_BUFFERS;
        let mut limits = [0u64; 2];
        // SAFETY: the host writes two words at `limits`.
        if unsafe { open(STORAGE_BUFFERS, limits.as_mut_ptr()) } != 0 {
            return Err(last_reason());
        }
        Ok(Self {
            limits: Limits {
                binding_bytes: limits[0],
                buffer_bytes: limits[1],
            },
            waiting: Mutex::new((1, HashMap::new())),
        })
    }

    /// What the device was opened with.
    pub(crate) fn limits(&self) -> Limits {
        self.limits
    }

    /// A buffer of `size` bytes, a multiple of four.
    pub(crate) fn buffer(&self, label: &str, size: u64, usage: Usage) -> Buffer {
        // SAFETY: the host reads `label_len` bytes at `label`.
        let handle = unsafe { buffer(size, usage.0, label.as_ptr(), label.len()) };
        Buffer(Arc::new(Handle::of(handle)))
    }

    /// `source` compiled within the scopes, or why it did not compile.
    pub(crate) fn compile(&self, source: Source) -> Result<Passes, String> {
        let bindings: Vec<u32> = source.bindings.iter().map(|&b| b as u32).collect();
        let label = source.label;
        let scopes = self.scopes();
        // SAFETY: each import reads the lengths it is given at the pointers it is given.
        let (layout, pipelines) = unsafe {
            let wgsl = &source.wgsl;
            let module = Handle::of(module(
                wgsl.as_ptr(),
                wgsl.len(),
                label.as_ptr(),
                label.len(),
            ));
            let layout = Layout(Handle::of(layout(bindings.as_ptr(), bindings.len())));
            let pipelines = (source.passes.iter())
                .map(|entry| {
                    let pass = pipeline(layout.0.id, module.id, entry.as_ptr(), entry.len());
                    Pipeline(Handle::of(pass))
                })
                .collect();
            (layout, pipelines)
        };
        if let Some(error) = scopes.pop() {
            return Err(format!("the {label} shader did not compile ({error})"));
        }
        Ok(Passes { layout, pipelines })
    }

    /// The bind group of `layout` binding `buffers` whole, in their order from binding zero.
    pub(crate) fn bind<'a>(
        &self,
        _label: &str,
        layout: &Layout,
        buffers: impl IntoIterator<Item = &'a Buffer>,
    ) -> BindGroup {
        let kept: Vec<Arc<Handle>> = buffers.into_iter().map(|buffer| buffer.0.clone()).collect();
        let handles: Vec<u32> = kept.iter().map(|buffer| buffer.id).collect();
        // SAFETY: the host reads `count` handles at `buffers`.
        let group = unsafe { bind(layout.0.id, handles.as_ptr(), handles.len()) };
        BindGroup(Arc::new(Handle {
            id: group,
            _kept: kept,
        }))
    }

    /// `bytes` written into `buffer` at `offset` before the next submission.
    pub(crate) fn write(&self, buffer: &Buffer, offset: u64, bytes: &[u8]) {
        // SAFETY: the host copies `len` bytes at `data` before it returns.
        unsafe { write(buffer.0.id, offset, bytes.as_ptr(), bytes.len()) }
    }

    /// An empty submission's encoder.
    pub(crate) fn encoder(&self) -> Encoder {
        // Room for one copy, the longest command, and its two buffers.
        Encoder {
            words: Vec::with_capacity(COPY_WORDS),
            held: Vec::with_capacity(2),
        }
    }

    /// A ticket for `waiting`, which the poll that reports it runs.
    fn ticket(&self, waiting: Waiting) -> u32 {
        let mut held = self.waiting.lock().unwrap_or_else(PoisonError::into_inner);
        let ticket = held.0;
        held.0 = (ticket % (FAILED - 1)) + 1;
        held.1.insert(ticket, waiting);
        ticket
    }

    /// `encoder` submitted, `done` called once the device ends it.
    pub(crate) fn submit(&self, encoder: Encoder, done: impl FnOnce() + Send + 'static) {
        let ticket = self.ticket(Waiting::Done(Box::new(done)));
        encoder.submit(ticket);
    }

    /// `encoder` submitted, its end never asked for.
    pub(crate) fn send(&self, encoder: Encoder) {
        encoder.submit(0);
    }

    /// One look at the device: the callbacks of what it finished run.
    pub(crate) fn poll(&self) -> Result<(), String> {
        let mut ended = [0u32; POLLED];
        // SAFETY: the host writes at most `cap` tickets at `out`.
        let count = unsafe { poll(ended.as_mut_ptr(), POLLED) };
        if count == u32::MAX {
            return Err(last_reason());
        }
        if count == 0 {
            return Ok(());
        }
        let found: Vec<(u32, Waiting)> = {
            let mut held = self.waiting.lock().unwrap_or_else(PoisonError::into_inner);
            (ended[..count as usize].iter())
                .filter_map(|&t| held.1.remove(&(t & !FAILED)).map(|w| (t, w)))
                .collect()
        };
        for (ticket, waiting) in found {
            match waiting {
                Waiting::Done(done) => done(),
                Waiting::Mapped(mapped) if ticket & FAILED != 0 => mapped(Err(last_reason())),
                Waiting::Mapped(mapped) => mapped(Ok(())),
            }
        }
        Ok(())
    }

    /// The first `bytes` of `buffer` mapped for reading, `mapped` called with the outcome.
    pub(crate) fn map_read(
        &self,
        buffer: &Buffer,
        bytes: u64,
        mapped: impl FnOnce(Result<(), String>) + Send + 'static,
    ) {
        let ticket = self.ticket(Waiting::Mapped(Box::new(mapped)));
        // SAFETY: handles and sizes by value.
        unsafe { map(buffer.0.id, bytes, ticket) }
    }

    /// The first `bytes` of `buffer`, mapped, handed to `read`, then unmapped.
    pub(crate) fn read_mapped(
        &self,
        buffer: &Buffer,
        bytes: u64,
        read: &mut dyn FnMut(&[u8]),
    ) -> Result<(), String> {
        let length = bytes as usize;
        let mut out = Vec::with_capacity(length);
        // SAFETY: the host writes `bytes` bytes at `out`, which has room for them, every one of
        // them before the length is set; on failure the vector stays empty.
        unsafe {
            if imports::read(buffer.0.id, bytes, out.as_mut_ptr()) != 0 {
                return Err(last_reason());
            }
            out.set_len(length);
        }
        read(&out);
        Ok(())
    }

    /// The scopes of out-of-memory, internal and validation errors pushed, in that order.
    pub(crate) fn scopes(&self) -> Scopes {
        // SAFETY: no argument.
        unsafe { push_scopes() }
        Scopes
    }
}

impl Scopes {
    /// The scopes popped in turn, the last pushed first: the first error any caught.
    pub(crate) fn pop(self) -> Option<String> {
        // SAFETY: no argument.
        (unsafe { pop_scopes() } != 0).then(last_reason)
    }
}

impl Encoder {
    /// Submitted with `ticket`, in one call; what it held is let go once the host has it.
    fn submit(self, ticket: u32) {
        // SAFETY: the host reads `count` words at `commands` before it returns.
        unsafe { submit(self.words.as_ptr(), self.words.len(), ticket) }
    }

    /// `size` bytes of `from` at `from_at` copied into `to` at `to_at`.
    pub(crate) fn copy(&mut self, from: &Buffer, from_at: u64, to: &Buffer, to_at: u64, size: u64) {
        self.words.extend([COPY, from.0.id, to.0.id]);
        for value in [from_at, to_at, size] {
            // Low word first.
            self.words.extend([value as u32, (value >> 32) as u32]);
        }
        self.held.extend([from.0.clone(), to.0.clone()]);
    }

    /// `pass` dispatched over `groups` workgroups, bound to `group`.
    pub(crate) fn dispatch(&mut self, pass: &Pipeline, group: &BindGroup, groups: u32) {
        self.words.extend([DISPATCH, pass.0.id, group.0.id, groups]);
        self.held.push(group.0.clone());
    }
}
