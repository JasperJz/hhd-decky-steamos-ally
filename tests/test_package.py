import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile
from tools.package import FILES, package


class PackageTests(unittest.TestCase):
    def test_decky_archive_layout_and_extracted_runtime(self):
        with tempfile.TemporaryDirectory() as output:
            archive = package(output)
            with zipfile.ZipFile(archive) as z:
                self.assertIsNone(z.testzip())
                # Decky's development ZIP importer requires exactly one top-level plugin.json.
                manifests = [p for p in z.namelist() if p.endswith('/plugin.json') and p.count('/') == 1]
                self.assertEqual(manifests, ['hhd-decky/plugin.json'])
                self.assertEqual(set(z.namelist()), {'hhd-decky/' + p for p in FILES})
                for name in z.namelist():
                    self.assertNotIn(b'\r\n', z.read(name))
                manifest = json.loads(z.read(manifests[0]))
                self.assertEqual(manifest['name'], 'Handheld Daemon')
                self.assertIn('root', manifest['flags'])
                self.assertNotIn('api_version', manifest)
                # The stable store reads the release tag, while installed
                # copies report package.json. Publish the same three numbers.
                package_info = json.loads(z.read('hhd-decky/package.json'))
                version = package_info['version']
                self.assertRegex(version, r'^(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}\Z')
                self.assertEqual(archive.name, f'hhd-decky-{version}.zip')
                z.extractall(Path(output) / 'unpacked')
                plugin = Path(output) / 'unpacked/hhd-decky'
                self.assertTrue((plugin / 'dist/index.js').is_file())
                # Isolate imports so files from the source checkout cannot mask
                # a missing module in a user's ZIP. Never initialize hardware.
                subprocess.run([sys.executable, '-I', '-B', '-c',
                                "import runpy; runpy.run_path('main.py')['Plugin']"],
                               cwd=plugin, check=True)
            digest = hashlib.sha256(archive.read_bytes()).hexdigest()
            self.assertEqual((Path(output) / 'SHA256SUMS').read_text().split()[0], digest)
            original = archive.read_bytes()
            self.assertEqual(package(output).read_bytes(), original)
