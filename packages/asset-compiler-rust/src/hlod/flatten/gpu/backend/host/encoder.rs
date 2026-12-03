//! A submission's work as the host backend records it (`Encoder`): its copies and passes in
//! order, as words the host reads in one call when it is submitted (`Gpu::submit`), and the
//! buffers and bind groups they name, held until then.
use super::imports::submit;
use super::{BindGroup, Buffer, Handle, Pipeline};
use std::sync::Arc;

/// A recorded copy's kind, then its buffers and its two offsets and size, each as two words: nine
/// words (`COPY_WORDS`), as the host reads them.
const COPY: u32 = 0;
const COPY_WORDS: usize = 9;
/// A recorded pass's kind, then its pipeline, its bind group and its workgroups.
const DISPATCH: u32 = 1;

/// The work of one submission, recorded in order (`COPY`, `DISPATCH`), and the buffers and bind
/// groups it names, held until it is submitted.
pub(crate) struct Encoder {
    words: Vec<u32>,
    held: Vec<Arc<Handle>>,
}

impl Encoder {
    /// An empty submission's encoder: room for one copy, the longest command, and its two buffers.
    pub(super) fn new() -> Self {
        Self {
            words: Vec::with_capacity(COPY_WORDS),
            held: Vec::with_capacity(2),
        }
    }

    /// Submitted with `ticket`, in one call; what it held is let go once the host has it.
    pub(super) fn submit(self, ticket: u32) {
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
