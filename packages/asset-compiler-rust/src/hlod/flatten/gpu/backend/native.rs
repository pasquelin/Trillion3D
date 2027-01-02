//! The backend over wgpu: the adapter every native backend offers, chosen the same way on every
//! run, opened with the limits the programs need and no more; its buffers, programs and bind groups
//! wgpu's own.
use super::{Binding, Limits, Passes, Source, Usage};
use crate::hlod::flatten::bake::gpu::STORAGE_BUFFERS;

/// A buffer on the device.
pub(crate) type Buffer = wgpu::Buffer;
/// The buffers a pass binds.
pub(crate) type BindGroup = wgpu::BindGroup;
/// A program's bind group layout.
pub(crate) type Layout = wgpu::BindGroupLayout;
/// One pass of a program.
pub(crate) type Pipeline = wgpu::ComputePipeline;

/// The device and its queue.
pub(crate) struct Gpu {
    device: wgpu::Device,
    queue: wgpu::Queue,
    /// The adapter's name where the processor emulates it (`software`).
    software: Option<String>,
}

/// The work of one submission, recorded in order.
pub(crate) struct Encoder(wgpu::CommandEncoder);

/// The scopes a batch's work runs in (`Gpu::scopes`).
pub(crate) struct Scopes([wgpu::ErrorScopeGuard; 3]);

impl Binding {
    const fn wgpu(self) -> wgpu::BindingType {
        wgpu::BindingType::Buffer {
            ty: match self {
                Self::Uniform => wgpu::BufferBindingType::Uniform,
                Self::Read => wgpu::BufferBindingType::Storage { read_only: true },
                Self::Write => wgpu::BufferBindingType::Storage { read_only: false },
            },
            has_dynamic_offset: false,
            min_binding_size: None,
        }
    }
}

