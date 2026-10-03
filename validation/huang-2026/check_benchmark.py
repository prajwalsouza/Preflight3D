"""Read-only source audit; writes its findings and two derived STL meshes locally.

No solver is called. Dependencies: openpyxl, numpy, gmsh, cadquery-ocp (OCP).
"""
import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import statistics
import sys
import xml.etree.ElementTree as ET
from zipfile import ZipFile

import gmsh
import numpy as np
from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "source" / "data"
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def workbook_inventory(path):
    w = load_workbook(path, read_only=True, data_only=False)
    result = {"file": path.name, "sheets": [
        {"name": s.title, "rows": s.max_row, "columns": s.max_column} for s in w
    ]}
    w.close()
    with ZipFile(path) as z:
        result["zip_crc_ok"] = z.testzip() is None
        result["external_link_parts"] = [n for n in z.namelist() if n.startswith("xl/externalLinks/externalLink") and n.endswith(".xml")]
        result["formula_count"] = 0
        result["error_cells"] = []
        result["formula_caches_missing"] = []
        for name in z.namelist():
            if not (name.startswith("xl/worksheets/sheet") and name.endswith(".xml")):
                continue
            with z.open(name) as stream:
                for _, elem in ET.iterparse(stream, events=("end",)):
                    if elem.tag == NS + "c":
                        if elem.get("t") == "e":
                            result["error_cells"].append({"part": name, "cell": elem.get("r"), "value": elem.findtext(NS + "v")})
                        if elem.find(NS + "f") is not None:
                            result["formula_count"] += 1
                            if elem.findtext(NS + "v") in (None, ""):
                                result["formula_caches_missing"].append({"part": name, "cell": elem.get("r")})
                        elem.clear()
                    elif elem.tag == NS + "row":
                        elem.clear()
    return result


