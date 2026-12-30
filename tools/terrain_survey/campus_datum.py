# SPDX-License-Identifier: GPL-3.0-only
"""Constrained vertical deformation of the *installed* campus. See engine/docs/gedtm12.md."""

import argparse
import ast
import base64
import gzip
import hashlib
import json
import struct
import zlib
from pathlib import Path

import numpy as np
import shapely as sh
from PIL import Image
from scipy import ndimage as nd
from scipy import sparse as sp
from scipy.sparse.csgraph import connected_components, dijkstra

ROOT = Path(__file__).resolve().parents[2]
ENGINE = ROOT / "engine"
SOURCE = ROOT / "src/campus/terrain74/inputs/terrain74/refs/gedtm30-v1.2.tif"
DIGEST = "d40f0d23af173bf6198edbb181a34095163a4ee88941683aad5cb21345048001"
OUT = ENGINE / "src/content/campusDatumGrid.json"
ZERO = 36.13
STEP = 4


def read(path):
    return json.loads(path.read_text("utf-8"))


def survey():
    # Reuse the reviewed figure 4-5 observations without importing Blender or
    # treating the legacy artistic constraints as additional benchmarks.
    for stmt in ast.parse(
        (ROOT / "src/campus/terrain743/trend.py").read_text("utf-8")
    ).body:
        if (
            isinstance(stmt, ast.Assign)
            and getattr(stmt.targets[0], "id", "") == "survey"
        ):
            return np.array(
                [
                    (-596.45 + (u - 623) * 0.313, (v - 139) * 0.313 - 438.3, h)
                    for u, v, h in ast.literal_eval(stmt.value)
                ]
            )
    raise ValueError("Missing Yuehan controls")


def terrain(path):
    t = Image.open(path)
    if t.mode != "F" or t.size != (245, 151):
        raise ValueError("Expected a Wushan Float32 buffer, in metres")
    lon, lat = t.tag_v2[33922][3:5]
    dx, dy, _ = t.tag_v2[33550]
    row, col = np.indices((t.height, t.width))
    x = (lon + (col + 0.5) * dx - 113.353) * 102400
    z = (23.160 - lat + (row + 0.5) * dy) * 110750
    return x, z, np.asarray(t).astype(float)


def sample(grid, f, x, z, step=STEP):
    # The renderer and the live map use bilinear displacement on top of
    # the old triangular bed. They do not interpolate absolute heights.
    return nd.map_coordinates(
        grid, [(z - f["z"]) / step, (x - f["x"]) / step], order=1, mode="nearest"
    )


def bed_at(bed, f, x, z):
    u, v = (x - f["x"]) / f["step"], (z - f["z"]) / f["step"]
    i, j = (
        np.minimum(u.astype(int), bed.shape[1] - 2),
        np.minimum(v.astype(int), bed.shape[0] - 2),
    )
    a, b, c, d = bed[j, i], bed[j, i + 1], bed[j + 1, i], bed[j + 1, i + 1]
    u, v = u - i, v - j
    return a + (b - a) * u + (c - a) * v + np.maximum(0, u + v - 1) * (a - b - c + d)


def polygon(p):
    return sh.Polygon(p).buffer(0)


