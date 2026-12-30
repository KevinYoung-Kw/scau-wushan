# SPDX-License-Identifier: GPL-3.0-only
"""Fit dry ground after building the roads, before seating plants and witnesses.

Run in the generated terrain74 work directory, between contacts and edges
(or canopyground in R74.4). Keep the 2 m lattice and its triangle diagonal.
The 1 arc-second DTM constrains regional relief, not steps or bridge heights.
"""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import rasterio
from scipy.ndimage import (
    distance_transform_edt,
    gaussian_filter,
    map_coordinates,
    minimum_filter,
)

SOURCE = "d40f0d23af173bf6198edbb181a34095163a4ee88941683aad5cb21345048001"
CREDIT = "Ho & Hengl (2025), GEDTM30 v1.2, OpenGeoHub, doi:10.5069/G9BV7DT1, CC BY 4.0, fitted to campus ground"
OFFSET = 30.0
STEP = 2.0
LIMIT_MM = 3000
EDGE_MM = 140  # at most 7 percentage points per axis across 2 m
SHAPE = (1140, 1780)


def load_reference(path):
    """Only the supplied *buffer* is continuous across the full campus."""
    if hashlib.sha256(path.read_bytes()).hexdigest() != SOURCE:
        raise ValueError("Unexpected GEDTM30 buffer, see terrain74/CREDITS.md")
    with rasterio.open(path) as dem:
        if (
            dem.crs.to_epsg() != 4326
            or dem.scales != (1.0,)
            or dem.offsets != (0.0,)
            or dem.tags().get("VERTICAL_DATUM") != "EGM2008/EPSG:3855"
        ):
            raise ValueError("Wrong DEM frame or units")
        h = dem.read(1, masked=True)
        if np.ma.getmaskarray(h).any() or not np.isfinite(h).all():
            raise ValueError("Invalid value inside DEM")
        return h.data, dem.transform


def xy(transform, u, v):
    # Affine 3 switched matrix multiplication from * to @.
    if hasattr(transform, "__matmul__"):
        return transform @ (u, v)
    return transform * (u, v)


def interpolate(h, transform, xs, ys):
    # Pixel coordinates of the upper left *corner* require a half-cell shift.
    col, row = xy(~transform, 113.353 + xs / 102400.0, 23.16 + ys / 110750.0)
    result = map_coordinates(
        h, [row - 0.5, col - 0.5], order=1, mode="constant", cval=np.nan
    )
    if not np.isfinite(result).all():
        raise ValueError("DEM does not cover the whole requested area")
    return result


def reserve(diff, parts):
    """Mark vertices of every soil cell intersected by a triangle's XY box."""
    x, y = parts[..., 0], parts[..., 1]
    if not np.isfinite(x).all() or not np.isfinite(y).all():
        raise ValueError("Non-finite object position")
    rows, cols = diff.shape[0] - 1, diff.shape[1] - 1
    x0 = np.floor((x.min(axis=1) + 1779) / STEP).astype(int).clip(0, cols)
    x1 = (np.floor((x.max(axis=1) + 1779) / STEP).astype(int) + 2).clip(0, cols)
    y0 = np.floor((1269 - y.max(axis=1)) / STEP).astype(int).clip(0, rows)
    y1 = (np.floor((1269 - y.min(axis=1)) / STEP).astype(int) + 2).clip(0, rows)
    for row, col, sign in ((y0, x0, 1), (y1, x1, 1), (y0, x1, -1), (y1, x0, -1)):
        np.add.at(diff, (row, col), sign)


def occupied(work, include_lamps):
    # Project the actual triangles on both levels of a crossing. Centreline
    # distances alone miss bridge ramps, piers and authored approach paving.
    model = work / "model"
    diff = np.zeros((SHAPE[0] + 1, SHAPE[1] + 1), dtype=np.int32)
    for table in ("roads", "spans"):
        for key in json.loads(
            (model / (table + ".json")).read_text(encoding="utf-8")
        ).values():
            with np.load(model / (key + ".npz")) as mesh:
                p = mesh["p"]
                if "t" in mesh:
                    triangles = mesh["t"]
                    for i in range(0, len(triangles), 80000):
                        reserve(diff, p[triangles[i : i + 80000]])
                elif key == "lamp":
                    if include_lamps:
                        reserve(diff, p.reshape(-1, 24, 3))
                elif key.startswith("river_"):
                    reserve(diff, p.reshape(-1, 12, 3))
                else:
                    reserve(diff, p[None, ...])
    doors = json.loads((work / "bases/doors.json").read_text(encoding="utf-8"))
    for _, points in doors.values():
        if points:
            reserve(diff, np.asarray(points))
    return diff.cumsum(0).cumsum(1)[:-1, :-1] > 0


