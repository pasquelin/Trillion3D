use super::bc7_search::{clamp_segment, interpolated, quant_bytes, texels_of, Moments, Texels};
use super::common::*;
use crate::BC7Settings;
use std::ops::Range;

#[derive(Default)]
struct Mode45Parameters {
    qep: [i32; 8],
    qblock: [u32; 2],
    aqep: [i32; 2],
    aqblock: [u32; 2],
    rotation: u32,
    swap: u32,
}

/// The block one rotation of modes 4 and 5 searches (`rotated`), and what every candidate of that
/// rotation reads of it.
struct Rotated {
    rotation: u32,
    block: [f32; 64],
    texels: Texels,
    /// The colours' segment before its quantisation: the same for either mode and either swap.
    segment: [f32; 8],
    /// The rotated channel's texels, searched on their own.
    channel: [f32; 16],
}

impl Rotated {
    const EMPTY: Self = Self {
        rotation: 0,
        block: [0.0; 64],
        texels: [[0; 4]; 16],
        segment: [0.0; 8],
        channel: [0.0; 16],
    };
}

/// What `mode` of the partitioned ones searches: its weights' bits, its subsets, its channels.
const fn shape(mode: usize) -> (u32, usize, usize) {
    let bits = if mode == 0 || mode == 1 { 3 } else { 2 };
    let pairs = if mode == 0 || mode == 2 { 3 } else { 2 };
    let channels = if mode == 7 { 4 } else { 3 };
    (bits, pairs, channels)
}

/// The partition of the rank `part` holds in `pairs` subsets.
const fn part_id(part: i32, pairs: usize) -> i32 {
    (part & 63) + if pairs == 3 { 64 } else { 0 }
}

pub(crate) struct BlockCompressorBC7<'a> {
    block: [f32; 64],
    /// The texels of the three colours, the fourth channel zero, and of all four.
    colours: Texels,
    texels: Texels,
    moments: Moments,
    /// The segments of the partitions a mode searches, by rank (`part_segments`).
    segments: [[f32; 24]; 64],
    data: [u32; 5],
    best_err: f32,
    opaque_err: f32,
    settings: &'a BC7Settings,
}

#[inline(always)]
const fn sq(x: f32) -> f32 {
    x * x
}

impl<'a> BlockCompressorBC7<'a> {
    pub(crate) fn new(settings: &'a BC7Settings) -> Self {
        Self {
            block: [0.0; 64],
            colours: [[0; 4]; 16],
            texels: [[0; 4]; 16],
            moments: Moments::ZERO,
            segments: [[0.0; 24]; 64],
            data: [0; 5],
            best_err: f32::INFINITY,
            opaque_err: 0.0,
            settings,
        }
    }

    pub(crate) fn load_block_interleaved_rgba(
        &mut self,
        rgba_data: &[u8],
        xx: usize,
        yy: usize,
        stride: usize,
    ) {
        for y in 0..4 {
            for x in 0..4 {
                let pixel_x = xx * 4 + x;
                let pixel_y = yy * 4 + y;

                let offset = pixel_y * stride + pixel_x * 4;

                let red = rgba_data[offset] as f32;
                let green = rgba_data[offset + 1] as f32;
                let blue = rgba_data[offset + 2] as f32;
                let alpha = rgba_data[offset + 3] as f32;

                self.block[y * 4 + x] = red;
                self.block[16 + y * 4 + x] = green;
                self.block[32 + y * 4 + x] = blue;
                self.block[48 + y * 4 + x] = alpha;
            }
        }
    }

    pub(crate) fn store_data(
        &self,
        blocks_buffer: &mut [u8],
        block_width: usize,
        xx: usize,
        yy: usize,
    ) {
        let offset = (yy * block_width + xx) * 16;

        for (index, &value) in self.data[..4].iter().enumerate() {
            let byte_offset = offset + index * 4;
            blocks_buffer[byte_offset] = value as u8;
            blocks_buffer[byte_offset + 1] = (value >> 8) as u8;
            blocks_buffer[byte_offset + 2] = (value >> 16) as u8;
            blocks_buffer[byte_offset + 3] = (value >> 24) as u8;
        }
    }

