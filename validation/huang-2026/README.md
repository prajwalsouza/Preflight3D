# Printed PLA validation: Huang–Zhang 2026

Source: [Mendeley Data, version 2](https://data.mendeley.com/datasets/8jxw5533py/2),
DOI **10.17632/8jxw5533py.2**, CC BY 4.0.
[Associated paper](https://pmc.ncbi.nlm.nih.gov/articles/PMC13333362/),
DOI **10.1016/j.dib.2026.113015**.

## Retained evidence

- `source/cad/`: 11 original STEP files.
- `source/data/`: 7 original Excel workbooks and the authors’ README.
- `source/fem/`: two original Abaqus input decks for the AR5 specimen.
- `manifest.json`: source URLs, sizes, hashes and attribution.
- `metadata/`: publisher file inventory.
- `checks/`: source audit and STL readback records.
- `derived/`: closed STL versions of Test3 and Test6, in millimetres.
- `calculix/`: local modal results for two material cases and 4, 3 and 2 mm meshes.

The 21 original files total 20,453,276 bytes. The first audit confirmed their publisher
hashes, ZIP integrity of all seven workbooks and 10 valid CAD solids. The calibration
cube STEP contains no transferable geometry. These checks establish file usability.

## Modal case: Test3-2

`run_calculix.py` uses the production CalculiX adapter and `Test3 AR5.0.STEP`.
The CAD is trimmed to its 250 mm free section, then scaled to the measured
**246.84 × 49.64 × 4.042 mm** free span. All displacements are fixed at x=0.
Build direction Z is an assumption. The specimen is treated as a fully filled solid.

The app PLA preset uses Eplane=2.4 GPa, Ebuild=1.2 GPa, Gplane=0.82 GPa,
Gbuild=0.45 GPa and density=1240 kg/m³. A separate case uses the paper’s
isotropic E=2.1 GPa, ν=0.30 and density=1185 kg/m³. Neither is fitted to the modal data.

| Mode | Experimental Hz | App PLA, 2 mm mesh Hz | Error |
|---|---:|---:|---:|
| First bending | 15.25 | 15.07240 | −1.165% |
| Second bending | 98.50 | 94.16414 | −4.402% |
| First torsion | 140.50 | 136.28900 | −2.997% |
| Third bending | 277.00 | 263.13180 | −5.007% |
| Fourth bending | 543.50 | 514.32390 | −5.368% |

The 2 mm mesh has 62,941 nodes and 35,238 C3D10 tetrahedra. From 3 to 2 mm,
the largest modal change is about 0.14%. The paper’s isotropic case reaches an
8.85% experimental error. Frequency comparisons are conditional on the fixture assumptions.

Experimental targets come from `1-1 Modal Test Experiment and Numerical Results.xlsx`,
sheet `Modal Test Result`, **E33:F37**. The raw spectrum is in `1-2 Original data of modal tests.xlsx`,
sheet `Original data of modal test`, columns **AA:AB** starting at row 5.
Specimen dimensions are in `2-2 Specimen tolerance.xlsx`, sheet `Specimen tolerance`, **G39:I39**.

## Source ambiguities

- The paper, CAD and workbook imply different mounting/free-length conventions.
  The effective 246.84 mm free span used here comes from the workbook interpretation.
- “Horizontal Print” does not completely specify the raster/material-axis mapping.
- Material-property cell B3 contains a numeric string with a trailing backtick.
  Some reported statistics omit displayed entries or use mismatched populations.
- The reported modal means omit one displayed specimen; compare an individual specimen.
- Test4’s filename and inspected geometry disagree. Reconcile labels before using stepped specimens.

See `checks/audit.json` for the complete original audit. The source files are preserved byte for byte.

## Reproduce

Install the app dependencies and CalculiX, then run from the repository root:

```powershell
./.venv/Scripts/python.exe validation/huang-2026/run_calculix.py
# Only the fine mesh:
./.venv/Scripts/python.exe validation/huang-2026/run_calculix.py --sizes 2
```

`--cases app-pla-z paper` selects the two material cases. Mesh, input, FRD, DAT and logs
are retained in ignored `data/validation-calculix/`. JSON results include all ten computed
modes, mode-family matching and experimental errors.

To repeat the source-only audit, install `validation/requirements.txt` and run
`check_benchmark.py`; `download.py` can retrieve the originals again from the publisher.

This benchmark does **not** validate PETG, sparse infill, fracture, fatigue, creep,
thermal expansion or print warpage. Analytical thermal tests are in the app acceptance suite.
