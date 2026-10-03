"""Geometry checks for 3D printing that run locally in a few seconds.

Every check returns a status (pass / warn / fail / info), a headline number,
a plain-language explanation, and the data the 3D view needs to show where
the problem is. Thresholds are rules of thumb for a 0.4 mm nozzle at 0.2 mm
layers, and they are stated in the result.
"""
from __future__ import annotations

import base64
import math

import numpy as np

from formcheck_parts import MATERIALS, PRINTERS, SLICER_DEFAULTS
AXES = {'z': np.array([0., 0, 1]), 'y': np.array([0., 1, 0]), 'x': np.array([1., 0, 0])}
CHECKS = {
    'watertight': ('Watertight mesh', 'A closed, manifold surface. Slicers and solvers need it, and open edges become holes.'),
    'walls': ('Wall thickness', 'Walls under two extrusion lines print poorly or vanish.'),
    'leak': ('Leak-proof walls', 'For liquids: closed mesh and at least three perimeters everywhere.'),
    'overhang': ('Overhangs & supports', 'Downward faces steeper than your overhang angle need support material.'),
    'bedfit': ('Fits the printer', 'Part extents against the chosen printer’s build volume.'),
    'adhesion': ('Bed contact & tipping', 'First-layer area, tall-and-narrow tipping risk, and warping of long bases.'),
    'softening': ('Heat softening', 'Service temperature against the material’s heat deflection temperature.'),
    'cost': ('Material, time & cost', 'Estimated filament, print time and cost, with the other materials for comparison.'),
}


def b64(a, dtype):
    return base64.b64encode(np.ascontiguousarray(a, dtype=dtype).tobytes()).decode()


def tri_geometry(pts, tris):
    p = pts[tris]
    n = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    area = np.linalg.norm(n, axis=1) / 2
    return p, n / (2 * area[:, None] + 1e-30), area


def vertex_normals(pts, tris, n, area):
    vn = np.zeros_like(pts)
    for k in range(3):
        np.add.at(vn, tris[:, k], n * area[:, None])
    return vn / (np.linalg.norm(vn, axis=1, keepdims=True) + 1e-30)


def ray_thickness(pts, tris, origins, dirs, chunk=96):
    """Distance from each origin along dir to the first other surface (Möller–Trumbore)."""
    pts = pts.astype(np.float32); origins = origins.astype(np.float32); dirs = dirs.astype(np.float32)
    v0 = pts[tris[:, 0]]; e1 = pts[tris[:, 1]] - v0; e2 = pts[tris[:, 2]] - v0
    out = np.full(len(origins), np.inf)
    for s in range(0, len(origins), chunk):
        o, d = origins[s:s + chunk, None, :], dirs[s:s + chunk, None, :]
        pv = np.cross(d, e2)
        det = np.einsum('ijk,jk->ij', pv, e1)
        ok = np.abs(det) > 1e-12
        inv = np.where(ok, 1 / np.where(ok, det, 1), 0)
        tv = o - v0
        u = np.einsum('ijk,ijk->ij', tv, pv) * inv
        qv = np.cross(tv, e1)
        v = np.einsum('ijk,ijk->ij', d, qv) * inv
        t = np.einsum('jk,ijk->ij', e2, qv) * inv
        hit = ok & (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 1e-4)
        out[s:s + chunk] = np.where(hit, t, np.inf).min(axis=1)
    return out


def edge_report(tris):
    """Boundary, non-manifold and inconsistently oriented edges."""
    e = np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
    key = np.sort(e, axis=1)
    uniq, inv, count = np.unique(key, axis=0, return_inverse=True, return_counts=True)
    inv = inv.ravel()
    boundary = uniq[count == 1]
    nonmanifold = uniq[count > 2]
    # a correctly oriented closed mesh walks every shared edge once in each direction
    fwd = (e[:, 0] < e[:, 1]).astype(int)
    per = np.zeros(len(uniq), int); np.add.at(per, inv, fwd)
    flipped = uniq[(count == 2) & (per != 1)]
    return boundary, nonmanifold, flipped


def components(n_pts, tris):
    parent = np.arange(n_pts)
    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]; a = parent[a]
        return a
    for a, b, c in tris:
        for u, v in ((a, b), (b, c)):
            ru, rv = find(u), find(v)
            if ru != rv:
                parent[ru] = rv
    return len({find(v) for v in np.unique(tris)})


def slicer(setup):
    s = {**SLICER_DEFAULTS, **{k: setup[k] for k in SLICER_DEFAULTS if k in setup}}
    s['line_mm'] = round(1.125 * s['nozzle_mm'], 3)        # typical extrusion width for the nozzle
    return s


def printer_of(setup):
    pr = dict(PRINTERS.get(setup.get('printer'), PRINTERS['bambu-x1']))
    if setup.get('printer') == 'custom' and setup.get('bed'):
        pr['bed'] = [float(v) for v in setup['bed']]
    return pr


