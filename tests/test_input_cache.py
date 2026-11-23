"""Exercise the installed HHD cache boundary, with a kernel-output stand-in."""
import ast
from pathlib import Path
import types
import unittest
from maintenance.install_input_cache import patch_source

FIXTURE = Path(__file__).parent / 'fixtures' / 'hhd_uinput_close_4_1_12.py.txt'


def load_close(source):
    tree = ast.parse(source)
    cls = next(n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == 'UInputDevice')
    close = next(n for n in cls.body if isinstance(n, ast.FunctionDef) and n.name == 'close')
    namespace = {'B': lambda key: {'EV_KEY': 1}[key], 'logger': types.SimpleNamespace(warning=lambda *_: None)}
    module = ast.Module(body=[close], type_ignores=[])
    exec(compile(ast.fix_missing_locations(module), '<HHD UInputDevice.close>', 'exec'), namespace)
    return namespace['close'], namespace


class KernelOutput:
    def __init__(self):
        # Lost release of back/guide/Y, as observed in the incident.
        self.keys = {710, 316, 308}
        self.committed = set(self.keys)
        self.closed = False

    def write(self, kind, code, value):
        if kind == 1 and value == 0:
            self.keys.discard(code)

    def syn(self):
        self.committed = set(self.keys)

    def close(self):
        self.closed = True


class InputCacheTests(unittest.TestCase):
    def source(self):
        return patch_source(FIXTURE.read_text(encoding='utf-8'))

    def test_disconnect_releases_buttons_before_cached_node_is_reused(self):
        close, namespace = load_close(self.source())
        snapshots = []
        cache = types.SimpleNamespace(add=lambda c: snapshots.append(set(c.dev.committed)))
        namespace.update(_cache=cache, _cache_motions=cache, _cache_volume=cache)
        device = types.SimpleNamespace(cache=True, motions_device=False, volume_keyboard=False,
                                      capabilities={1: [710, 316, 308]}, dev=KernelOutput())
        close(device, False)
        self.assertEqual(snapshots, [set()], 'cached controller retains pressed keys: Steam treats Guide as a chord')
        self.assertFalse(device.dev.closed, 'keep the same controller node for reconnect')

    def test_patch_is_idempotent_and_rejects_unknown_source(self):
        source = self.source()
        self.assertEqual(patch_source(source), source)
        with self.assertRaises(RuntimeError):
            patch_source(source.replace('Keep the virtual node,', 'Altered patch,', 1))
        with self.assertRaises(RuntimeError):
            patch_source('class Unknown: pass')

    def test_cache_eviction_closes_device_without_releasing_a_dead_node(self):
        close, _ = load_close(self.source())
        kernel = KernelOutput()
        device = types.SimpleNamespace(cache=True, dev=kernel, input=object(), fd=9)
        close(device, True, in_cache=True)
        self.assertTrue(kernel.closed)
        self.assertIsNone(device.dev)


if __name__ == '__main__':
    unittest.main()
