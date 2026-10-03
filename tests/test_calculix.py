"""Real local-solver acceptance tests. Run: python -m unittest discover -s tests -v"""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
import calculix_engine as ccx
import formcheck as fc
import formcheck_mcp as mcp
import formcheck_parts as parts


@unittest.skipUnless(ccx.binary(), 'Install CalculiX to run numerical acceptance tests')
class SolverPhysics(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix='preflight-test-')
        cls.folder = Path(cls.tmp.name)
        with parts.GMSH_LOCK:
            g = parts._gmsh(); g.model.occ.addBox(0, 0, 0, 100, 10, 4); g.model.occ.synchronize()
            g.option.setNumber('Mesh.MeshSizeMax', 2)
            g.option.setNumber('Mesh.MeshSizeMin', .5)
            g.model.mesh.generate(3); g.model.mesh.setOrder(2)
            cls.mesh = ccx.extract_mesh(g)
        cls.fixed = np.flatnonzero(cls.mesh['points'][:, 0] < 1e-8).tolist()
        # Resolve actual end-face quadratic triangles and use production traction.
        cls.end = next(v for v in cls.mesh['surfaces'].values()
                       if np.all(cls.mesh['points'][v, 0] > .1-1e-8))
        cls.root = next(v for v in cls.mesh['surfaces'].values()
                        if np.all(cls.mesh['points'][v, 0] < 1e-8))
        cls.mesh['mark_triangles'] = [cls.root, cls.end]
        cls.marks = [{'kind': 'fixed'}, {'kind': 'load', 'dir': [0, 0, -1], 'force_n': 1}]

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def solve(self, name, axis='z', material='PLA', heat=None):
        fixed, forces = ccx.boundary_loads(self.mesh, self.marks)
        np.testing.assert_allclose(forces.sum(0), [0, 0, -1], atol=1e-12)
        path = self.folder / (name + '.inp')
        ccx.write_deck(path, self.mesh, parts.MATERIALS[material], axis, fixed,
                       forces if heat is None else None, temperature=heat)
        ccx.execute(path)
        fields = ccx.read_frd(path.with_suffix('.frd'), len(self.mesh['points']))
        u = next(d['values'][:, :3] for d in fields if d['name'] == 'DISP')
        self.assertTrue(np.isfinite(u).all())
        np.testing.assert_allclose(u[self.fixed], 0, atol=1e-10)
        return u, path

    def test_bending_direction_material_and_reaction(self):
        u, path = self.solve('bending')
        expected = .1**3 / (3*parts.MATERIALS['PLA']['e_plane']*(.01*.004**3/12))
        tip = -u[np.unique(self.end), 2].mean()
        self.assertLess(abs(tip/expected-1), .025)  # clamp/shear effects allowed
        self.assertGreater(ccx.von_mises(ccx.integration_stress(path.with_suffix('.dat'))).max(), 1e6)
        # Force balance independently checks nodal loading and constraint handling.
        dat = path.with_suffix('.dat').read_text()
        reaction = dat.split('total force')[-1].splitlines()
        totals = next([float(v) for v in line.split()] for line in reaction if len(line.split()) == 3 and 'E' in line)
        np.testing.assert_allclose(totals, [0, 0, 1], atol=1e-5)
        ux, _ = self.solve('build-x', axis='x')
        self.assertGreater(-ux[np.unique(self.end), 2].mean()/tip, 1.8)
        petg, _ = self.solve('petg', material='PETG')
        ratio = parts.MATERIALS['PLA']['e_plane']/parts.MATERIALS['PETG']['e_plane']
        self.assertLess(abs((-petg[np.unique(self.end), 2].mean()/tip)/ratio - 1), .04)

    def test_thermal_expansion_reference_and_build_direction(self):
        u, _ = self.solve('thermal-z', heat=40)
        expected = .1 * parts.MATERIALS['PLA']['cte_plane'] * 20
        self.assertLess(abs(u[np.unique(self.end), 0].mean()/expected-1), .03)
        ux, _ = self.solve('thermal-x', axis='x', heat=40)
        expected_x = .1 * parts.MATERIALS['PLA']['cte_build'] * 20
        self.assertLess(abs(ux[np.unique(self.end), 0].mean()/expected_x-1), .03)
        zero, _ = self.solve('thermal-reference', heat=20)
        self.assertLess(np.abs(zero).max(), 1e-12)

    def test_closed_surface_upload_mesh(self):
        # The upload route shares this surface representation for STL/OBJ/3MF.
        p = self.mesh['points'] * 1000
        tri = self.mesh['skin'][:, :3]
        used, ids = np.unique(tri, return_inverse=True)
        preview = parts.part_mesh_from_triangles(p[used], ids.reshape(-1, 3), 'test-upload')
        marks = fc.default_upload_marks(preview)
        volume = ccx.mesh_part('test-upload', {'format': 'stl'}, {}, preview, marks, self.folder)
        fixed, forces = ccx.boundary_loads(volume, marks)
        self.assertGreater(len(volume['tets']), 10)
        np.testing.assert_allclose(forces.sum(0), np.array(marks[1]['dir'])*marks[1]['force_n'], atol=1e-10)
        # The parsed fields must be finite and the generated volume usable by ccx.
        deck = self.folder / 'surface.inp'
        ccx.write_deck(deck, volume, parts.MATERIALS['PLA'], 'z', fixed, forces)
        ccx.execute(deck)
        self.assertTrue(ccx.read_frd(deck.with_suffix('.frd'), len(volume['points'])))


class Routing(unittest.TestCase):
    def test_results_and_fields_on_fresh_checkout(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); (root / 'runs').mkdir()
            with patch.object(fc, 'FC', root), patch.object(fc, 'RUNS_BUILTIN', root / 'runs'):
                fc.result_path('hook').write_text(json.dumps({'engine': 'calculix', 'solver': {'fields': 'hook-fields.json'}}))
                fc.result_path('hook').with_name('hook-fields.json').write_text(json.dumps({'engine': 'calculix'}))
                self.assertEqual(fc.get_result('hook', engine='calculix')['engine'], 'calculix')
                self.assertEqual(fc.get_fields('hook', engine='calculix')['engine'], 'calculix')

    def test_local_dispatch_and_missing_binary(self):
        with patch.object(ccx, 'run', return_value={'engine': 'calculix'}) as local:
            self.assertEqual(fc.run_solver('calculix')['engine'], 'calculix')
            local.assert_called_once()
        with patch.object(fc, 'engines', return_value=[{'id': 'calculix', 'available': False, 'message': 'install CalculiX'}]):
            with self.assertRaisesRegex(ValueError, 'install CalculiX'):
                fc.start({'part': 'hook', 'analyses': ['load']})

    def test_mcp_defaults(self):
        with patch.object(mcp, 'api', return_value={}) as api:
            mcp.call('preflight_run', {'part': 'hook', 'analyses': ['load', 'heat']})
            body = api.call_args.args[2]
            self.assertEqual(body['engine'], 'calculix')
            self.assertEqual(body['analyses'], ['load', 'heat'])

    def test_layer_requires_force_and_rejects_unknown_engine(self):
        with self.assertRaisesRegex(ValueError, 'Engine must'):
            fc.start({'part': 'hook', 'engine': 'magic'})
        with self.assertRaisesRegex(ValueError, 'load face'):
            fc.start({'part': 'hook', 'analyses': ['layer'], 'marks': [{'kind': 'fixed', 'bbox': [0,0,0,1,1,1]}]})


if __name__ == '__main__':
    unittest.main()