def load_first(name, formulas=False):
    return load_workbook(DATA / name, read_only=False, data_only=not formulas)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--ocp-library", type=Path, help="Optional directory containing the OCP package")
    args = parser.parse_args()
    if args.ocp_library:
        sys.path.insert(0, str(args.ocp_library))
    from OCP.STEPControl import STEPControl_Reader
    from OCP.BRepCheck import BRepCheck_Analyzer

    manifest = json.loads((ROOT / "manifest.json").read_text())
    findings = {"checked_at_utc": datetime.now(timezone.utc).isoformat(), "solver_run": False,
                "software": {"python": sys.version.split()[0], "gmsh": gmsh.__version__},
                "integrity": [], "workbooks": [], "cad": []}
    for f in manifest["files"]:
        content = (ROOT / f["path"]).read_bytes()
        findings["integrity"].append({"path": f["path"], "matches_publisher":
            len(content) == f["bytes"] and hashlib.sha256(content).hexdigest() == f["publisher_sha256"]})
    for p in sorted(DATA.glob("*.xlsx")):
        audit = workbook_inventory(p)
        findings["workbooks"].append(audit)
        print(f"Workbook {p.name}: {len(audit['sheets'])} sheets, {len(audit['error_cells'])} cached errors", flush=True)

    m = load_first("3-1 Material property.xlsx")
    mf = load_first("3-1 Material property.xlsx", True)
    findings["material_checks"] = {
        "sheet": m.active.title, "B3_value": m.active["B3"].value,
        "E3_formula": mf.active["E3"].value, "E3_cached_MPa": m.active["E3"].value,
        "three_value_mean_if_trailing_backtick_removed_MPa": statistics.mean([float(m.active["B3"].value.rstrip("`")), m.active["C3"].value, m.active["D3"].value]),
        "J12_overall_mean_formula": mf.active["J12"].value, "J12_cached_MPa": m.active["J12"].value,
        "K12_overall_std_formula": mf.active["K12"].value, "K12_cached_MPa": m.active["K12"].value,
        "source_modified": False,
    }
    m.close(); mf.close()
    modes = load_first("1-1 Modal Test Experiment and Numerical Results.xlsx")
    formulas = load_first("1-1 Modal Test Experiment and Numerical Results.xlsx", True)
    dims = load_first("2-2 Specimen tolerance.xlsx")
    s = modes.active
    references = [{"mode": s[f"E{r}"].value, "frequency_hz": s[f"F{r}"].value, "cell": f"F{r}"} for r in range(33,38)]
    findings["test3_2"] = {
        "geometry_file": "source/cad/Test3 AR5.0.STEP", "specimen": "Test3-2",
        "reference_workbook": "1-1 Modal Test Experiment and Numerical Results.xlsx",
        "sheet": s.title, "experimental_modes": references,
        "dimensional_mean_cells": {c: dims.active[c].value for c in ["G39", "H39", "I39"]},
        "print_label_I31": dims.active["I31"].value,
        "normalization_formula_H33": formulas.active["H33"].value,
        "first_mode_mean_M33": {"formula": formulas.active["M33"].value, "cached_hz": s["M33"].value,
             "three_displayed_specimen_mean_hz": statistics.mean([s["B33"].value,s["F33"].value,s["J33"].value])},
        "reported_resolution_H39_hz": s["H39"].value,
    }
    modes.close(); formulas.close(); dims.close()
    spectra = load_workbook(DATA / "1-2 Original data of modal tests.xlsx", read_only=True, data_only=True)
    xy = np.array([(a,b) for a,b in spectra.active.iter_rows(min_row=5,min_col=27,max_col=28,values_only=True)
                   if isinstance(a,(int,float)) and isinstance(b,(int,float))], dtype=float)
    assert xy.size and np.isfinite(xy).all()
    peaks = np.where((xy[1:-1,1] > xy[:-2,1]) & (xy[1:-1,1] >= xy[2:,1]))[0] + 1
    nearest = []
    for ref in references:
        i = peaks[np.argmin(abs(xy[peaks,0] - ref["frequency_hz"]))]
        nearest.append({**ref, "nearest_local_max_hz": float(xy[i,0]), "delta_hz": float(xy[i,0]-ref["frequency_hz"]), "spectrum_row": int(i+5)})
    findings["test3_2"]["raw_spectrum"] = {
        "workbook": "1-2 Original data of modal tests.xlsx", "sheet": spectra.active.title,
        "columns": "AA:AB", "points": len(xy), "min_hz": float(xy[0,0]), "max_hz": float(xy[-1,0]),
        "step_sizes_hz": np.unique(np.round(np.diff(xy[:,0]),8)).tolist(),
        "strictly_increasing": bool(np.all(np.diff(xy[:,0]) > 0)), "nearest_peaks": nearest,
        "note": "Local maxima confirm frequency consistency only; mode shapes have not been independently classified.",
    }
    spectra.close()

    derived = ROOT / "derived"
    derived.mkdir(exist_ok=True)
    gmsh.initialize()
    gmsh.option.setNumber("General.Terminal", 0)
    try:
        for p in sorted((ROOT / "source" / "cad").glob("*.STEP")):
            reader = STEPControl_Reader()
            status = reader.ReadFile(str(p))
            roots = reader.TransferRoots()
            shape = reader.OneShape()
            record = {"file": p.name, "step_read_status": str(status), "transferred_roots": roots,
                      "shape_is_null": shape.IsNull(), "brep_valid": False if shape.IsNull() else BRepCheck_Analyzer(shape).IsValid()}
            gmsh.clear()
            gmsh.model.occ.importShapes(str(p))
            gmsh.model.occ.synchronize()
            solids = gmsh.model.getEntities(3)
            record["solid_count"] = len(solids)
            if solids:
                box = np.array(gmsh.model.getBoundingBox(-1,-1))
                record["bounding_box_mm"] = np.round(box, 6).tolist()
                record["extents_mm"] = np.round(box[3:] - box[:3], 6).tolist()
                record["volume_mm3"] = sum(gmsh.model.occ.getMass(*s) for s in solids)
                verts = np.array([gmsh.model.getValue(0,t,[]) for _,t in gmsh.model.getEntities(0)])
                if "fef" in p.name:
                    thin = verts[(np.isclose(verts[:,2],1.5) | np.isclose(verts[:,2],2.5)) & (verts[:,0] > 100)]
                    record["thin_section_chord_width_mm_at_tip"] = float(np.ptp(thin[:,1]))
                    record["thin_section_fraction_percent"] = round(100 * np.ptp(thin[:,1]) / 50, 6)
                if p.name.startswith(("Test3 ","Test6 ")):
                    gmsh.option.setNumber("Mesh.MeshSizeMin", 1)
                    gmsh.option.setNumber("Mesh.MeshSizeMax", 3)
                    gmsh.option.setNumber("Mesh.MeshSizeFromCurvature", 20)
                    gmsh.option.setNumber("Mesh.ElementOrder", 1)
                    gmsh.option.setNumber("Mesh.Binary", 1)
                    gmsh.model.mesh.generate(2)
                    _, triangles = gmsh.model.mesh.getElementsByType(2)
                    triangles = np.array(triangles).reshape(-1,3)
                    edges = Counter(tuple(sorted((int(a),int(b)))) for t in triangles for a,b in [(t[0],t[1]),(t[1],t[2]),(t[2],t[0])])
                    stl = derived / ("Test3-AR5-uniform-mm.stl" if p.name.startswith("Test3 ") else "Test6-AR5-actual-fef25-mm.stl")
                    gmsh.write(str(stl))
                    record["derived_stl"] = {"path": stl.relative_to(ROOT).as_posix(), "triangles": len(triangles),
                        "boundary_or_nonmanifold_edges": sum(v != 2 for v in edges.values()), "coordinate_units": "mm",
                        "sha256": hashlib.sha256(stl.read_bytes()).hexdigest()}
            findings["cad"].append(record)
            print(f"CAD {p.name}: {len(solids)} solids, BRep valid={record['brep_valid']}", flush=True)
    finally:
        gmsh.finalize()
    checks = ROOT / "checks"
    checks.mkdir(exist_ok=True)
    (checks / "audit.json").write_text(json.dumps(findings, indent=2), encoding="utf-8")
    print("Saved checks/audit.json; no source files changed, no solver run.")


if __name__ == "__main__":
    main()