    fn unpack_to_byte(v: i32, bits: u32) -> i32 {
        let vv = v << (8 - bits);
        vv + (vv >> bits)
    }

    fn ep_quant0367(qep: &mut [i32], ep: &[f32], mode: usize, channels: usize) {
        let bits = if mode == 0 {
            4
        } else if mode == 7 {
            5
        } else {
            7
        };
        let levels = 1 << bits;
        let levels2 = levels * 2 - 1;

        // Trillion3D patch: the four channels side by side, each with `/ 255.0 * levels2` once.
        let ep: &[f32; 8] = ep[..8].try_into().expect("a subset's two ends");
        let qep: &mut [i32; 8] = (&mut qep[..8]).try_into().expect("a subset's two ends");
        for i in 0..2 {
            let mut scaled = [0.0; 4];
            for p in 0..4 {
                scaled[p] = ep[i * 4 + p] / 255.0;
            }
            for p in 0..4 {
                scaled[p] *= levels2 as f32;
            }

            let mut qep_b = [[0; 4]; 2];
            let mut ep_b = [[0.0; 4]; 2];
            for b in 0..2 {
                for p in 0..4 {
                    let v = ((scaled[p] - b as f32) / 2.0 + 0.5) as i32 * 2 + b as i32;
                    qep_b[b][p] = i32::clamp(v, b as i32, levels2 - 1 + b as i32);
                }
                for p in 0..4 {
                    ep_b[b][p] = match mode {
                        0 => Self::unpack_to_byte(qep_b[b][p], 5) as f32,
                        _ => qep_b[b][p] as f32,
                    };
                }
            }

            let mut err0 = 0.0;
            let mut err1 = 0.0;
            for p in 0..channels {
                err0 += sq(ep[i * 4 + p] - ep_b[0][p]);
                err1 += sq(ep[i * 4 + p] - ep_b[1][p]);
            }

            let kept = if err0 < err1 { 0 } else { 1 };
            for p in 0..4 {
                qep[i * 4 + p] = qep_b[kept][p];
            }
        }
    }

    fn ep_quant1(qep: &mut [i32], ep: &mut [f32]) {
        let mut qep_b = [0; 16];

        for b in 0..2 {
            for i in 0..8 {
                let v = ((ep[i] / 255.0 * 127.0 - b as f32) / 2.0 + 0.5) as i32 * 2 + b as i32;
                qep_b[b * 8 + i] = i32::clamp(v, b as i32, 126 + b as i32);
            }
        }

        // dequant
        let mut ep_b = [0.0; 16];
        for k in 0..16 {
            ep_b[k] = Self::unpack_to_byte(qep_b[k], 7) as f32;
        }

        let mut err0 = 0.0;
        let mut err1 = 0.0;
        for j in 0..2 {
            for p in 0..3 {
                err0 += sq(ep[j * 4 + p] - ep_b[j * 4 + p]);
                err1 += sq(ep[j * 4 + p] - ep_b[8 + j * 4 + p]);
            }
        }

        for i in 0..8 {
            qep[i] = if err0 < err1 { qep_b[i] } else { qep_b[8 + i] };
        }
    }

    fn ep_quant245(qep: &mut [i32], ep: &[f32], mode: usize) {
        let bits = if mode == 5 { 7 } else { 5 };

        let levels = 1 << bits;

        for i in 0..8 {
            let v = (ep[i] / 255.0 * (levels - 1) as f32 + 0.5) as i32;
            qep[i] = i32::clamp(v, 0, levels - 1);
        }
    }

    fn ep_quant(qep: &mut [i32], ep: &mut [f32], mode: usize, channels: usize) {
        const PAIRS_TABLE: [usize; 8] = [3, 2, 3, 2, 1, 1, 1, 2];
        let pairs = PAIRS_TABLE[mode];

        if mode == 0 || mode == 3 || mode == 6 || mode == 7 {
            for i in 0..pairs {
                Self::ep_quant0367(&mut qep[i * 8..], &ep[i * 8..], mode, channels);
            }
        } else if mode == 1 {
            for i in 0..pairs {
                Self::ep_quant1(&mut qep[i * 8..], &mut ep[i * 8..]);
            }
        } else if mode == 2 || mode == 4 || mode == 5 {
            for i in 0..pairs {
                Self::ep_quant245(&mut qep[i * 8..], &ep[i * 8..], mode);
            }
        }
    }