def plates(nav):
    fitted = {item["host"]: item["shape"]
              for item in read(ENGINE / "src/content/fittedPlots.json")}
    host_ids = set()
    for b in read(ENGINE / "content/campus/plots.json"):
        host_ids.add(b["id"])
        # The same floor, including its courtyard, retains one vertical origin.
        parts = [polygon(p[0]) for p in b["shape"]]
        for piece in fitted.get(b["id"], []):
            parts.append(polygon(piece[0]).buffer(1))
        yield "plot", b["id"], sh.union_all(parts)
    assert set(fitted) <= host_ids
    # Teaching 4 annexes are rendered in the host model but absent from
    # its cadastral ring. Protect the actual circles, not one large box.
    for b in read(ENGINE / "src/content/campusAnnexes.json"):
        if b["host"] not in host_ids:
            raise ValueError(f"Missing parent for {b['key']}")
        yield "annex", b["key"], polygon(b["ring"]).buffer(1.5)
    # Allow for projecting eaves and footings at these two OSM shelters.
    yield "pavilion", "7967862898", sh.Point(-339.231, -2.968).buffer(4)
    yield "pavilion", "8067848298", sh.Point(-319.65, 168.0).buffer(4)
    for b in read(ENGINE / "content/authoring/districts/index.json")["sites"]:
        (a, _, b0), (c, _, d) = b["bounds"]
        yield "site", b["asset"], sh.box(a, b0, c, d)
    for i, p in enumerate(nav["sport"]):
        shape = polygon(p)
        if i == 84:
            # The southern sports precinct is a parcel, not a single
            # playing surface. Its NE border touches the elevated Zijing
            # deck in plan only. Keep the intervening slope deformable.
            shape = shape.difference(sh.box(286, 476, 380, 505))
        yield "sport", str(i), shape
    for w in read(ENGINE / "content/campus/hydrology.json"):
        if w["name"] == "水道":
            continue  # separate sloping reaches, not one lake
        pts = np.array(w["water"]["faces"]) + w["p"]
        yield "lake", w["id"], sh.union_all(sh.polygons(pts[:, :, [0, 2]])).buffer(0.25)
    for i, b in enumerate(nav["crossings"]):
        pts = np.array(b["sides"]).reshape(-1, 3)[:, [0, 2]]
        yield "bridge", str(i), sh.MultiPoint(pts).convex_hull.buffer(2)
    yield (
        "bridge",
        "zijing",
        sh.MultiPoint(
            np.array([q for p in nav["viaduct"] for q in p])[:, [0, 2]]
        ).convex_hull.buffer(3),
    )
    # Arena and authoring shells that extend beyond their old parcel.
    yield "arena", "south", sh.box(-90, 492, 219, 612)
    yield "gate", "island", sh.Point(-133.80, 486.48).buffer(3.25)
    yield "gate", "south", sh.box(-157, 509, -106, 571)
    # Keep both flights, landings, the lower road and the joint forecourt
    # of Teaching 4 and the eastern labs on one vertical transform.
    yield "terrace", "teaching4", sh.union_all([
        sh.box(627, 545, 807, 562), sh.box(784, 547, 806, 625),
        sh.box(806, 550, 832, 623), sh.box(769, 493, 806, 527),
    ])


def masks(nav, X, Z):
    # Mark every cell touching a plate, including the FOUR nodes that
    # interpolate it. Union only shared nodes, never adjacent districts.
    links, rigid, ids = [], [], np.arange(X.size).reshape(X.shape)

    def patch(poly):
        a, b, c, d = poly.bounds
        i, j = int((a - X[0, 0]) / STEP) - 1, int((b - Z[0, 0]) / STEP) - 1
        return np.s_[
            max(0, j) : int((d - Z[0, 0]) / STEP) + 1,
            max(0, i) : int((c - X[0, 0]) / STEP) + 1,
        ]

    for kind, name, geom in plates(nav):
        s = patch(geom)
        x, z = X[s], Z[s]
        sh.prepare(geom)
        cells = ids[s][sh.intersects(geom, sh.box(x, z, x + STEP, z + STEP))]
        nodes = np.unique((cells[:, None] + [0, 1, X.shape[1], X.shape[1] + 1]).ravel())
        if len(nodes):
            rigid.append((kind, name, nodes))
            links.append(np.vstack((nodes, np.full(len(nodes), nodes[0]))))
    links = np.hstack(links)
    graph = sp.coo_matrix((np.ones(links.shape[1]), links), shape=(X.size, X.size))
    N, label = connected_components(graph, directed=False)
    roads = np.zeros(X.shape, bool)
    for _, _, width, _, line in nav["roads"]:
        g = sh.LineString(line).buffer(width * 0.5 + 4)
        s = patch(g)
        roads[s] |= sh.intersects_xy(g, X[s], Z[s])
    return label.reshape(X.shape), N, rigid, roads


