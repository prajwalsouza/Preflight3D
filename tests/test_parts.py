"""Exercise the extracted numeric geometry definitions and normalized STEP."""
from pathlib import Path
import sys
import unittest
import gmsh

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
import formcheck_parts as parts


class BuiltinGeometry(unittest.TestCase):
    def test_library_solids_and_dimensions(self):
        for pid, part in parts.PARTS.items():
            with self.subTest(part=pid):
                mesh = (parts.part_mesh_from_step(parts.finger_step(), pid)
                        if part.source == 'step' else parts.part_mesh_from_dsl(part))
                self.assertEqual(len(gmsh.model.getEntities(3)), 1)
                self.assertGreater(mesh['volume_mm3'], 100)
                self.assertLess(max(abs(v) for v in mesh['bbox']), 200)
                self.assertGreater(len(mesh['faces']), 3)
        # The normalized source must retain the measured gripper height.
        finger = parts.part_mesh_from_step(parts.finger_step(), 'finger')
        self.assertAlmostEqual(finger['bbox'][5] - finger['bbox'][2], 64.809325642, places=5)


if __name__ == '__main__':
    unittest.main()