    fn ep_dequant(ep: &mut [f32], qep: &[i32], mode: usize) {
        const PAIRS_TABLE: [usize; 8] = [3, 2, 3, 2, 1, 1, 1, 2];
        let pairs = PAIRS_TABLE[mode];

        // mode 3, 6 are 8-bit
        if mode == 3 || mode == 6 {
            for i in 0..8 * pairs {
                ep[i] = qep[i] as f32;
            }
        } else if mode == 1 || mode == 5 {
            for i in 0..8 * pairs {
                ep[i] = Self::unpack_to_byte(qep[i], 7) as f32;
            }
        } else if mode == 0 || mode == 2 || mode == 4 {
            for i in 0..8 * pairs {
                ep[i] = Self::unpack_to_byte(qep[i], 5) as f32;
            }
        } else if mode == 7 {
            for i in 0..8 * pairs {
                ep[i] = Self::unpack_to_byte(qep[i], 6) as f32;
            }
        }
    }

    fn ep_quant_dequant(qep: &mut [i32], ep: &mut [f32], mode: usize, channels: usize) {
        Self::ep_quant(qep, ep, mode, channels);
        Self::ep_dequant(ep, qep, mode);
    }

    fn opt_channel(
        &self,
        qblock: &mut [u32; 2],
        qep: &mut [i32; 2],
        channel_block: &[f32; 16],
        bits: u32,
        epbits: u32,
    ) -> f32 {
        let mut ep = [255.0, 0.0];

        for k in 0..16 {
            ep[0] = f32::min(ep[0], channel_block[k]);
            ep[1] = f32::max(ep[1], channel_block[k]);
        }

        Self::channel_quant_dequant(qep, &mut ep, epbits);
        let mut err = Self::channel_opt_quant(qblock, channel_block, bits, &ep);

        // Refine
        let refine_iterations = self.settings.refine_iterations_channel;
        for _ in 0..refine_iterations {
            let before = *qblock;
            Self::channel_opt_endpoints(&mut ep, channel_block, bits, *qblock);
            Self::channel_quant_dequant(qep, &mut ep, epbits);
            err = Self::channel_opt_quant(qblock, channel_block, bits, &ep);
            if *qblock == before {
                // The same weights: every round left would give this one's endpoints.
                break;
            }
        }

        err
    }

    fn channel_quant_dequant(qep: &mut [i32; 2], ep: &mut [f32; 2], epbits: u32) {
        let elevels = 1 << epbits;

        for i in 0..2 {
            let v = (ep[i] / 255.0 * (elevels - 1) as f32 + 0.5) as i32;
            qep[i] = i32::clamp(v, 0, elevels - 1);
            ep[i] = Self::unpack_to_byte(qep[i], epbits) as f32;
        }
    }

    fn channel_opt_quant(
        qblock: &mut [u32; 2],
        channel_block: &[f32; 16],
        bits: u32,
        ep: &[f32; 2],
    ) -> f32 {
        let levels = 1 << bits;

        qblock[0] = 0;
        qblock[1] = 0;

        // Trillion3D patch: the endpoints and the texels are whole numbers, so is every error, and
        // each weight's value is made once (`bc7_search.rs`).
        let (low, high) = (ep[0] as i32, ep[1] as i32);
        let mut values = [0; 16];
        for q in 0..levels {
            values[q as usize] = interpolated(low, high - low, get_unquant_value(bits, q));
        }
        let span = ep[1] - ep[0] + 0.001;

        let mut total_err = 0;

        for k in 0..16 {
            let proj = (channel_block[k] - ep[0]) / span;

            let q1 = (proj * levels as f32 + 0.5) as i32;
            let q1_clamped = i32::clamp(q1, 1, levels - 1);

            let texel = channel_block[k] as i32;
            let near = values[q1_clamped as usize - 1] - texel;
            let far = values[q1_clamped as usize] - texel;
            let (err0, err1) = (near * near, far * far);

            let best_err = if err0 < err1 { err0 } else { err1 };

            let best_q = if err0 < err1 {
                q1_clamped - 1
            } else {
                q1_clamped
            };

            qblock[k / 8] |= (best_q as u32) << (4 * (k % 8));
            total_err += best_err;
        }

        total_err as f32
    }

