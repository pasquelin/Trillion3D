//! The phases a build is timed by, counted by whoever installs a clock (`install`): the compiler
//! charges them to the job that spends them (`trillion3d-compiler`, `support/perf.rs`). With none
//! installed — the browser's kernels, which have no clock — a timer costs nothing and counts
//! nothing.
use std::any::Any;
use std::sync::OnceLock;

/// The phase a timer feeds.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase {
    Weld,
    ClusterLevel0,
    Adjacency,
    Grouping,
    Locks,
    Simplify,
    Resplit,
}

/// What starts the installed clock's timer of a phase: the timer it returns counts until dropped.
pub type Clock = fn(Phase) -> Box<dyn Any>;

static CLOCK: OnceLock<Clock> = OnceLock::new();

/// Installs the clock every timer of the process starts; the first installed is kept.
pub fn install(clock: Clock) {
    let _ = CLOCK.set(clock);
}

/// Counts its lifetime under its phase on the installed clock, nothing without one.
pub struct Timer(#[allow(dead_code)] Option<Box<dyn Any>>);
impl Timer {
    pub fn new(phase: Phase) -> Self {
        Self(CLOCK.get().map(|clock| clock(phase)))
    }
}