def protected(work, data, campus, include_lamps):
    from base74 import box, paint
    from trend import gps

    with np.load(work / "surface.npz") as prior:
        hard = (prior["df"] <= 6) | (prior["gy"] <= 6)
    hard |= (data["lake"] <= 12) | (data["sport"] <= 4) | (data["bp"] <= 8)
    hard |= (data["drive"] <= 4) | (data["foot"] <= 4) | occupied(work, include_lamps)
    # The stepped East Court and curved administration ramps have bespoke
    # assemblies, as do the underpass, the lake shore and the two gym aprons.
    for bounds in [
        (-566, -300, -416, -157),
        (614, -655, 836, -482),
        (427, 139, 770, 277),
        (-93, -605, 328, -486),
    ]:
        hard |= paint(box(*bounds), 1)
    for x, y, _ in gps:
        hard |= paint(box(x - 5, y - 5, x + 5, y + 5), 1)
    hard |= ~campus
    hard[[0, -1], :] = True
    hard[:, [0, -1]] = True
    return hard


def correction(z, target, fixed):
    """Smooth the regional residual, attenuate near fixed surfaces, limit grade."""
    # Reject narrow returns before they can propagate to neighbouring trees.
    residual = target.astype(float) - OFFSET - z
    regional = gaussian_filter(np.clip(residual, -5, 5), 8.0)
    space = distance_transform_edt(~fixed) * STEP
    # Keep a whole extra ring of cells fixed along every interface.
    taper = np.clip((space - 3.0) / 38.0, 0.0, 1.0)
    taper = taper * taper * (3.0 - 2.0 * taper)
    # Never move away from the measured trend or overshoot the local target.
    step = np.clip(
        regional * taper, np.minimum(0.0, residual), np.maximum(0.0, residual)
    )
    delta = np.rint(np.clip(step * 1000, -LIMIT_MM, LIMIT_MM)).astype(np.int16)
    # Constrain the positive and negative parts independently. A transition
    # between opposite signs is also limited at the shared zero crossing.
    edges = np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]], dtype=bool)
    for _ in range(2 * LIMIT_MM // EDGE_MM + 2):
        cap = minimum_filter(delta, footprint=edges, mode="nearest") + EDGE_MM
        floor = -minimum_filter(-delta, footprint=edges, mode="nearest") - EDGE_MM
        new = np.clip(delta, np.minimum(0, floor), np.maximum(0, cap))
        if np.array_equal(new, delta):
            return delta
        delta = new
    raise RuntimeError("Ground correction did not converge")


def metrics(z, h, transform, adjusted, campus, all_sites=False):
    # Evaluate at the native centres, using the source soil diagonal. Additional
    # interpolated vertices would give a false impression of sample density.
    from contacts import heightbed
    from shapely import contains_xy

    row, col = np.indices(h.shape)
    lon, lat = xy(transform, col + 0.5, row + 0.5)
    x, y = (lon - 113.353) * 102400, (lat - 23.16) * 110750
    ok = contains_xy(campus, x, y) & (np.abs(x) <= 1779) & (y <= 1269) & (y >= -1009)
    sites = np.column_stack([x[ok], y[ok]])
    base = heightbed(z, sites)
    after = heightbed(adjusted, sites)
    moved = np.abs(after - base) > 1.0e-5

    def errors(a):
        d = a + OFFSET - h[ok]
        if not all_sites:
            d = d[moved]
        return {
            "mae_m": float(np.mean(abs(d))),
            "rmse_m": float(np.sqrt(np.mean(d * d))),
        }

    if not moved.any():
        raise ValueError("No native reference centres on modified terrain")
    return {
        "campus_centres": len(sites),
        "changed_centres": int(moved.sum()),
        "before": errors(base),
        "after": errors(after),
    }


def verify_study(model, bed, old_bed, h, transform, campus, baseline):
    """For the terrain-only product, also test the mesh that Blender displays."""
    from contacts import check

    counts = json.loads((model / "ground-verified.json").read_text(encoding="utf-8"))
    if counts.get("bed") != bed.size:
        raise ValueError("Missing reopened ground")
    roads = {
        k: check(k, bed, thorough=True) for k in ("drive", "verge", "foot", "paving")
    }
    if any(r["intersect"] for r in roads.values()):
        raise ValueError("Ground intersects a road or walkway")
    report = {
        "source": SOURCE,
        "credit": CREDIT,
        "datum_m": OFFSET,
        "meshes": len(counts),
        "vertices": counts["bed"],
        "contacts": roads,
        "changed_mesh": metrics(old_bed, h, transform, bed, campus),
        "campus_mesh": metrics(old_bed, h, transform, bed, campus, all_sites=True),
    }
    if baseline is not None:
        # An independently rebuilt historical model must match *every* soil
        # vertex before the transfer, and every existing road/water table.
        ref = baseline / "terrain74/model"
        with np.load(ref / "final.npz") as other:
            np.testing.assert_array_equal(old_bed, other["bed"])
        keys = []
        for table in ("roads.json", "spans.json"):
            if (model / table).read_bytes() != (ref / table).read_bytes():
                raise ValueError("Road inventory differs from the baseline")
            keys.extend(
                json.loads((model / table).read_text(encoding="utf-8")).values()
            )
        points = 0
        for key in keys + [k for k in counts if k.startswith("water-")]:
            with (
                np.load(model / (key + ".npz")) as a,
                np.load(ref / (key + ".npz")) as b,
            ):
                if a.files != b.files:
                    raise ValueError("Mesh fields differ for " + key)
                for name in a.files:
                    np.testing.assert_array_equal(a[name], b[name])
                if key in keys:
                    points += len(a["p"])
        report["baseline"] = {
            "road_tables": len(keys),
            "road_vertices": points,
            "water_tables": sum(k.startswith("water-") for k in counts),
        }
    (model / "gedtm12-verified.json").write_text(
        json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8"
    )


def run(check=False, baseline=None):
    from base74 import X, Y, domain, paint

    work = Path(__file__).resolve().parent
    model = work / "model"
    saved = model / "gedtm12.npz"
    output = model / "gedtm12.json"
    if not check and (saved.exists() or output.exists()):
        raise FileExistsError("Use a fresh work directory or --check")
    h, transform = load_reference(work / "refs/gedtm30-v1.2.tif")
    target = interpolate(h, transform, X, Y)
    with np.load(model / "final.npz") as src:
        data = dict(src)
    with np.load(model / "cut.npz") as original:
        z = original["z"]
    if z.shape != SHAPE or not np.isfinite(z).all():
        raise ValueError("Invalid unadjusted ground")
    campus = paint(domain)
    current = protected(work, data, campus, include_lamps=not check)
    if check:
        # R74.4 re-seats lamps and reselects piers downstream. Recompute the
        # original solve while independently checking the final fixed surfaces.
        with np.load(saved) as proof:
            fixed = proof["fixed"]
    else:
        fixed = current
    delta = correction(z, target, fixed)
    active = delta != 0
    if np.any((fixed | current) & active):
        raise ValueError("Correction reaches protected surfaces")
    slope = max(int(abs(np.diff(delta, axis=k)).max()) for k in (0, 1))
    if slope > EDGE_MM or abs(delta).max() > LIMIT_MM:
        raise ValueError("Correction exceeds slope or transfer limit")
    shift = delta[active].astype(float) / 1000
    adjusted = z.copy()
    adjusted[active] += shift
    errors = metrics(z, h, transform, adjusted, domain)
    if errors["after"]["mae_m"] >= errors["before"]["mae_m"]:
        raise ValueError("Residuals at native GEDTM centres have not improved")
    summary = {
        "source": SOURCE,
        "credit": CREDIT,
        "datum_m": OFFSET,
        "native": errors,
        "campus": int(campus.sum()),
        "protected": int((campus & fixed).sum()),
        "moved": int(active.sum()),
        "min_mm": int(delta.min()),
        "max_mm": int(delta.max()),
        "largest_edge_change_mm": slope,
        "protected_moved": 0,
    }
    print(json.dumps(summary, indent=2))
    if check:
        with np.load(saved) as proof:
            np.testing.assert_array_equal(delta, proof["delta_mm"])
            expected = proof["old_bed"].copy()
        expected += shift
        np.testing.assert_array_equal(data.get("presurf", data["z"]), adjusted)
        # Later R74.4 stages can excavate a tunnel or lake bed. Neither may
        # overlap this correction. Also check the reopened Blender vertices.
        np.testing.assert_array_equal(data["bed"][active], expected)
        readback = work / "checked/bed.npy"
        if readback.exists():
            np.testing.assert_allclose(
                np.load(readback)[active], expected, rtol=0, atol=0.0002
            )
        if summary != json.loads(output.read_text(encoding="utf-8")):
            raise ValueError("Stale GEDTM report")
        if (model / "ground-verified.json").exists():
            old_bed = data["bed"].copy()
            with np.load(saved) as proof:
                old_bed[active] = proof["old_bed"]
            verify_study(model, data["bed"], old_bed, h, transform, domain, baseline)
        elif baseline is not None or not readback.exists():
            raise ValueError("Expected reopened Blender geometry")
        return
    np.testing.assert_array_equal(data["z"], z)
    np.savez_compressed(saved, delta_mm=delta, old_bed=data["bed"][active], fixed=fixed)
    data["z"] = adjusted
    data["bed"][active] += shift
    data["diff"] = adjusted - data["previous"]
    np.savez(model / "final.npz", **data)
    output.write_text(
        json.dumps(summary, indent=2, allow_nan=False) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    parser.add_argument(
        "--baseline",
        type=Path,
        help="Original R74 --ground-only build for exact comparison",
    )
    args = parser.parse_args()
    if args.baseline and not args.check:
        parser.error("--baseline requires --check")
    run(args.check, args.baseline)