def constrain(values, group, road, pins, polish=False):
    # Simultaneous Lipschitz envelopes on the quotient graph. Nodes that
    # share a building, deck, or pool have exactly zero cost between them.
    # Parallel edges carry the tightest limit, not a summed path length.
    n = len(values)
    margin = np.where(road, 0.017, 0.040)
    # The WSP edge midpoints at three rigid corners diverged from the
    # bilinear surface by 50–54 mm. Limit the gradient inside each 12 m
    # collar without relaxing the tighter limit on roads. The centres
    # are from inspection/gedtm/geometry.ts (in campus X,Z metres).
    for cx, cz in [(-124, -453), (-420, 527), (893, 432)]:
        iz, ix = round((cz + 1152) / STEP), round((cx + 1600) / STEP)
        collar = margin[iz - 3:iz + 4, ix - 3:ix + 4]
        np.minimum(collar, 0.030, out=collar)
    edges, cost = [], []
    for t, r in [(group, margin), (group.T, margin.T)]:
        a, b = t[1:], t[:-1]
        keep = a != b
        edges.append(
            np.minimum(a, b)[keep].astype(np.int64) * n + np.maximum(a, b)[keep]
        )
        cost.append(np.minimum(r[1:], r[:-1])[keep] * STEP)
    flat = np.concatenate(edges)
    ix = np.argsort(flat)
    key, starts = np.unique(flat[ix], return_index=True)
    weights = np.minimum.reduceat(np.concatenate(cost)[ix], starts)

    def envelope(y):
        graph = sp.coo_matrix(
            (
                np.r_[weights, y + 10],
                (np.r_[key // n, np.full(n, n)], np.r_[key % n, np.arange(n)]),
            ),
            shape=(n + 1, n + 1),
        ).tocsr()
        return dijkstra(graph, indices=n, directed=False)[:n] - 10

    lo, hi = key // n, key % n
    # Relax local conflicts before taking envelopes. A single anomalous
    # return must not push the whole neighbourhood to the limiting grade.
    sizes = np.bincount(group.ravel())
    q = np.minimum(sizes, 200)
    conduct = 1 / (1 / q[lo] + 1 / q[hi])
    diag = np.bincount(lo, conduct, n) + np.bincount(hi, conduct, n)
    y = values.copy()
    for k in range(0 if polish else 75):
        diff = y[hi] - y[lo]
        tension = conduct * (diff - np.clip(diff, -0.82 * weights, 0.82 * weights))
        y += (
            0.88
            * (np.bincount(lo, tension, n) - np.bincount(hi, tension, n))
            / np.maximum(diag, 1)
        )
        y[pins] = 0
    result = 0.5 * (envelope(y) - envelope(-y))
    limit = envelope(np.where(pins, 0.0, 6.0))
    return np.clip(result, -limit, limit)


def stats(before, delta, mask):
    a, b = before[mask], (before - delta)[mask]

    def numbers(d):
        return {
            k: round(float(v), 4)
            for k, v in zip(
                ("mae", "rmse", "p95", "bias", "max"),
                (
                    abs(d).mean(),
                    np.sqrt((d * d).mean()),
                    np.percentile(abs(d), 95),
                    d.mean(),
                    abs(d).max(),
                ),
            )
        }

    return {"n": len(a), "before": numbers(a), "after": numbers(b)}


def fit_faces(field, group, pins):
    # Published WSP omits some 2 m soil vertices. For retained long faces,
    # constrain the interpolation error without introducing new T-junctions.
    # Every move acts on a whole rigid group and tied levels are immutable.
    count = np.bincount(group.ravel())
    target = np.bincount(group.ravel(), weights=field.ravel()) / count
    data = json.loads(
        (ROOT / "engine/scripts/inspection/gedtm/chords.json").read_text()
    )
    if (
        data["source"] != read(ENGINE / "content/campus/atlas.json")["source"]
        or len(data["xz"]) != 790
    ):
        raise ValueError("Re-extract long faces for this atlas")
    triangles = np.array(data["xz"]).reshape(-1, 3, 2)

    # Bilinear supports of the rendered vertices, edge points and centroid.
    def basis(q):
        x, z = q
        u, v = (
            np.clip((x + 1600) / STEP, 0, group.shape[1] - 1),
            np.clip((z + 1152) / STEP, 0, group.shape[0] - 1),
        )
        i, j = min(int(u), group.shape[1] - 2), min(int(v), group.shape[0] - 2)
        a, b = u - i, v - j
        return group[j : j + 2, i : i + 2].ravel(), np.array(
            [(1 - a) * (1 - b), a * (1 - b), (1 - a) * b, a * b]
        )

    rows = []
    for pts in triangles:
        A = [basis(q) for q in pts]
        for w in [[1 / 3] * 3] + [
            [t if j == i else 1 - t if j == (i + 1) % 3 else 0 for j in range(3)]
            for i in range(3)
            for t in (0.25, 0.5, 0.75)
        ]:
            idx, val = basis(np.array(w) @ pts)
            coef = {}
            for k, c in zip(idx, val):
                coef[k] = coef.get(k, 0.0) + c
            for t, (indices, weights) in zip(w, A):
                for k, c in zip(indices, weights):
                    coef[k] = coef.get(k, 0.0) - t * c
            use = np.array([k for k in coef if abs(coef[k]) > 1e-7], dtype=int)
            if len(use) < 2:
                continue
            a = np.array([coef[k] for k in use])
            lift = a * (~pins[use]) / count[use]
            if a @ lift > 1e-9:
                rows.append((use, a, lift / (a @ lift)))
    y = target.copy()
    # Activate only faces that need correction. A mild diffusion shares
    # the adjustment with adjacent cells while original plates stay planar.
    for _ in range(22):
        correction = (y - target)[group]
        y = (
            target
            + np.bincount(
                group.ravel(), weights=nd.gaussian_filter(correction, 0.77).ravel()
            )
            / count
        )
        y[pins] = 0
        for ids, a, step in rows:
            error = a @ y[ids]
            if abs(error) > 0.009:
                y[ids] -= step * (error - np.sign(error) * 0.009)
    return y[group]


def bake(folder, out, aux=None):
    if hashlib.sha256(SOURCE.read_bytes()).hexdigest() != DIGEST:
        raise ValueError("Unexpected GEDTM30 grid")
    f = read(folder / "frame.json")
    if (f["x"], f["z"], f["step"], f["cols"], f["rows"]) != (
        -1600,
        -1152,
        2,
        1601,
        993,
    ):
        raise ValueError("Changed frame")
    bed = (
        np.fromfile(folder / "bed.bin", "<i2").reshape(f["rows"], f["cols"]) * 0.01
        + ZERO
    )
    with gzip.open(ENGINE / "public/campus/navigation.bin.gz") as g:
        nav = json.loads(g.read(struct.unpack("<I", g.read(4))[0]))
    # Protect both the archived and installed alignments of the viaduct,
    # west lanes and lake walk. Shared road IDs remain stable for saves.
    installed = read(folder / "roads.json")
    if [r[0] for r in installed] != [r[0] for r in nav["roads"]]:
        raise ValueError("Changed road inventory")
    nav["roads"] += [r for a, r in zip(nav["roads"], installed) if a != r]
    campus = sh.union_all([polygon(p) for p in nav["boundary"]])
    z, x = np.mgrid[f["z"] : 833 : STEP, f["x"] : 1601 : STEP]
    group, n, rigid, roads = masks(nav, x, z)
    print(
        len(rigid),
        "plates, largest group",
        np.bincount(group.ravel()).max() * STEP**2,
        flush=True,
    )
    gx, gz, dem = terrain(SOURCE)
    valid = (
        (gx >= x.min())
        & (gz >= z.min())
        & (gx <= x.max())
        & (gz <= z.max())
        & (dem != -9999)
        & np.isfinite(dem)
    )
    inside = sh.contains_xy(campus, gx[valid], gz[valid])
    gx, gz, dem = gx[valid], gz[valid], dem[valid]
    residual = dem - bed_at(bed, f, gx, gz)
    wet = np.unpackbits(np.fromfile(folder / "wet.bin", "u1"), bitorder="little")[
        : bed.size
    ].reshape(bed.shape)
    water = sample(wet.astype(float), f, gx, gz, 2) > 0.05
    # Avoid pulling the lakebed up to the surface or the bridge down
    # to the terrain below it. Fit dry ground surrounding those plates.
    blocked = np.zeros(x.size, bool)
    buildings = np.zeros(x.size, bool)
    for kind, _, nodes in rigid:
        if kind in ("lake", "bridge"):
            blocked[nodes] = True
        if kind in ("plot", "site", "arena", "annex", "pavilion"):
            buildings[nodes] = True

    def on(m):
        return sample(m.reshape(x.shape).astype(float), f, gx, gz) > 0.01

    built = on(buildings)
    weight = (
        (~(water | on(blocked)))
        * np.where(built, 0.40, 1.0)
        * np.where(inside, 1.0, 0.35)
    )
    # Robust kernel regression in metres. Sparse isolated urban returns
    # do not determine a whole block. Keep the old local relief between posts.
    u = np.rint((gx - f["x"]) / STEP).astype(int)
    v = np.rint((gz - f["z"]) / STEP).astype(int)

    def smooth(w, sigma):
        a = np.zeros_like(x, float)
        a[v, u] = w
        return nd.gaussian_filter(a, sigma / STEP, mode="constant")

    prior = smooth(weight * residual, 42) / np.maximum(smooth(weight, 42), 1e-9)
    error = residual - prior[v, u]
    # The 30 m cell at a roof/terrace can be many metres too high.
    # It cannot establish that a whole flat floor needs to move uphill.
    weight[built & (residual > 6)] *= 0.15
    w = weight / np.sqrt(1 + (error / 2.0) ** 2)
    density = smooth(w, 18)
    target = (smooth(w * residual, 18) + prior * 0.00075) / (density + 0.00075)
    target = np.clip(target, -4.7, 4.7)
    # Regularize the old mixed terrain and new observations where the
    # neighbourhood itself is incoherent, rather than matching roof spikes.
    scatter = smooth(w * abs(error), 24) / np.maximum(smooth(w, 24), 1e-8)
    target *= 1 / np.maximum(1.0, 0.78 + 0.32 * scatter)
    reliability = np.clip(density * 60, 0.125, 1.0)
    controls = survey()
    # Retain the local tied levels where more specific evidence exists.
    a, b, h = controls.T
    ctrl = np.zeros_like(target)
    ctrl[
        np.rint((b - f["z"]) / STEP).astype(int),
        np.rint((a - f["x"]) / STEP).astype(int),
    ] = 1
    tied = nd.gaussian_filter(ctrl, 3) * 1000
    target /= 1 + tied
    # Positive urban residuals are susceptible to canopy and rooftop
    # returns, even beyond the edges of the mapped buildings.
    target = np.minimum(target, 0) + 0.91 * np.maximum(target, 0)
    reliability += tied
    # Damped diffusion across original grades with a data tether and a
    # common displacement per rigid component, followed by a slope bound.
    flat = group.ravel()

    def pooled(y):
        return np.bincount(flat, weights=y.ravel(), minlength=n)

    count = pooled(np.ones_like(x))
    evidence = pooled(reliability * target)
    strength = pooled(reliability)
    field = (evidence / strength)[group]
    pins = pooled((nd.maximum_filter(ctrl, 3) > 0).astype(float)) > 0
    # At gross urban outliers keep the existing local datum instead of
    # transferring a single roof return across a whole teaching complex.
    ties = np.zeros_like(target)
    extreme = (residual > 10) & inside
    ties[v[extreme], u[extreme]] = 1
    pins |= pooled(nd.maximum_filter(ties, 3)) > 0
    for _ in range(24):
        near = nd.gaussian_filter(field, 1.55)
        field = ((evidence + 3 * pooled(near)) / (strength + 3 * count))[group]
    field = constrain(pooled(field) / count, group, roads, pins)[group]
    # Smooth changes in slope close to rigid margins; re-impose the
    # constraints after smoothing and quantize once to millimetres.
    for _ in range(2):
        field = (pooled(nd.gaussian_filter(field, 1.18)) / count)[group]
    # Retain a 14% prior on local terrain under discordant DEMs.
    solution = 0.86 * constrain(pooled(field) / count, group, roads, pins)[group]
    # Apply a second, conservative pass where the surrounding dry
    # ground still disagrees coherently. Do not infer elevations from
    # isolated peaks, water, built cells or under-sampled edges.
    remaining = residual - sample(solution, f, gx, gz)
    dry = (~built & inside & (weight > 0)).astype(float)
    agree = smooth(dry * np.tanh(remaining / 2), 34)
    mass = smooth(dry, 34)
    support = agree / np.maximum(mass, 0.006)
    nudge = 0.32 * np.sign(support) * np.maximum(abs(support) - 0.35, 0)
    solution += (pooled(nudge / (1 + tied)) / count)[group]
    solution[pins[group]] = 0
    # Huashan return ramp, F1432–1444. The prior camera fit (+11.17
    # to +11.23%) is less steep than the model (+17.28%) over the
    # filmed run. Share the difference with adjoining ground subject
    # to the same rigid entries and gradient limits. The 10 m peak
    # used by the road audit is not the camera fit. No such evidence
    # exists for imposing a ramp shape on the northern arena access.
    station = (x + 976.5) * 0.90 - (z + 293.0) * 0.44
    across = (z + 293.0) * 0.90 + (x + 976.5) * 0.44
    ease = -0.30 * np.tanh(station / 11) * np.exp(
        -((station / 27) ** 2 + (across / 14) ** 2)
    )
    solution += (pooled(ease) / count)[group]
    # Limit angular changes at knots of the 4 m grid. This also keeps
    # most short faces close to their continuous-map interpolants.
    for _ in range(38):
        q = solution.copy()
        for w, v in ((solution, q), (solution.T, q.T)):
            curve = 0.5 * (w[2:] + w[:-2]) - w[1:-1]
            share = 0.22 * (curve - np.clip(curve, -0.013, 0.013))
            v[1:-1] += share
            v[2:] -= 0.5 * share
            v[:-2] -= 0.5 * share
        solution = (pooled(q) / count)[group]
        solution[pins[group]] = 0
    solution = fit_faces(solution, group, pins)
    solution = constrain(pooled(solution) / count, group, roads, pins, polish=True)[
        group
    ]
    mm = np.rint(solution * 1000).astype("<i2")
    field = mm * 0.001
    assert abs(mm).max() <= 5000
    for _, name, nodes in rigid:
        assert np.ptp(mm.ravel()[nodes]) == 0, name
    delta = sample(field, f, gx, gz)
    districts = np.argmin(
        [(gx - a) ** 2 + (gz - b) ** 2 for _, _, a, b in nav["districts"]], axis=0
    )
    change = sample(field, f, controls[:, 0], controls[:, 1])
    report = {
        "version": f["version"],
        "all": stats(residual, delta, inside),
        "dry": stats(residual, delta, inside & (weight > 0)),
        "controls": stats(h - bed_at(bed, f, a, b), change, np.ones(len(h), bool)),
        "districts": {
            name: stats(residual, delta, inside & (districts == i))
            for i, (_, name, _, _) in enumerate(nav["districts"])
        },
        "rigid": {
            kind: sum(k == kind for k, _, _ in rigid)
            for kind in sorted({k for k, _, _ in rigid})
        },
        "offset": [field.min(), np.median(field), field.max()],
    }
    # Auxiliary comparison is computed only after solving, never serialized
    # to the project, and has no influence on the distributed offset field.
    if aux:
        ax, az, ref = terrain(aux)
        assert np.allclose(ax[valid], gx, atol=0.0001, rtol=0) and np.allclose(
            az[valid], gz, atol=0.0001, rtol=0
        )
        report["fabdem"] = stats(ref[valid] - bed_at(bed, f, gx, gz), delta, inside)
    for axis in (0, 1):
        slope = abs(np.diff(field, axis=axis)) / STEP
        onroad = np.take(roads, np.arange(slope.shape[axis]), axis=axis)
        assert slope.max() <= 0.04026 and slope[onroad].max() <= 0.01726
        report["slope" + str(axis)] = [slope.max(), slope[onroad].max()]
    data = {
        "schema": 1,
        "x": f["x"],
        "z": f["z"],
        "step": STEP,
        "cols": x.shape[1],
        "rows": x.shape[0],
        "source": f["source"],
        "bed": hashlib.sha256((folder / "bed.bin").read_bytes()).hexdigest(),
        "gedtm": DIGEST,
        "delta": base64.b64encode(
            zlib.compress(
                np.diff(mm, axis=1, prepend=np.zeros((len(mm), 1), "<i2"))
                .astype("<i2")
                .tobytes(),
                9,
            )
        ).decode(),
    }
    out.write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8")
    (folder / "fit.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    np.save(folder / "offset.npy", field)
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--compare", type=Path)
    args = parser.parse_args()
    bake(args.folder, args.out, args.compare)
