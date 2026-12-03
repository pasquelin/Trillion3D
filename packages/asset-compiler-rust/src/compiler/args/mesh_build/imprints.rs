//! The mesh imprints settings of a mesh's build (`meshBuild`, `MeshImprintsSettingsWire`): the most imprints
//! it keeps, how much of an imprint's box its surfaces must fill and how squarely they must face it
//! (`imprint_representation::ImprintSettings`). Each source names them as it names the others
//! (`mesh_build.rs`).
use crate::compiler::args::reader::Reader;
use crate::imprint_representation::ImprintSettings;
use crate::shared_math::abi::{
    MAX_MESH_IMPRINTS, MAX_MESH_IMPRINTS_SETTING, MESH_IMPRINT_MIN_DENSITY_SETTING,
    MESH_IMPRINT_NORMAL_THRESHOLD_SETTING,
};
use crate::Result;

/// The imprint settings one source names, each none where it names none.
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct NamedImprints {
    max_imprints: Option<u32>,
    min_density: Option<f64>,
    normal_threshold: Option<f64>,
}

impl NamedImprints {
    /// The settings `read` holds: the most imprints a whole number from 0 to `MAX_MESH_IMPRINTS`, the
    /// density and the threshold numbers from 0 to 1.
    pub(super) fn of(read: &Reader<'_>) -> Result<Self> {
        let takes = format!("a whole number from 0 to {MAX_MESH_IMPRINTS}");
        let share = |key: &str| read.number(key, (0.0, 1.0), "a number from 0 to 1");
        Ok(Self {
            max_imprints: (read.whole(
                MAX_MESH_IMPRINTS_SETTING,
                (0, i64::from(MAX_MESH_IMPRINTS)),
                &takes,
            )?)
            .map(|n| n as u32),
            min_density: share(MESH_IMPRINT_MIN_DENSITY_SETTING)?,
            normal_threshold: share(MESH_IMPRINT_NORMAL_THRESHOLD_SETTING)?,
        })
    }

    /// These settings, each that names none taken from `lower`.
    pub(super) fn or(self, lower: Self) -> Self {
        Self {
            max_imprints: self.max_imprints.or(lower.max_imprints),
            min_density: self.min_density.or(lower.min_density),
            normal_threshold: self.normal_threshold.or(lower.normal_threshold),
        }
    }

    /// Every setting, the default where none was named.
    pub(super) fn resolved(self) -> ImprintSettings {
        let default = ImprintSettings::default();
        ImprintSettings {
            max_imprints: self.max_imprints.unwrap_or(default.max_imprints),
            min_density: self.min_density.unwrap_or(default.min_density),
            normal_threshold: self.normal_threshold.unwrap_or(default.normal_threshold),
        }
    }
}

impl super::MeshBuildOptions {
    /// The imprint settings of the cells an HLOD layer builds: the job's own `meshBuild` ones, the
    /// default where it names none — a cell's actors are new meshes, which no rule or `extras`
    /// names.
    pub(crate) fn hlod_imprints(&self) -> ImprintSettings {
        self.rules.scene.imprints.resolved()
    }
}