    fn channel_opt_endpoints(
        ep: &mut [f32; 2],
        channel_block: &[f32; 16],
        bits: u32,
        qblock: [u32; 2],
    ) {
        let levels = 1 << bits;

        let mut atb1 = 0.0;
        let mut sum_q = 0.0;
        let mut sum_qq = 0.0;
        let mut sum = 0.0;

        for k1 in 0..2 {
            let mut qbits_shifted = qblock[k1];
            for k2 in 0..8 {
                let k = k1 * 8 + k2;
                let q = (qbits_shifted & 15) as f32;
                qbits_shifted >>= 4;

                let x = (levels - 1) as f32 - q;

                sum_q += q;
                sum_qq += q * q;

                sum += channel_block[k];
                atb1 += x * channel_block[k];
            }
        }

        let atb2 = (levels - 1) as f32 * sum - atb1;

        let cxx = 16.0 * sq((levels - 1) as f32) - 2.0 * (levels - 1) as f32 * sum_q + sum_qq;
        let cyy = sum_qq;
        let cxy = (levels - 1) as f32 * sum_q - sum_qq;
        let scale = (levels - 1) as f32 / (cxx * cyy - cxy * cxy);

        ep[0] = (atb1 * cyy - atb2 * cxy) * scale;
        ep[1] = (atb2 * cxx - atb1 * cxy) * scale;

        ep[0] = f32::clamp(ep[0], 0.0, 255.0);
        ep[1] = f32::clamp(ep[1], 0.0, 255.0);

        if f32::abs(cxx * cyy - cxy * cxy) < 0.001 {
            ep[0] = sum / 16.0;
            ep[1] = ep[0];
        }
    }

    pub(crate) fn block_segment(ep: &mut [f32], block: &[f32; 64], mask: u32, channels: usize) {
        block_segment_core(ep, block, mask, channels);
        clamp_segment(ep, channels);
    }

    fn bc7_code_mode01237(
        &mut self,
        qep: &mut [i32; 24],
        qblock: [u32; 2],
        part_id: i32,
        mode: usize,
    ) {
        let bits = if mode == 0 || mode == 1 { 3 } else { 2 };
        let pairs = if mode == 0 || mode == 2 { 3 } else { 2 };
        let channels = if mode == 7 { 4 } else { 3 };

        let flips = bc7_code_apply_swap_mode01237(qep, qblock, mode, part_id);

        self.data = [0; 5];
        let mut pos = 0;

        // Mode 0-3, 7
        put_bits(&mut self.data, &mut pos, (mode + 1) as u32, 1 << mode);

        // Partition
        if mode == 0 {
            put_bits(&mut self.data, &mut pos, 4, (part_id & 15) as u32);
        } else {
            put_bits(&mut self.data, &mut pos, 6, (part_id & 63) as u32);
        }

        // Endpoints
        for p in 0..channels {
            for j in 0..pairs * 2 {
                if mode == 0 {
                    put_bits(&mut self.data, &mut pos, 4, (qep[j * 4 + p] as u32) >> 1);
                } else if mode == 1 {
                    put_bits(&mut self.data, &mut pos, 6, (qep[j * 4 + p] as u32) >> 1);
                } else if mode == 2 {
                    put_bits(&mut self.data, &mut pos, 5, qep[j * 4 + p] as u32);
                } else if mode == 3 {
                    put_bits(&mut self.data, &mut pos, 7, (qep[j * 4 + p] as u32) >> 1);
                } else if mode == 7 {
                    put_bits(&mut self.data, &mut pos, 5, (qep[j * 4 + p] as u32) >> 1);
                }
            }
        }

        // P bits
        if mode == 1 {
            for j in 0..2 {
                put_bits(&mut self.data, &mut pos, 1, (qep[j * 8] as u32) & 1);
            }
        }

        if mode == 0 || mode == 3 || mode == 7 {
            for j in 0..pairs * 2 {
                put_bits(&mut self.data, &mut pos, 1, (qep[j * 4] as u32) & 1);
            }
        }

        // Quantized values
        bc7_code_qblock(&mut self.data, &mut pos, qblock, bits, flips);
        bc7_code_adjust_skip_mode01237(&mut self.data, mode, part_id);
    }

