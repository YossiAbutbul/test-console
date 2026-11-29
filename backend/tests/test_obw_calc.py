"""The occupied-bandwidth calculation against spectra whose answer is known.

Each synthetic trace is built as an analyzer would draw it: the power spectral
density sampled at N points across a span, in dBm per RBW, over a noise floor.
"""
from __future__ import annotations

import math

import pytest

from backend.obw.calc import ObwError, compute_obw

CENTER = 915e6
FLOOR_DBM = -120.0
#: z for the 0.5 % / 99.5 % quantiles of a normal distribution.
Z995 = 2.5758293035489


def trace(density, span: float, n: int, floor_dbm: float = FLOOR_DBM, rbw: float = 1.0):
    """`density(offset_hz)` in mW/Hz -> (values_dbm, start, stop) as read
    through a filter of noise bandwidth `rbw`, with the floor added."""
    start, stop = CENTER - span / 2, CENTER + span / 2
    df = (stop - start) / (n - 1)
    floor = 10 ** (floor_dbm / 10)
    vals = [10 * math.log10(density(start + i * df - CENTER) * rbw + floor) for i in range(n)]
    return vals, start, stop


def gaussian(sigma: float):
    return lambda f: math.exp(-0.5 * (f / sigma) ** 2)


def flat(width: float):
    return lambda f: 1.0 if abs(f) <= width / 2 else 0.0


def flat_through_rbw(width: float, rbw_3db: float):
    """A flat top seen through a Gaussian RBW filter of 3 dB width `rbw_3db`."""
    s = rbw_3db / (2 * math.sqrt(2 * math.log(2)))
    k = math.sqrt(2) * s
    return lambda f: 0.5 * (math.erf((f + width / 2) / k) - math.erf((f - width / 2) / k))


# ------------------------------------------------------------- 99 % OBW


def test_flat_top_occupies_99_percent_of_its_width():
    w = 125e3
    v, a, b = trace(flat(w), 3 * w, 631)
    r = compute_obw(v, a, b)
    df = 3 * w / 630
    # Sampled at points, a sharp edge is only known to within a bin.
    assert r.obw_hz == pytest.approx(0.99 * w, abs=df)
    assert r.center_hz == pytest.approx(CENTER, abs=df)
    assert r.warnings == []


def test_gaussian_99_percent_bandwidth_is_2_z_sigma():
    sigma = 25e3
    v, a, b = trace(gaussian(sigma), 12 * sigma, 631)
    r = compute_obw(v, a, b)
    assert r.obw_hz == pytest.approx(2 * Z995 * sigma, rel=0.005)
    assert r.low_hz == pytest.approx(CENTER - Z995 * sigma, rel=1e-6)
    assert r.high_hz == pytest.approx(CENTER + Z995 * sigma, rel=1e-6)


def test_other_percentages():
    sigma = 25e3
    v, a, b = trace(gaussian(sigma), 12 * sigma, 1001)
    # 95 %: z = 1.95996
    assert compute_obw(v, a, b, percent=95).obw_hz == pytest.approx(2 * 1.959964 * sigma, rel=0.005)


@pytest.mark.parametrize("make", [lambda: gaussian(25e3), lambda: flat_through_rbw(125e3, 3e3)])
def test_point_count_does_not_move_the_result(make):
    span = 375e3
    rbw = 3e3
    # From 201 points: 375 kHz over fewer would make a bin wider than the
    # 3 kHz RBW, which undersamples the trace -- no analyzer setting to test.
    results = [compute_obw(*trace(make(), span, n, rbw=rbw * 1.0645), rbw_hz=rbw) for n in (201, 631, 1001)]
    ref = results[-1]
    for r in results:
        assert r.obw_hz == pytest.approx(ref.obw_hz, rel=0.005)
        # Bin width and RBW corrected: the same channel power at any point count.
        assert r.channel_power_dbm == pytest.approx(ref.channel_power_dbm, abs=0.1)


def test_channel_power_is_the_integrated_density():
    # 1 mW/Hz over 125 kHz is 125 W: +51 dBm.
    w, rbw = 125e3, 3e3
    v, a, b = trace(flat_through_rbw(w, rbw), 3 * w, 631, rbw=rbw * 1.0645)
    r = compute_obw(v, a, b, rbw_hz=rbw)
    assert r.channel_power_dbm == pytest.approx(10 * math.log10(w), abs=0.1)


@pytest.mark.parametrize("rbw_fraction,within", [(0.01, 0.005), (0.024, 0.01), (0.05, 0.03)])
def test_an_rbw_of_1_to_5_percent_reads_close_to_the_true_width(rbw_fraction, within):
    """A brick wall is the worst case: the filter's skirts spread its sharp
    edges outwards. At the 1-5 % the standards ask for that stays small, and
    the result is reported as measured rather than corrected for it."""
    w = 125e3
    rbw = rbw_fraction * w
    v, a, b = trace(flat_through_rbw(w, rbw), 3 * w, 1001)
    r = compute_obw(v, a, b, rbw_hz=rbw)
    assert 0.99 * w * (1 - 0.001) < r.obw_hz < 0.99 * w * (1 + within)
    assert not any("RBW" in m for m in r.warnings)


def test_a_wide_rbw_is_flagged():
    w = 125e3
    rbw = 0.10 * w
    v, a, b = trace(flat_through_rbw(w, rbw), 3 * w, 631)
    r = compute_obw(v, a, b, rbw_hz=rbw)
    assert any("RBW" in m for m in r.warnings)
    # And it does widen the reading.
    assert r.obw_hz > 0.99 * w


