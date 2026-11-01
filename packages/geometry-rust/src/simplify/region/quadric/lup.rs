//! The dense solver of the quadrics: LU factorisation with partial pivoting, a solve and its
//! iterative refinement.

/// LU factorisation with partial pivoting of the `N × N` `a`, in place; false when a pivot falls
/// under `epsilon`: the matrix is singular.
#[inline]
pub(super) fn lup_factorize<const N: usize>(
    a: &mut [[f64; N]; N],
    pivot: &mut [usize; N],
    epsilon: f64,
) -> bool {
    for (i, p) in pivot.iter_mut().enumerate() {
        *p = i;
    }
    for i in 0..N {
        let (mut max_value, mut max_index) = (a[i][i].abs(), i);
        for (j, row) in a.iter().enumerate().skip(i + 1) {
            let v = row[i].abs();
            if v > max_value {
                max_value = v;
                max_index = j;
            }
        }
        if max_value < epsilon {
            return false;
        }
        if max_index != i {
            pivot.swap(i, max_index);
            a.swap(i, max_index);
        }
        let row = a[i];
        for below in a.iter_mut().skip(i + 1) {
            let f = below[i] / row[i];
            below[i] = f;
            for k in i + 1..N {
                below[k] -= f * row[k];
            }
        }
    }
    true
}

/// `x` solving `LU·x = b` permuted by `pivot`.
#[inline]
pub(super) fn lup_solve<const N: usize>(
    lu: &[[f64; N]; N],
    pivot: &[usize; N],
    b: &[f64; N],
) -> [f64; N] {
    let mut x = [0.0; N];
    for i in 0..N {
        let mut v = b[pivot[i]];
        for j in 0..i {
            v -= lu[i][j] * x[j];
        }
        x[i] = v;
    }
    for i in (0..N).rev() {
        let mut v = x[i];
        for j in i + 1..N {
            v -= lu[i][j] * x[j];
        }
        x[i] = v / lu[i][i];
    }
    x
}

/// `lup_solve` refined by up to four Newton steps against `a`; the solution once a step's mean
/// squared correction falls under 1e-4.
#[inline]
pub(super) fn lup_solve_iterate<const N: usize>(
    a: &[[f64; N]; N],
    lu: &[[f64; N]; N],
    pivot: &[usize; N],
    b: &[f64; N],
) -> Option<[f64; N]> {
    let mut x = lup_solve(lu, pivot, b);
    for _ in 0..4 {
        let mut residual = [0.0; N];
        for i in 0..N {
            let mut r = b[i];
            for j in 0..N {
                r -= a[i][j] * x[j];
            }
            residual[i] = r;
        }
        let error = lup_solve(lu, pivot, &residual);
        let mut mean_squared = 0.0;
        for i in 0..N {
            x[i] += error[i];
            mean_squared += error[i] * error[i];
        }
        if mean_squared < f64::from(1e-4_f32) {
            return Some(x);
        }
    }
    None
}