    fn bc7_code_mode45(&mut self, params: &Mode45Parameters, mode: usize) {
        let mut qep = params.qep;
        let mut qblock = params.qblock;
        let mut aqep = params.aqep;
        let mut aqblock = params.aqblock;
        let rotation = params.rotation;
        let swap = params.swap;

        let bits = 2;
        let abits = if mode == 4 { 3 } else { 2 };
        let epbits = if mode == 4 { 5 } else { 7 };
        let aepbits = if mode == 4 { 6 } else { 8 };

        if swap == 0 {
            bc7_code_apply_swap_mode456(&mut qep, 4, &mut qblock, bits);
            bc7_code_apply_swap_mode456(&mut aqep, 1, &mut aqblock, abits);
        } else {
            std::mem::swap(&mut qblock, &mut aqblock);

            bc7_code_apply_swap_mode456(&mut aqep, 1, &mut qblock, bits);
            bc7_code_apply_swap_mode456(&mut qep, 4, &mut aqblock, abits);
        }

        // Clear state data
        self.data = [0; 5];
        let mut pos = 0;

        // Mode 4-5
        put_bits(&mut self.data, &mut pos, (mode + 1) as u32, 1 << mode);

        // Rotation
        put_bits(&mut self.data, &mut pos, 2, (rotation + 1) & 3);

        if mode == 4 {
            put_bits(&mut self.data, &mut pos, 1, swap);
        }

        // Endpoints
        for p in 0..3 {
            put_bits(&mut self.data, &mut pos, epbits, qep[p] as u32);
            put_bits(&mut self.data, &mut pos, epbits, qep[4 + p] as u32);
        }

        // Alpha endpoints
        put_bits(&mut self.data, &mut pos, aepbits, aqep[0] as u32);
        put_bits(&mut self.data, &mut pos, aepbits, aqep[1] as u32);

        // Quantized values
        bc7_code_qblock(&mut self.data, &mut pos, qblock, bits, 0);
        bc7_code_qblock(&mut self.data, &mut pos, aqblock, abits, 0);
    }

    fn bc7_code_mode6(&mut self, qep: &mut [i32], qblock: &mut [u32; 2]) {
        bc7_code_apply_swap_mode456(qep, 4, qblock, 4);

        self.data = [0; 5];
        let mut pos = 0;

        // Mode 6
        put_bits(&mut self.data, &mut pos, 7, 64);

        // Endpoints
        for p in 0..4 {
            put_bits(&mut self.data, &mut pos, 7, (qep[p] as u32) >> 1);
            put_bits(&mut self.data, &mut pos, 7, (qep[4 + p] as u32) >> 1);
        }

        // P bits
        put_bits(&mut self.data, &mut pos, 1, (qep[0] as u32) & 1);
        put_bits(&mut self.data, &mut pos, 1, (qep[4] as u32) & 1);

        // Quantized values
        bc7_code_qblock(&mut self.data, &mut pos, *qblock, 4, 0);
    }

    /// The texels a line of `channels` channels reads.
    fn texels_of_channels(&self, channels: usize) -> &Texels {
        match channels {
            3 => &self.colours,
            _ => &self.texels,
        }
    }