impl Gpu {
    /// The device of the adapter Metal, Vulkan, Direct3D 12 or GL offers — high performance first,
    /// then the backends' order, so one machine always runs on the same one —, opened with wgpu's
    /// downlevel limits but for what the programs bind: the bake's storage buffers, the most any
    /// binds, as large as the adapter holds them. No backend's own feature, no validation layer
    /// unless the environment asks for one.
    pub(crate) fn open() -> Result<Self, String> {
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends: wgpu::Backends::VULKAN
                | wgpu::Backends::METAL
                | wgpu::Backends::DX12
                | wgpu::Backends::GL,
            flags: wgpu::InstanceFlags::empty().with_env(),
            ..wgpu::InstanceDescriptor::new_without_display_handle()
        });
        let options = wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            ..Default::default()
        };
        let adapter = pollster::block_on(instance.request_adapter(&options))
            .map_err(|e| format!("no GPU adapter was found ({e})"))?;
        let offered = adapter.limits();
        let wgpu::AdapterInfo {
            name, device_type, ..
        } = adapter.get_info();
        let compute = wgpu::DownlevelFlags::COMPUTE_SHADERS;
        if !adapter.get_downlevel_capabilities().flags.contains(compute) {
            return Err(format!("the adapter {name} runs no compute shader"));
        }
        if offered.max_storage_buffers_per_shader_stage < STORAGE_BUFFERS {
            return Err(format!(
                "the adapter {name} binds {} storage buffers, the bake needs {STORAGE_BUFFERS}",
                offered.max_storage_buffers_per_shader_stage
            ));
        }
        let descriptor = wgpu::DeviceDescriptor {
            label: Some("HLOD"),
            required_limits: wgpu::Limits {
                max_storage_buffers_per_shader_stage: STORAGE_BUFFERS,
                max_storage_buffer_binding_size: offered.max_storage_buffer_binding_size,
                max_buffer_size: offered.max_buffer_size,
                ..wgpu::Limits::downlevel_defaults()
            },
            ..Default::default()
        };
        let (device, queue) = pollster::block_on(adapter.request_device(&descriptor))
            .map_err(|e| format!("the adapter {name} opened no device ({e})"))?;
        Ok(Self {
            device,
            queue,
            software: (device_type == wgpu::DeviceType::Cpu).then_some(name),
        })
    }

    /// The name of the adapter where it is no GPU but a program of the processor.
    pub(crate) fn software(&self) -> Option<&str> {
        self.software.as_deref()
    }

    /// What the device was opened with.
    pub(crate) fn limits(&self) -> Limits {
        let limits = self.device.limits();
        Limits {
            binding_bytes: limits.max_storage_buffer_binding_size,
            buffer_bytes: limits.max_buffer_size,
        }
    }

    /// A buffer of `size` bytes, a multiple of four.
    pub(crate) fn buffer(&self, label: &str, size: u64, usage: Usage) -> Buffer {
        self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some(label),
            size,
            usage: wgpu::BufferUsages::from_bits_truncate(usage.0),
            mapped_at_creation: false,
        })
    }

    /// `source` compiled within the out-of-memory, internal and validation scopes (`scopes`), or
    /// why it did not compile: a pipeline the backend fails to make is an internal error, caught
    /// here, never the device's uncaptured error, which would end the process.
    pub(crate) fn compile(&self, source: Source) -> Result<Passes, String> {
        let device = &self.device;
        let scopes = self.scopes();
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some(source.label),
            source: wgpu::ShaderSource::Wgsl(source.wgsl.into()),
        });
        let entries: Vec<wgpu::BindGroupLayoutEntry> = (source.bindings.iter().enumerate())
            .map(|(binding, &ty)| wgpu::BindGroupLayoutEntry {
                binding: binding as u32,
                visibility: wgpu::ShaderStages::COMPUTE,
                ty: ty.wgpu(),
                count: None,
            })
            .collect();
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some(source.label),
            entries: &entries,
        });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some(source.label),
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        let pipelines = (source.passes.iter())
            .map(|&entry| {
                device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                    label: Some(entry),
                    layout: Some(&pipeline_layout),
                    module: &module,
                    entry_point: Some(entry),
                    compilation_options: Default::default(),
                    cache: None,
                })
            })
            .collect();
        if let Some(error) = scopes.pop() {
            let label = source.label;
            return Err(format!("the {label} shader did not compile ({error})"));
        }
        Ok(Passes { layout, pipelines })
    }

    /// The bind group of `layout` binding `buffers` whole, in their order from binding zero.
    pub(crate) fn bind<'a>(
        &self,
        label: &str,
        layout: &Layout,
        buffers: impl IntoIterator<Item = &'a Buffer>,
    ) -> BindGroup {
        let entries: Vec<wgpu::BindGroupEntry> = (buffers.into_iter().enumerate())
            .map(|(binding, buffer)| wgpu::BindGroupEntry {
                binding: binding as u32,
                resource: buffer.as_entire_binding(),
            })
            .collect();
        self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some(label),
            layout,
            entries: &entries,
        })
    }

    /// `bytes` written into `buffer` at `offset` before the next submission.
    pub(crate) fn write(&self, buffer: &Buffer, offset: u64, bytes: &[u8]) {
        self.queue.write_buffer(buffer, offset, bytes);
    }

    /// An empty submission's encoder.
    pub(crate) fn encoder(&self) -> Encoder {
        Encoder(self.device.create_command_encoder(&Default::default()))
    }

    /// `encoder` submitted, `done` called once the device ends it.
    pub(crate) fn submit(&self, encoder: Encoder, done: impl FnOnce() + Send + 'static) {
        self.queue.submit([encoder.0.finish()]);
        self.queue.on_submitted_work_done(done);
    }

    /// `encoder` submitted, its end never asked for.
    pub(crate) fn send(&self, encoder: Encoder) {
        self.queue.submit([encoder.0.finish()]);
    }

    /// One look at the device, which takes no time: the callbacks of what it finished run.
    pub(crate) fn poll(&self) -> Result<(), String> {
        (self.device.poll(wgpu::PollType::Poll).map(drop)).map_err(|e| e.to_string())
    }

    /// The first `bytes` of `buffer` mapped for reading, `mapped` called with the outcome.
    pub(crate) fn map_read(
        &self,
        buffer: &Buffer,
        bytes: u64,
        mapped: impl FnOnce(Result<(), String>) + Send + 'static,
    ) {
        buffer.map_async(wgpu::MapMode::Read, ..bytes, move |outcome| {
            mapped(outcome.map_err(|e| e.to_string()))
        });
    }

    /// The first `bytes` of `buffer`, mapped, handed to `read`, then unmapped.
    pub(crate) fn read_mapped(
        &self,
        buffer: &Buffer,
        bytes: u64,
        read: &mut dyn FnMut(&[u8]),
    ) -> Result<(), String> {
        read(
            &buffer
                .get_mapped_range(..bytes)
                .map_err(|e| e.to_string())?,
        );
        buffer.unmap();
        Ok(())
    }

    /// The scopes of out-of-memory, internal and validation errors pushed, in that order.
    pub(crate) fn scopes(&self) -> Scopes {
        let filters = [
            wgpu::ErrorFilter::OutOfMemory,
            wgpu::ErrorFilter::Internal,
            wgpu::ErrorFilter::Validation,
        ];
        Scopes(filters.map(|filter| self.device.push_error_scope(filter)))
    }
}

impl Scopes {
    /// The scopes popped in turn, the last pushed first: the first error any caught.
    pub(crate) fn pop(self) -> Option<String> {
        let mut caught = None;
        for scope in self.0.into_iter().rev() {
            caught = caught.or(pollster::block_on(scope.pop()).map(|e| e.to_string()));
        }
        caught
    }
}

impl Encoder {
    /// `size` bytes of `from` at `from_at` copied into `to` at `to_at`.
    pub(crate) fn copy(&mut self, from: &Buffer, from_at: u64, to: &Buffer, to_at: u64, size: u64) {
        self.0.copy_buffer_to_buffer(from, from_at, to, to_at, size);
    }

    /// `pass` dispatched over `groups` workgroups, bound to `group`.
    pub(crate) fn dispatch(&mut self, pass: &Pipeline, group: &BindGroup, groups: u32) {
        let mut compute = self.0.begin_compute_pass(&Default::default());
        compute.set_pipeline(pass);
        compute.set_bind_group(0, group, &[]);
        compute.dispatch_workgroups(groups, 1, 1);
    }
}
