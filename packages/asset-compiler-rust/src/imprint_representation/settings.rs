//! How one mesh's imprints are built, every setting resolved (`meshBuild`: `maxMeshImprints`,
//! `meshImprintMinDensity`, `meshImprintNormalThreshold`, read by `compiler::args::mesh_build`).
use crate::shared_math::abi::{
    DEFAULT_MAX_MESH_IMPRINTS, DEFAULT_MESH_IMPRINT_MIN_DENSITY,
    DEFAULT_MESH_IMPRINT_NORMAL_THRESHOLD,
};

/// One mesh's imprint settings.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct ImprintSettings {
    /// The most imprints the mesh keeps (`maxMeshImprints`); 0 builds none.
    pub max_imprints: u32,
    /// How much of its box's face an imprint's surfels must fill to be kept (`meshImprintMinDensity`),
    /// from 0 to 1.
    pub min_density: f64,
    /// How squarely a surface must face an imprint's direction, as the cosine of the angle between
    /// them, to be covered by that imprint (`meshImprintNormalThreshold`), from 0 to 1.
    pub normal_threshold: f64,
}

impl Default for ImprintSettings {
    fn default() -> Self {
        Self {
            max_imprints: DEFAULT_MAX_MESH_IMPRINTS,
            min_density: DEFAULT_MESH_IMPRINT_MIN_DENSITY,
            normal_threshold: DEFAULT_MESH_IMPRINT_NORMAL_THRESHOLD,
        }
    }
}

impl ImprintSettings {
    /// Whether imprints are built for the mesh: the most it keeps is above 0.
    pub(crate) fn builds(&self) -> bool {
        self.max_imprints > 0
    }
}