    /// The segments of the partitions at `ranks` of `part_list`, kept by rank for `mode` and every
    /// mode that reads the same (`bc7_enc_mode01237`).
    fn part_segments(&mut self, mode: usize, part_list: &[i32; 64], ranks: Range<usize>) {
        let (_, pairs, channels) = shape(mode);
        let slots = self.segments[ranks.clone()].iter_mut();
        let items = (part_list[ranks].iter().zip(slots)).flat_map(|(&part, segment)| {
            let id = part_id(part, pairs);
            let subsets = segment.chunks_exact_mut(8).take(pairs).enumerate();
            subsets.map(move |(j, ep)| (get_pattern_mask(id, j as u32), ep))
        });
        self.moments.segments(&self.block, channels, items);
    }

    /// `mode` over the first `part_count` partitions of `part_list`, whose segments are made
    /// (`part_segments`).
    fn bc7_enc_mode01237(&mut self, mode: usize, part_list: &[i32; 64], part_count: usize) {
        if part_count == 0 || self.perfect() {
            return;
        }

        let (bits, pairs, channels) = shape(mode);
        let texels = self.texels_of_channels(channels);

        let mut best_qep = [0; 24];
        let mut best_qblock = [0; 2];
        let mut best_part_id = -1;
        let mut best_err = f32::INFINITY;

        for (rank, &part) in part_list[..part_count].iter().enumerate() {
            let id = part_id(part, pairs);

            let mut ep = self.segments[rank];
            let mut qep = [0; 24];
            let mut qblock = [0; 2];
            Self::ep_quant_dequant(&mut qep, &mut ep, mode, channels);
            let subsets = (&ep[..], get_pattern(id), pairs);
            let err = quant_bytes(&mut qblock, texels, (bits, channels), subsets, best_err);

            if err < best_err {
                best_qep[..(8 * pairs)].copy_from_slice(&qep[..(8 * pairs)]);
                best_qblock.copy_from_slice(&qblock);

                best_part_id = id;
                best_err = err;
            }
        }

        let refine_iterations = self.settings.refine_iterations[mode];
        for _ in 0..refine_iterations {
            let mut ep = [0.0; 24];
            for j in 0..pairs {
                let mask = get_pattern_mask(best_part_id, j as u32);
                opt_endpoints(
                    &mut ep[j * 8..],
                    &self.block,
                    bits,
                    best_qblock,
                    mask,
                    channels,
                );
            }

            let mut qep = [0; 24];
            let mut qblock = [0; 2];

            Self::ep_quant_dequant(&mut qep, &mut ep, mode, channels);

            let subsets = (&ep[..], get_pattern(best_part_id), pairs);
            let err = quant_bytes(&mut qblock, texels, (bits, channels), subsets, best_err);

            if err < best_err {
                best_qep[..(8 * pairs)].copy_from_slice(&qep[..(8 * pairs)]);
                best_qblock.copy_from_slice(&qblock);

                best_err = err;
            } else {
                // Nothing moved: the next round would start from the same weights.
                break;
            }
        }

        if mode != 7 {
            best_err += self.opaque_err;
        }

        if best_err < self.best_err {
            self.best_err = best_err;
            self.bc7_code_mode01237(&mut best_qep, best_qblock, best_part_id, mode);
        }
    }

    fn bc7_enc_mode02(&mut self) {
        let part_list: [i32; 64] = std::array::from_fn(|part| part as i32);

        // Trillion3D patch: mode 2 reads mode 0's sixteen partitions first, of the same channels.
        self.part_segments(0, &part_list, 0..16);
        self.bc7_enc_mode01237(0, &part_list, 16);

        if self.settings.skip_mode2 == 0 {
            self.part_segments(2, &part_list, 16..64);
            self.bc7_enc_mode01237(2, &part_list, 64);
        }
    }

    /// The 64 partitions of two subsets, the `count` of least bound first, each `part` the rank a
    /// partition is and its bound.
    fn ranked_parts(&self, channels: usize, count: usize) -> [i32; 64] {
        let bounds = self.moments.split_bounds(channels);
        let mut part_list = std::array::from_fn(|part| part as i32 + bounds[part] * 64);
        partial_sort_list(&mut part_list, 64, count as u32);
        part_list
    }

