//! Why a group stalls, and the group tally per outcome, level by level, as published in the DAG
//! report.

/// Why a group did not produce a coarser level. It makes no cluster and is kept as no group: its
/// children are passed up as they are, grouped again at the next level or the DAG's roots
/// (`levels.rs`).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum StallCause {
    /// No target cluster size down to half a cluster re-splits what the simplifier left into the
    /// group's parents, or the simplifier merged positions of the border a cut made of the mesh to
    /// reach one (`Border::holds_cut`).
    Unreducible,
}
impl StallCause {
    /// Every cause, in the order the tally counts them.
    pub const ALL: [StallCause; 1] = [Self::Unreducible];
    /// The name the report, the CLI and the corpus give the cause, and the key the tally's JSON
    /// counts it under.
    pub fn name(self) -> &'static str {
        match self {
            Self::Unreducible => "unreducible",
        }
    }
}

/// A stalled group: its cause and the three counts that explain it, over its live triangles.
/// `seam` counts the positions the group uses under several (position, texture coordinate)
/// copies, `locked` those its border locks — another group of the level also uses them, or the
/// border a cut made of the mesh holds them (`border::cut_border`) —, `islands` the connected
/// components of its triangles once copies sharing position and texture coordinates are one.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct GroupOutcome {
    pub cause: StallCause,
    pub triangles: usize,
    pub seam: usize,
    pub locked: usize,
    pub islands: usize,
}

/// Per-level tally of group outcomes, reported by the compiler so a stalled DAG is visible: the
/// groups reduced, and the stalled ones per cause (`StallCause as usize`).
#[derive(Clone, Copy, Default, Debug)]
pub struct GroupTally {
    pub reduced: usize,
    pub stalled: [usize; StallCause::ALL.len()],
}
impl GroupTally {
    /// Tally in JSON, one key per outcome: single form written by report and warning,
    /// so added field missing nowhere. The native compiler's alone: the browser writes no report.
    #[cfg(not(all(target_arch = "wasm32", target_os = "unknown")))]
    pub fn json(&self) -> serde_json::Value {
        let mut out = serde_json::Map::new();
        out.insert("reduced".into(), self.reduced.into());
        for cause in StallCause::ALL {
            out.insert(cause.name().into(), self.stalled[cause as usize].into());
        }
        serde_json::Value::Object(out)
    }
    /// Sum of multiple levels, outcome by outcome.
    pub fn total(tallies: &[GroupTally]) -> GroupTally {
        tallies.iter().fold(GroupTally::default(), |mut a, t| {
            a.reduced += t.reduced;
            a.stalled
                .iter_mut()
                .zip(t.stalled)
                .for_each(|(x, y)| *x += y);
            a
        })
    }
    pub(super) fn record(&mut self, cause: StallCause) {
        self.stalled[cause as usize] += 1;
    }
}

/// A stalled group and the level it was built for, as the report lists it.
#[derive(Clone, Copy, Debug)]
pub struct DagStall {
    pub level: usize,
    pub outcome: GroupOutcome,
}
impl DagStall {
    /// The stall as the report lists it, the native compiler's alone.
    #[cfg(not(all(target_arch = "wasm32", target_os = "unknown")))]
    pub fn json(&self) -> serde_json::Value {
        let o = &self.outcome;
        serde_json::json!({
            "level": self.level,
            "cause": o.cause.name(),
            "triangles": o.triangles,
            "seamVertices": o.seam,
            "lockedVertices": o.locked,
            "uvIslands": o.islands,
        })
    }
}