def test_a_floor_40_db_down_barely_moves_it():
    sigma = 25e3
    clean = compute_obw(*trace(gaussian(sigma), 12 * sigma, 631))
    noisy = compute_obw(*trace(gaussian(sigma), 12 * sigma, 631, floor_dbm=-40))
    assert noisy.obw_hz == pytest.approx(clean.obw_hz, rel=0.01)
    assert noisy.noise_floor_dbm == pytest.approx(-40, abs=0.5)
    assert not any("noise" in m for m in noisy.warnings)


def test_a_floor_10_db_down_is_flagged():
    sigma = 25e3
    r = compute_obw(*trace(gaussian(sigma), 12 * sigma, 631, floor_dbm=-10))
    assert any("noise" in m for m in r.warnings)
    assert r.obw_hz > 2 * Z995 * sigma * 1.2


def test_an_asymmetric_spectrum_has_its_own_edges():
    # Density 1 on [-50, 0) kHz and 0.25 on [0, 100) kHz: 50 + 25 = 75 units.
    def d(f):
        if -50e3 <= f < 0:
            return 1.0
        if 0 <= f < 100e3:
            return 0.25
        return 0.0
    v, a, b = trace(d, 400e3, 2001)
    r = compute_obw(v, a, b)
    total = 75e3
    # 0.5 % of 75 kHz-units is 375 Hz into the dense side; 0.5 % is left
    # above the top, 375 / 0.25 = 1.5 kHz under 100 kHz.
    lo = CENTER - 50e3 + 0.005 * total
    hi = CENTER + 100e3 - 0.005 * total / 0.25
    df = 400e3 / 2000
    assert r.low_hz == pytest.approx(lo, abs=df)
    assert r.high_hz == pytest.approx(hi, abs=df)
    assert r.center_hz - CENTER == pytest.approx((lo + hi) / 2 - CENTER, abs=df)
    assert r.center_hz > CENTER + 20e3


def test_a_band_that_fills_the_span_is_flagged():
    w = 125e3
    r = compute_obw(*trace(flat(2 * w), w, 301))
    assert any("edge of the span" in m for m in r.warnings)


# ------------------------------------------------------------ x dB width


def triangle_db(slope_db_per_khz: float, n: int = 601, span: float = 300e3):
    """A peak at the centre falling linearly in dB: every crossing is exact."""
    start = CENTER - span / 2
    df = span / (n - 1)
    vals = [0.0 - slope_db_per_khz * abs(start + i * df - CENTER) / 1e3 for i in range(n)]
    return vals, start, CENTER + span / 2


def test_x_db_bandwidth_on_a_linear_slope_is_exact():
    v, a, b = triangle_db(0.2)       # 20 dB down at +-100 kHz
    r = compute_obw(v, a, b, x_db=20)
    assert r.xdb_low_hz == pytest.approx(CENTER - 100e3, abs=1)
    assert r.xdb_high_hz == pytest.approx(CENTER + 100e3, abs=1)
    assert r.xdb_hz == pytest.approx(200e3, abs=2)
    r6 = compute_obw(v, a, b, x_db=6)
    assert r6.xdb_hz == pytest.approx(60e3, abs=2)


def test_x_db_bandwidth_between_points_is_interpolated():
    # 101 points over 300 kHz: 3 kHz apart, and 100 kHz is between two.
    v, a, b = triangle_db(0.2, n=101)
    r = compute_obw(v, a, b, x_db=20)
    assert r.xdb_hz == pytest.approx(200e3, abs=2)


def test_x_db_uses_the_outermost_crossings_not_a_dip_in_the_top():
    v, a, b = triangle_db(0.2)
    # A notch 25 dB deep 40 kHz above the centre, as a max-held top can show.
    for i, _ in enumerate(v):
        f = a + i * 500
        if abs(f - (CENTER + 40e3)) < 3e3:
            v[i] = -25.0
    r = compute_obw(v, a, b, x_db=20)
    assert r.xdb_high_hz == pytest.approx(CENTER + 100e3, abs=1)


def test_x_db_edge_beyond_the_span_is_none_and_flagged():
    v, a, b = triangle_db(0.05)      # only 7.5 dB down at the span's edge
    r = compute_obw(v, a, b, x_db=20)
    assert r.xdb_hz is None and r.xdb_low_hz is None and r.xdb_high_hz is None
    assert any("20 dB below" in m for m in r.warnings)


def test_peak_is_reported():
    v, a, b = triangle_db(0.2)
    r = compute_obw(v, a, b)
    assert r.peak_dbm == 0.0
    assert r.peak_hz == pytest.approx(CENTER)


# ------------------------------------------------------------ bad input


@pytest.mark.parametrize("vals,start,stop", [
    ([], 1e6, 2e6),
    ([-50.0, -40.0], 1e6, 2e6),
    ([-50.0, float("nan"), -50.0], 1e6, 2e6),
    ([-50.0, -40.0, -50.0], 1e6, 1e6),     # zero span
])
def test_a_trace_that_cannot_be_measured_raises(vals, start, stop):
    with pytest.raises(ObwError):
        compute_obw(vals, start, stop)


def test_bad_settings_raise():
    v, a, b = triangle_db(0.2)
    with pytest.raises(ObwError):
        compute_obw(v, a, b, percent=100)
    with pytest.raises(ObwError):
        compute_obw(v, a, b, x_db=0)