    fn bc7_enc_mode13(&mut self) {
        let mode1 = self.settings.fast_skip_threshold_mode1 as usize;
        let mode3 = self.settings.fast_skip_threshold_mode3 as usize;
        if mode1 == 0 && mode3 == 0 {
            return;
        }

        let partial_count = usize::max(mode1, mode3);
        let part_list = self.ranked_parts(3, partial_count);

        // Trillion3D patch: modes 1 and 3 read the same partitions, of the same three channels.
        self.part_segments(1, &part_list, 0..partial_count);
        self.bc7_enc_mode01237(1, &part_list, mode1);
        self.bc7_enc_mode01237(3, &part_list, mode3);
    }

    /// The block as rotation `rotation` of modes 4 and 5 searches it.
    fn rotated(&self, rotation: u32) -> Rotated {
        let mut block = [0.0; 64];

        for k in 0..16 {
            for p in 0..3 {
                block[k + p * 16] = self.block[k + p * 16];
            }

            if rotation < 3 {
                // Apply channel rotation
                if self.settings.channels == 4 {
                    block[k + rotation as usize * 16] = self.block[k + 3 * 16];
                }
                if self.settings.channels == 3 {
                    block[k + rotation as usize * 16] = 255.0;
                }
            }
        }

        let mut segment = [0.0; 8];
        Self::block_segment(&mut segment, &block, 0xFFFFFFFF, 3);

        Rotated {
            rotation,
            block,
            texels: texels_of(&block),
            segment,
            channel: std::array::from_fn(|k| self.block[k + rotation as usize * 16]),
        }
    }

    /// One line of the block, `ep` its segment, refined as `mode` does: its weights and its error,
    /// `ep` and `qep` as they end, or an error of at least `best`, which only the last round's can
    /// be held to: every round before feeds the next. The block and its texels are `searched`.
    fn refine_line(
        &self,
        (mode, bits, channels): (usize, u32, usize),
        (block, texels): (&[f32; 64], &Texels),
        (ep, qep): (&mut [f32; 8], &mut [i32; 8]),
        best: f32,
    ) -> ([u32; 2], f32) {
        Self::ep_quant_dequant(qep, ep, mode, channels);

        let rounds = self.settings.refine_iterations[mode];
        let quant = |qblock: &mut [u32; 2], ep: &[f32; 8], round| {
            let limit = if round == rounds { best } else { f32::INFINITY };
            quant_bytes(qblock, texels, (bits, channels), (&ep[..], 0, 1), limit)
        };

        let mut qblock = [0; 2];
        let mut err = quant(&mut qblock, ep, 0);

        for round in 1..=rounds {
            let before = qblock;
            opt_endpoints(ep, block, bits, qblock, 0xFFFFFFFF, channels);
            Self::ep_quant_dequant(qep, ep, mode, channels);
            err = quant(&mut qblock, ep, round);
            if qblock == before {
                // The same weights: every round left would give this one's endpoints.
                break;
            }
        }

        (qblock, err)
    }

    fn bc7_enc_mode45_candidate(
        &self,
        (best_candidate, best_err): (&mut Mode45Parameters, &mut f32),
        (mode, swap): (usize, u32),
        rotated: &Rotated,
    ) {
        if *best_err == 0.0 {
            return;
        }

        let mut bits = 2;
        let mut abits = 2;
        let mut aepbits = 8;

        if mode == 4 {
            abits = 3;
            aepbits = 6;
        }

        // (mode 4)
        if swap == 1 {
            bits = 3;
            abits = 2;
        }

        let mut ep = rotated.segment;
        let mut qep = [0; 8];
        let (qblock, mut err) = self.refine_line(
            (mode, bits, 3),
            (&rotated.block, &rotated.texels),
            (&mut ep, &mut qep),
            *best_err,
        );

        // The channel's error only adds to it.
        if err >= *best_err {
            return;
        }

        // Encoding selected channel
        let mut aqep = [0; 2];
        let mut aqblock = [0; 2];

        err += self.opt_channel(&mut aqblock, &mut aqep, &rotated.channel, abits, aepbits);

        if err < *best_err {
            best_candidate.qep.copy_from_slice(&qep[..8]);
            best_candidate.qblock.copy_from_slice(&qblock);
            best_candidate.aqblock.copy_from_slice(&aqblock);
            best_candidate.aqep.copy_from_slice(&aqep);
            best_candidate.rotation = rotated.rotation;
            best_candidate.swap = swap;
            *best_err = err;
        }
    }

