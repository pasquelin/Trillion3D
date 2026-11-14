//! A field kept in the compile cache with the HLOD cell's actors it was built of
//! (`hlod/chain/builds/stored.rs`): every number as it is held, its owner named again when it is
//! read back, so the field read is the field built, to the bit.
use super::abi::DISTANCE_FIELD_MIPS;
use super::build::{Field, Mip};
use super::encode::{Owner, Placed};
use crate::support::derived::record::{Fields, Record};

impl Placed {
    /// The bytes of the field, its owner left out.
    pub(crate) fn stored(&self) -> Vec<u8> {
        let field = &self.field;
        let mut record = Record::default();
        field
            .low
            .iter()
            .chain(&field.high)
            .for_each(|&v| record.f64(v));
        record.flag(field.two_sided);
        record.size(field.mips.len());
        for mip in &field.mips {
            mip.bricks.iter().for_each(|&b| record.size(b));
            (mip.scale_bias
                .iter()
                .chain(&mip.uv_scale)
                .chain(&mip.uv_add))
            .for_each(|&v| record.f64(v));
            record.u32s(&mip.indirection);
            record.bytes(&mip.voxels);
        }
        record.option(field.on_cpu.as_deref(), Record::text);
        record.size(field.remeasured);
        record.into_bytes()
    }

    /// The field `bytes` hold (`stored`), standing for `owner`; none when they are not a field — one
    /// of `DISTANCE_FIELD_MIPS` mips, as every field is built and its file record holds.
    pub(crate) fn from_stored(owner: Owner, bytes: &[u8]) -> Option<Self> {
        let mut fields = Fields::new(bytes);
        let low = fields.array(Fields::f64)?;
        let high = fields.array(Fields::f64)?;
        let two_sided = fields.flag()?;
        let mips = fields.list(1, |fields| {
            Some(Mip {
                bricks: fields.array(Fields::size)?,
                scale_bias: fields.array(Fields::f64)?,
                uv_scale: fields.array(Fields::f64)?,
                uv_add: fields.array(Fields::f64)?,
                indirection: fields.u32s()?,
                voxels: fields.bytes()?,
            })
        })?;
        let on_cpu = fields.option(Fields::text)?;
        let remeasured = fields.size()?;
        let field = Field {
            low,
            high,
            two_sided,
            mips,
            on_cpu,
            remeasured,
        };
        (fields.done() && field.mips.len() == DISTANCE_FIELD_MIPS).then_some(Self { owner, field })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A field of `count` mips, each its own.
    fn with_mips(count: usize) -> Placed {
        let mip = |k: usize| Mip {
            bricks: [2, 1, 3 + k],
            scale_bias: [0.5, -1.0 / 3.0],
            uv_scale: [1.0, 2.0, f64::MIN_POSITIVE],
            uv_add: [0.0, -0.0, 7.5],
            indirection: vec![0, u32::MAX, 1],
            voxels: vec![9 + k as u8; 1024],
        };
        Placed {
            owner: Owner::HlodCell(4),
            field: Field {
                low: [-1.0, 0.0, 2.5],
                high: [3.0, 4.0, 5.0],
                two_sided: true,
                mips: (0..count).map(mip).collect(),
                on_cpu: Some("no GPU".into()),
                remeasured: 11,
            },
        }
    }

    // Behaviour: a field read back is the field stored, its file record and its mips' data the
    // same bytes, its owner the one it is read for; bytes cut short are refused, and so is a field
    // of fewer mips than the file's record holds.
    #[test]
    fn a_stored_field_reads_back_whole() {
        let placed = with_mips(DISTANCE_FIELD_MIPS);
        let bytes = placed.stored();
        let back = Placed::from_stored(Owner::HlodCell(9), &bytes).expect("whole");
        assert_eq!(back.owner, Owner::HlodCell(9));
        assert_eq!(back.stored(), bytes);
        let renamed = Placed {
            owner: Owner::HlodCell(9),
            ..placed
        };
        assert_eq!(
            super::super::encode::encode(&[back]),
            super::super::encode::encode(&[renamed])
        );
        assert!(Placed::from_stored(Owner::HlodCell(9), &bytes[..bytes.len() - 1]).is_none());
        let fewer = with_mips(DISTANCE_FIELD_MIPS - 1).stored();
        assert!(Placed::from_stored(Owner::HlodCell(9), &fewer).is_none());
    }
}