def estimate_print(volume, area, mat, sl, speed=1.0):
    shell = min(volume, area * sl['walls'] * sl['line_mm'])
    printed = shell + sl['infill_pct'] / 100 * max(volume - shell, 0)
    grams = printed * mat['density'] * 1e-6
    # ~8 mm³/s for a 0.4 mm nozzle at 0.2 mm layers on a 2020 bed-slinger, scaled by bead size and machine class
    flow = min(8.0 * (sl['nozzle_mm'] / .4) * (sl['layer_mm'] / .2) * speed, 40.0)
    hours = printed / flow * 1.25 / 3600
    return {'printed_mm3': printed, 'grams': grams, 'metres': printed / (math.pi * .875 ** 2) / 1000,
            'hours': hours, 'cost': grams / 1000 * mat['price_kg']}


def run_checks(mesh, setup, wanted=None):
    wanted = set(wanted or CHECKS)
    pts = np.asarray(mesh['positions'], float); tris = np.asarray(mesh['triangles'], int)
    raw = mesh.get('raw_triangles'); raw = tris if raw is None else np.asarray(raw, int)
    p, n, area = tri_geometry(pts, tris)
    total_area = float(area.sum())
    mat = MATERIALS[setup['material']]; axis = setup.get('axis', 'z'); b = AXES[axis]
    T = float(setup.get('temperature_c', 25)); printer = printer_of(setup); sl = slicer(setup); w = sl['line_mm']
    volume = mesh.get('volume_mm3') or 0.0
    lo, hi = pts.min(0), pts.max(0); size = hi - lo
    out = {}

    def put(cid, status, value, unit, detail, **viz):
        out[cid] = {'id': cid, 'title': CHECKS[cid][0], 'why': CHECKS[cid][1], 'status': status,
                    'value': value, 'unit': unit, 'detail': detail, **viz}

    boundary, nonmanifold, flipped = edge_report(raw)
    closed = not len(boundary) and not len(nonmanifold) and (mesh.get('solids', 1) or 0) >= 1
    if 'watertight' in wanted or 'leak' in wanted:
        bad = np.concatenate([boundary, nonmanifold, flipped]) if len(boundary) + len(nonmanifold) + len(flipped) else np.zeros((0, 2), int)
        parts = components(len(pts), raw)
        if closed and not len(flipped):
            status, detail = 'pass', f'Closed and manifold: every edge is shared by exactly two faces. {parts} separate bod{"y" if parts == 1 else "ies"}.'
        elif closed:
            status, detail = 'warn', f'Closed, but {len(flipped)} edges have inconsistent face winding. Most slicers repair this.'
        else:
            status = 'fail'
            detail = f'{len(boundary)} open edges and {len(nonmanifold)} non-manifold edges. Holes must be closed before slicing or solving.'
        if 'watertight' in wanted:
            put('watertight', status, int(len(boundary) + len(nonmanifold)), 'problem edges', detail,
                edges=b64(bad.ravel(), '<u4'), bodies=parts)

    thickness = None
    if wanted & {'walls', 'leak'}:
        vn = vertex_normals(pts, tris, n, area)
        diag = float(np.linalg.norm(size))
        sample = np.arange(len(pts)) if len(pts) <= 3500 else np.linspace(0, len(pts) - 1, 3500).astype(int)
        t = ray_thickness(pts, tris, pts[sample] - vn[sample] * diag * 2e-5, -vn[sample])
        thickness = np.full(len(pts), np.nan); thickness[sample] = np.minimum(t, diag)
        if len(sample) < len(pts):  # fill unsampled vertices from neighbours
            for _ in range(4):
                miss = np.isnan(thickness)
                if not miss.any():
                    break
                acc = np.zeros(len(pts)); cnt = np.zeros(len(pts))
                for a, c in ((0, 1), (1, 2), (2, 0), (1, 0), (2, 1), (0, 2)):
                    src = thickness[tris[:, c]]; ok = ~np.isnan(src)
                    np.add.at(acc, tris[ok, a], src[ok]); np.add.at(cnt, tris[ok, a], 1)
                fill = miss & (cnt > 0); thickness[fill] = acc[fill] / cnt[fill]
        thickness = np.nan_to_num(thickness, nan=diag)
        tri_t = thickness[tris].mean(axis=1)
        thin2 = float(area[tri_t < 2 * w].sum()); thin3 = float(area[tri_t < 3 * w].sum())
        tmin = float(np.percentile(thickness, 1))
        if 'walls' in wanted:
            status = 'fail' if thin2 > .002 * total_area else 'warn' if thin3 > .01 * total_area else 'pass'
            put('walls', status, round(tmin, 2), 'mm thinnest (1st pct.)',
                f'With a {sl["nozzle_mm"]:g} mm nozzle ({w:g} mm lines): {thin2:.0f} mm² of surface is thinner than two lines '
                f'({2 * w:.2f} mm) and {thin3:.0f} mm² is under three ({3 * w:.2f} mm).',
                field=b64(thickness, '<f4'), min_mm=tmin, line_mm=w)
        if 'leak' in wanted:
            if not closed:
                status, detail = 'fail', 'The surface is not closed, so liquid has a geometric path out.'
            elif thin3 > .002 * total_area:
                status, detail = 'warn', (f'{thin3:.0f} mm² of wall is under three perimeters ({3 * w:.2f} mm at {sl["nozzle_mm"]:g} mm); '
                                          'FDM walls this thin often weep. Thicken them, or use a smaller nozzle so more perimeters fit.')
            elif sl['walls'] < 3:
                status, detail = 'warn', f'Walls are thick enough, but the slicer is set to {sl["walls"]} perimeter{"s" if sl["walls"] != 1 else ""}; use 3 or more for liquids.'
            else:
                status, detail = 'pass', 'Closed surface with at least three perimeters of wall everywhere. Still test-fill: seams and under-extrusion leak.'
            put('leak', status, round(tmin, 2), 'mm thinnest wall', detail)

    if 'overhang' in wanted:
        h = p @ b; base = float((pts @ b).min())
        down = -(n @ b)
        on_bed = h.min(axis=1) < base + .3
        ang = sl['overhang_deg']
        over = (down > math.cos(math.radians(ang))) & ~on_bed
        oa = float(area[over].sum())
        status = 'pass' if oa < max(.01 * total_area, 30) else 'warn'
        put('overhang', status, round(oa), 'mm² needs support',
            f'{oa:.0f} mm² ({oa / total_area * 100:.1f}% of the surface) faces down steeper than {ang:g}° from vertical when built along {axis.upper()}. '
            + ('Try another build direction.' if status == 'warn' else 'Prints without supports.'),
            triangles=b64(np.packbits(over), '<u1'), axis=axis)

    if 'bedfit' in wanted:
        along = float(size @ np.abs(b)); flat = [float(size[i]) for i in range(3) if not b[i]]
        bx, by, bz = printer['bed']
        fits_xy = (flat[0] <= bx and flat[1] <= by) or (flat[1] <= bx and flat[0] <= by)
        ok = fits_xy and along <= bz
        put('bedfit', 'pass' if ok else 'fail', round(max(along / bz, max(flat) / max(bx, by)) * 100), '% of build volume',
            f'Part {flat[0]:.0f} × {flat[1]:.0f} × {along:.0f} mm on a {printer["name"]} ({bx:g} × {by:g} × {bz:g} mm).'
            + ('' if ok else ' It does not fit: split it, scale it, or rotate it.'))

    if 'adhesion' in wanted:
        h = pts @ b; base = float(h.min()); height = float(h.max() - base)
        on_bed = (p @ b).max(axis=1) < base + .3
        contact = on_bed & ((n @ b) < -.98)
        ca = float(area[contact].sum())
        cp = p[contact].reshape(-1, 3) if contact.any() else pts
        foot = np.ptp(cp, axis=0); foot = [float(foot[i]) for i in range(3) if not b[i]]
        narrow = max(min(foot), 1e-6); ratio = height / narrow
        warp = setup['material'] in ('ABS', 'ASA', 'PC') and max(foot) > 120
        status = 'fail' if ca < 20 else 'warn' if ratio > 4 or ca < 100 or warp else 'pass'
        tips = []
        if ratio > 4: tips.append(f'it is {ratio:.1f}× taller than its narrowest base, so add a brim or lay it down')
        if ca < 100: tips.append('the first layer is small, so use a brim')
        if warp: tips.append(f'{setup["material"]} warps on bases over 120 mm, so use an enclosure and brim')
        put('adhesion', status, round(ca), 'mm² on the bed',
            f'First layer {ca:.0f} mm², footprint {foot[0]:.0f} × {foot[1]:.0f} mm, height {height:.0f} mm. '
            + ('; '.join(tips).capitalize() + '.' if tips else 'Stable on the bed.'),
            triangles=b64(np.packbits(contact), '<u1'))

    if 'softening' in wanted:
        margin = mat['hdt_c'] - T
        ok_mats = [k for k, m in MATERIALS.items() if m['hdt_c'] - T >= 15]
        status = 'fail' if margin <= 0 else 'warn' if margin < 15 else 'pass'
        put('softening', status, round(margin), '°C below softening',
            f'{mat["name"]} softens near {mat["hdt_c"]} °C; service is {T:.0f} °C. '
            + ('Above that, the stiffness numbers no longer apply and the part creeps or sags. ' if margin <= 0 else '')
            + (f'Materials with ≥15 °C margin: {", ".join(ok_mats)}.' if ok_mats else 'No listed filament has a 15 °C margin.'))

    if 'cost' in wanted:
        table = {k: estimate_print(volume, total_area, m, sl, printer.get('speed', 1)) for k, m in MATERIALS.items()}
        e = table[setup['material']]; layers = int(math.ceil(float(size @ np.abs(b)) / sl['layer_mm']))
        put('cost', 'info', round(e['grams'], 1), 'g of filament',
            f'About {e["metres"]:.1f} m of 1.75 mm filament, {e["hours"]:.1f} h on a {printer["name"]}, ${e["cost"]:.2f} in {mat["name"]}. '
            f'{layers} layers of {sl["layer_mm"]:g} mm, {sl["walls"]} walls, {sl["infill_pct"]:g}% infill, {volume / 1000:.1f} cm³ solid.',
            table=table, layers=layers)
    return out
