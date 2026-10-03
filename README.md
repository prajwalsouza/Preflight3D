# Preflight3D

**Check a 3D print before it exists.** A local app with an interactive 3D workspace,
floating controls, printability checks and real finite-element simulations.

![Preflight3D gripper stress view](docs/preflight3d.png)

## What it does

- Upload STEP, STL, OBJ, 3MF, GLB/glTF or OpenSCAD; try a robot gripper finger,
  water cup, dashboard phone mount or wall hook.
- Check closed surfaces, wall thickness, leak paths, overhangs, bed fit,
  first-layer contact, heat softening, and estimated material/time/cost.
- Mark fixed faces, bolt mounts and directional loads on the model.
- Use **CalculiX 2.23** locally for stress, displacement, tension across layers
  and thermal expansion. Gmsh generates quadratic C3D10 tetrahedral meshes.
- Choose PLA, PETG, ABS, ASA or PC and build X/Y/Z. The material stiffness,
  shear stiffness and expansion coefficients rotate with the build direction.
- Sweep dimensions, compare results and inspect colored fields directly on the part.
- Let an AI agent operate the same workflow through the included stdio MCP server.

## Run on Windows

Python 3.12 is recommended. From this folder:

```powershell
py -3.12 -m venv .venv
./.venv/Scripts/python.exe -m pip install -r requirements.txt
./.venv/Scripts/python.exe scripts/install_calculix.py
./start.ps1
```

Open **http://localhost:8765**. Use `./start.ps1 -Port 8766` for a second instance.
The installer downloads the official portable Windows solver, checks a pinned
SHA-256 hash and stores it in ignored `data/tools/`. No account or API key is required.

On Linux/macOS, install `ccx` through your package manager, create a Python environment,
install the same requirements and run `python app/serve.py`. Those platforms have not
been exercised in this Windows acceptance run. Set `CALCULIX_PATH` if `ccx` is not on PATH.

Optional settings are listed in `.env.example`: `CALCULIX_PATH`, `CALCULIX_THREADS`
(default 2), `PREFLIGHT_DATA_DIR` and `OPENSCAD_PATH`. OpenSCAD is needed only for `.scad` uploads.
The web server binds to loopback. It is a local workstation tool.

## API and MCP

Start a job with `POST /api/fc/run`:

```json
{"part":"hook","analyses":["load","layer","heat"],
 "setup":{"material":"PETG","axis":"z","temperature_c":40}}
```

Poll `/api/fc/status`, then read `/api/fc/result?id=hook` and `/api/fc/fields?id=hook`.
One job runs at a time. The optional `engine` value is `calculix`.

`.mcp.json` registers `app/formcheck_mcp.py` with a stdio MCP client. For Codex,
substitute your actual absolute checkout path:

```toml
[mcp_servers.preflight3d]
command = "P:/Github/Preflight3D/.venv/Scripts/python.exe"
args = ["P:/Github/Preflight3D/app/formcheck_mcp.py"]
```

Keep the web server running. Set `FORMCHECK_URL=http://127.0.0.1:8766` for a different port.
Tools cover listing parts, uploads, print checks, material comparisons, solves,
status, results, parameter ranking and sweeps. For example, call `preflight_run`
with `part: "hook"`, `material: "PETG"` and `analyses: ["load", "layer", "heat"]`.

## What the physics represents

The solid is a **homogeneous orthotropic approximation** with a weaker build direction.
It does not resolve individual deposited roads, layer bonds, infill voids or perimeters.
Layer height, walls and infill drive print estimates. Material values are illustrative
screening assumptions and need calibration for a specific filament and printer.

Thermal expansion means uniform service temperature relative to 20 °C with the marked
supports held. It does not simulate printing, cooling, creep or residual warpage.
The linear model is unreliable above the material’s softening range; the UI flags that.

Stress maxima are sensitive to mesh refinement, clamp edges and sampling. Integration-point
peaks and averaged surface fields can differ. Safety factors are screening estimates.
The measured displacement field and complete input decks remain available for review.

## Validation

```powershell
./.venv/Scripts/python.exe -m unittest discover -s tests -v
./.venv/Scripts/python.exe validation/huang-2026/run_calculix.py
```

Eight acceptance tests cover analytical cantilever bending, reaction balance,
build-direction changes, PETG stiffness, thermal expansion and zero-temperature-change,
closed mesh uploads, the four built-in CAD solids, and API/MCP routing.
Tests require the real installed solver. `requirements-tested.txt` records the exact
dependency versions used for these results. With the server running, execute
`python tests/smoke_api_mcp.py` for a real stdio MCP run of all checks on the PETG hook.

The [published PLA benchmark](validation/huang-2026/README.md) retains original CAD,
experimental workbooks, source hashes and local modal results on three mesh sizes.
The app PLA preset differs from the selected experiment by **1.16–5.37%**, under the
documented clamp and build-axis assumptions. This does not establish accuracy for other
materials, sparse infill, failure or print warpage.

Completed sample results ship with the app for immediate viewing. New input decks,
meshes, FRD/DAT fields and logs are saved in `data/formcheck/calculix/`; source benchmark
artifacts go to `data/validation-calculix/`. The recorded process timer includes file I/O.

## Source acknowledgments

- [CalculiX](https://www.dhondt.de/), GPL-2.0; the installer records binary/source URLs and license.
- [Gmsh](https://gmsh.info/), used for CAD and meshing.
- [Seeed Studio reBot gripper](app/models/README.md), CERN-OHL-W-2.0; license included.
- [Huang–Zhang experimental dataset](https://data.mendeley.com/datasets/8jxw5533py/2), CC BY 4.0.

This repository contains the Preflight3D app and its validation assets. Solver binaries,
local settings and generated raw solver files are excluded from version control.
