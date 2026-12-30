# SPDX-License-Identifier: GPL-3.0-only
"""Test real DEM units and raster registration, and synthetic grade constraints."""

import unittest
from pathlib import Path

import numpy as np
from gedtm12 import EDGE_MM, LIMIT_MM, correction, interpolate, load_reference, reserve


class TerrainTests(unittest.TestCase):
    def test_native_samples_and_campus_corners(self):
        h, tr = load_reference(
            Path(__file__).parent / "inputs/terrain74/refs/gedtm30-v1.2.tif"
        )
        self.assertEqual(h.shape, (151, 245))
        self.assertAlmostEqual(float(h.mean()), 24.56865, places=4)
        cols, rows = np.array([21, 107, 180]), np.array([45, 94, 100])
        lon, lat = tr.c + tr.a * (cols + 0.5), tr.f + tr.e * (rows + 0.5)
        np.testing.assert_allclose(
            interpolate(h, tr, (lon - 113.353) * 102400, (lat - 23.16) * 110750),
            h[rows, cols],
            atol=1.0e-5,
        )
        x, y = np.meshgrid([-1779.0, 1779.0], [-1009.0, 1269.0])
        self.assertTrue(np.isfinite(interpolate(h, tr, x, y)).all())
        with self.assertRaises(ValueError):
            interpolate(h, tr, x + 10000, y)

    def test_clamp_and_contact(self):
        y, x = np.indices((151, 205))
        fixed = ((y >= 66) & (y <= 85)) | ((x - 44) ** 2 + (y - 22) ** 2 <= 8**2)
        z = np.zeros_like(y, dtype=float)
        target = np.where(x < 100, 46.0, 17.0)
        d = correction(z, target, fixed)
        self.assertEqual(d.max(), LIMIT_MM)
        self.assertEqual(d.min(), -LIMIT_MM)
        self.assertFalse(np.any(d[fixed]))
        self.assertFalse(np.any(d * (target - 30) < 0))
        for k in (0, 1):
            self.assertLessEqual(abs(np.diff(d, axis=k)).max(), EDGE_MM)
        np.testing.assert_array_equal(correction(z, z + 30, fixed), np.zeros_like(d))

    def test_projection_includes_whole_cells_even_on_lower_deck(self):
        diff = np.zeros((11, 11), dtype=int)
        points = np.array(
            [[[-1776.1, 1266.1, 4], [-1771.1, 1264.5, 8], [-1775, 1262.2, -3]]]
        )
        reserve(diff, points)
        mask = diff.cumsum(0).cumsum(1) > 0
        self.assertTrue(mask[1:5, 1:5].all())
        self.assertEqual(int(mask.sum()), 16)


if __name__ == "__main__":
    unittest.main()