    fn bc7_enc_mode45(&mut self) {
        let mut best_candidate = Mode45Parameters::default();
        let mut best_err = self.best_err;

        // Trillion3D patch: mode 4, its swap, and mode 5 search one rotation's colours alike.
        let chosen = self.settings.mode45_channel0..self.settings.channels;
        let mut rotations = [Rotated::EMPTY; 4];
        for p in chosen.clone() {
            rotations[p as usize] = self.rotated(p);
        }

        for p in chosen.clone() {
            for swap in 0..2 {
                self.bc7_enc_mode45_candidate(
                    (&mut best_candidate, &mut best_err),
                    (4, swap),
                    &rotations[p as usize],
                );
            }
        }

        // Mode 4
        if best_err < self.best_err {
            self.best_err = best_err;
            self.bc7_code_mode45(&best_candidate, 4);
        }

        for p in chosen {
            self.bc7_enc_mode45_candidate(
                (&mut best_candidate, &mut best_err),
                (5, 0),
                &rotations[p as usize],
            );
        }

        // Mode 5
        if best_err < self.best_err {
            self.best_err = best_err;
            self.bc7_code_mode45(&best_candidate, 5);
        }
    }

    fn bc7_enc_mode6(&mut self) {
        const MODE: usize = 6;
        const BITS: u32 = 4;
        let channels = self.settings.channels as usize;

        let mut ep = [0.0; 8];
        self.moments.whole_segment(&self.block, channels, &mut ep);

        if self.settings.channels == 3 {
            ep[3] = 255.0;
            ep[7] = 255.0;
        }

        let mut qep = [0; 8];
        let (mut qblock, err) = self.refine_line(
            (MODE, BITS, channels),
            (&self.block, self.texels_of_channels(channels)),
            (&mut ep, &mut qep),
            self.best_err,
        );

        if err < self.best_err {
            self.best_err = err;
            self.bc7_code_mode6(&mut qep, &mut qblock);
        }
    }

    fn bc7_enc_mode7(&mut self) {
        let count = self.settings.fast_skip_threshold_mode7 as usize;
        if count == 0 || self.perfect() {
            return;
        }

        let part_list = self.ranked_parts(self.settings.channels as usize, count);
        self.part_segments(7, &part_list, 0..count);
        self.bc7_enc_mode01237(7, &part_list, count);
    }

    /// Trillion3D patch: whether the best is exact. Every mode must beat it strictly, and no error
    /// is under zero, so nothing left to search can be kept.
    fn perfect(&self) -> bool {
        self.best_err == 0.0
    }

    pub(crate) fn compress_block_bc7_core(&mut self) {
        self.texels = texels_of(&self.block);
        self.colours = self.texels.map(|[r, g, b, _]| [r, g, b, 0]);
        self.moments.fill(&self.texels);

        let open = |step: &Self, selection: usize| {
            step.settings.mode_selection[selection] != 0 && !step.perfect()
        };
        if open(self, 0) {
            self.bc7_enc_mode02();
        }
        if open(self, 1) {
            self.bc7_enc_mode13();
            self.bc7_enc_mode7();
        }
        if open(self, 2) {
            self.bc7_enc_mode45();
        }
        if open(self, 3) {
            self.bc7_enc_mode6();
        }
    }

    pub(crate) fn compute_opaque_err(&mut self) {
        self.opaque_err = if self.settings.channels == 3 {
            0.0
        } else {
            let mut err = 0.0;
            for k in 0..16 {
                err += sq(self.block[48 + k] - 255.0);
            }
            err
        };
    }
}
