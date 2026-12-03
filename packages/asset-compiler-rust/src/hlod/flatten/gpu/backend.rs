//! The compile's GPU as its programs use it, on one of two backends: wgpu over the native device —
//! Metal, Vulkan, Direct3D 12 or GL — (`native.rs`), or, in WebAssembly, the WebGPU device of the
//! page the compiler runs in, reached through the host's imports (`host.rs`). Both offer the same
//! few things: storage buffers, WGSL programs of compute passes, buffer copies, the queue's writes
//! and submissions, mapped read-backs and the error scopes a step runs in. What a step does with
//! them, its pacing, its waits and its cancellation, is written once (`submit.rs`, `batches.rs`).
#[cfg(not(target_family = "wasm"))]
mod native;
#[cfg(not(target_family = "wasm"))]
pub(crate) use native::{BindGroup, Buffer, Encoder, Gpu, Layout, Pipeline};
#[cfg(target_family = "wasm")]
mod host;
#[cfg(target_family = "wasm")]
pub(crate) use host::{BindGroup, Buffer, Encoder, Gpu, Layout, Pipeline};

/// A buffer's uses, as WebGPU's bits name them (`GPUBufferUsage`), which are wgpu's too.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) struct Usage(pub(crate) u32);

impl Usage {
    /// The CPU maps it to read.
    pub(crate) const MAP_READ: Self = Self(0x1);
    /// A copy reads it.
    pub(crate) const COPY_SRC: Self = Self(0x4);
    /// A copy or the queue writes it.
    pub(crate) const COPY_DST: Self = Self(0x8);
    /// A uniform binding.
    pub(crate) const UNIFORM: Self = Self(0x40);
    /// A storage binding.
    pub(crate) const STORAGE: Self = Self(0x80);

    /// Both uses.
    pub(crate) const fn union(self, other: Self) -> Self {
        Self(self.0 | other.0)
    }
}

/// How a program binds a buffer, numbered as the host names the kinds.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[repr(u32)]
pub(crate) enum Binding {
    /// The uniform a chunk's first invocation and count go through.
    Uniform = 0,
    /// A storage binding the passes read.
    Read = 1,
    /// A storage binding the passes write.
    Write = 2,
}

/// What the device offers the programs: the largest storage binding and the largest buffer, in
/// bytes.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Limits {
    pub(crate) binding_bytes: u64,
    pub(crate) buffer_bytes: u64,
}

/// What a program is compiled from: its label, its WGSL, its bindings in order from zero, and its
/// passes' entry points.
pub(crate) struct Source {
    pub label: &'static str,
    pub wgsl: String,
    pub bindings: Vec<Binding>,
    pub passes: &'static [&'static str],
}

/// A program compiled: its bind group's layout and its passes, in the order its source names them.
pub(crate) struct Passes {
    pub layout: Layout,
    pub pipelines: Vec<Pipeline>,
}
