import asyncio
import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from screen_color import ScreenColor, DEFAULT, PRESETS, cube, validated


class ColorTests(unittest.TestCase):
    def setUp(self):
        # Tests on a handheld must not import that device's actual Screen Colors data.
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / 'current'
        self.old_settings = Path(temp.name) / 'color.json'
        self.old_lut = Path(temp.name) / 'look.cube'
        legacy = patch.multiple('screen_color', LEGACY_SETTINGS=self.old_settings, LEGACY_LUT=self.old_lut)
        legacy.start()
        self.addCleanup(legacy.stop)

    def test_corrupt_legacy_config_cannot_prevent_startup(self):
        for raw in ('{', 'null', '[]', '"contrast"', '{}', '{"contrast":42}', '{"saturation":false}'):
            with self.subTest(raw=raw):
                self.old_settings.write_text(raw)
                color = ScreenColor(self.root)
                self.assertTrue(color.error)
                self.assertFalse(color.enabled)
                self.assertEqual(color.state, DEFAULT)
                self.assertFalse(color.path.exists())
                self.assertEqual(self.old_settings.read_text(), raw)

    def test_excessive_json_nesting_cannot_prevent_startup(self):
        self.root.mkdir()
        raw = '[' * 4096 + '0' + ']' * 4096
        for path in (self.old_settings, self.root / 'settings.json'):
            with self.subTest(path=path):
                path.write_text(raw)
                color = ScreenColor(self.root)
                self.assertTrue(color.error)
                self.assertFalse(color.enabled)
                self.assertEqual(color.state, DEFAULT)
                self.assertEqual(path.read_text(), raw)

    def test_invalid_local_switch_never_activates_or_partially_loads_color(self):
        self.root.mkdir()
        self.old_settings.write_text('{"saturation":140}')
        path = self.root / 'settings.json'
        for switch in ({}, {'enabled': 'false'}, {'enabled': 1}, {'enabled': None}):
            with self.subTest(switch=switch):
                raw = json.dumps({**switch, 'color': {'contrast': 10}})
                path.write_text(raw)
                color = ScreenColor(self.root)
                self.assertTrue(color.error)
                self.assertFalse(color.enabled)
                self.assertEqual(color.state, DEFAULT)
                self.assertEqual(path.read_text(), raw)

    def test_migration_preserves_original_look_and_only_runs_once(self):
        self.old_settings.write_text('{"saturation":118,"unrelated":true}')
        self.old_lut.write_bytes(b'legacy look')
        color = ScreenColor(self.root)
        self.assertTrue(color.enabled)
        self.assertEqual(color.state, {**DEFAULT, 'saturation': 118})
        self.assertEqual(color.cache_path(color.state).read_bytes(), self.old_lut.read_bytes())
        self.old_settings.write_text('{"saturation":115}')
        restored = ScreenColor(self.root)
        self.assertEqual(restored.state, color.state)
        self.assertTrue(restored.enabled)

    def test_interrupted_migration_stays_disabled_and_retries_on_next_load(self):
        self.old_settings.write_text('{"saturation":118}')
        with patch.object(Path, 'replace', side_effect=PermissionError('read only')):
            color = ScreenColor(self.root)
        self.assertTrue(color.error)
        self.assertFalse(color.enabled)
        self.assertEqual(color.state, DEFAULT)
        self.assertFalse(color.path.exists())
        restored = ScreenColor(self.root)
        self.assertEqual(restored.error, '')
        self.assertTrue(restored.enabled)
        self.assertEqual(restored.state['saturation'], 118)

    def test_native_never_uses_a_stale_migrated_look(self):
        self.old_settings.write_text('{"saturation":100}')
        self.old_lut.write_bytes(b'stale legacy look')
        color = ScreenColor(self.root)
        self.assertFalse(color.enabled)
        self.assertFalse(color.cache_path(DEFAULT).exists())
        old_key = hashlib.sha256(json.dumps(DEFAULT, sort_keys=True).encode()).hexdigest()[:20]
        (self.root / (old_key + '.cube')).write_bytes(b'stale look imported by old version')
        with patch.object(color, 'session', return_value=('/run/user/1000/gamescope-0', 1)), \
             patch('screen_color.subprocess.run') as run:
            run.return_value.returncode = 0
            color._apply(color.state, False)
            self.assertEqual(Path(run.call_args.args[0][-1]).read_text(), cube(tuple(DEFAULT.values())))

    def test_unavailable_directory_is_reported_without_breaking_startup(self):
        self.root.write_text('not a directory')
        color = ScreenColor(self.root)
        self.assertTrue(color.error)
        self.assertFalse(color.enabled)
        self.assertEqual(color.state, DEFAULT)

    def test_restore_reapplies_same_session_and_disabled_does_no_work(self):
        async def check(root):
            color = ScreenColor(root)
            color.enabled = True
            with patch.object(color, 'session', return_value=('/run/user/1000/gamescope-0', 1)), \
                 patch('screen_color.subprocess.run') as run:
                run.return_value.returncode = 0
                await color.restore()
                await color.restore()  # Lifecycle event after an external reset.
                self.assertEqual(run.call_count, 2)
                color.enabled = False
                await color.restore()
                self.assertEqual(run.call_count, 2)

        with tempfile.TemporaryDirectory() as root:
            asyncio.run(check(root))

    def test_restore_failure_invalidates_applied_and_next_event_recovers(self):
        async def check(root):
            color = ScreenColor(root)
            color.enabled = True
            with patch.object(color, 'session', return_value=('/run/user/1000/gamescope-0', 1)), \
                 patch('screen_color.subprocess.run') as run:
                run.return_value.returncode = 0
                await color.restore()
                run.side_effect = ValueError('not ready')
                result = await color.restore()
                self.assertEqual(result['error'], 'not ready')
                self.assertFalse(result['applied'])
                run.side_effect = None
                result = await color.restore()
                self.assertTrue(result['applied'])
                self.assertEqual(result['error'], '')

        with tempfile.TemporaryDirectory() as root:
            asyncio.run(check(root))

    def test_identity_cube_channels_and_size(self):
        lines = cube(tuple(DEFAULT.values())).splitlines()[4:]
        self.assertEqual(len(lines), 17**3)
        self.assertEqual(lines[0], '0.0000000 0.0000000 0.0000000')
        self.assertEqual(lines[16], '1.0000000 0.0000000 0.0000000')
        self.assertEqual(lines[-1], '1.0000000 1.0000000 1.0000000')

    def test_all_presets_are_bounded(self):
        for state in PRESETS.values():
            for line in cube(tuple(state.values())).splitlines()[4:]:
                self.assertTrue(all(0 <= float(v) <= 1 for v in line.split()))

    def test_rejects_unknown_and_non_integer_values(self):
        for changes in ({'saturation': True}, {'saturation': 151}, {'path': '/tmp/x'}, {}):
            with self.assertRaises(ValueError):
                validated(changes)

    def test_same_state_skips_process_but_new_session_reapplies(self):
        with tempfile.TemporaryDirectory() as root:
            Path(root, 'settings.json').write_text('{"enabled":true,"color":{"saturation":120}}')
            color = ScreenColor(root)
            with patch.object(color, 'session', return_value=('/run/user/1000/gamescope-0', 1)), \
                 patch('screen_color.subprocess.run') as run:
                run.return_value.returncode = 0
                color._apply(color.state, True)
                color._apply(color.state, True)
                self.assertEqual(run.call_count, 1)
                self.assertNotIn('composite_force', run.call_args.args[0])
            with patch.object(color, 'session', return_value=('/run/user/1000/gamescope-0', 2)), \
                 patch('screen_color.subprocess.run') as run:
                run.return_value.returncode = 0
                color._apply(color.state, True)
                run.assert_called_once()

    def test_failed_apply_keeps_saved_and_memory_state(self):
        async def check(root):
            Path(root, 'settings.json').write_text('{"enabled":true,"color":{"saturation":120}}')
            color = ScreenColor(root)
            before = color.path.read_text()
            with patch.object(color, '_apply', side_effect=ValueError('rejected')):
                with self.assertRaises(ValueError):
                    await color.update(preset='natural')
            self.assertEqual(color.state['saturation'], 120)
            self.assertEqual(color.path.read_text(), before)
        with tempfile.TemporaryDirectory() as root:
            asyncio.run(check(root))

    def test_failed_save_restores_exact_imported_lut_even_at_cache_limit(self):
        self.old_settings.write_text('{"saturation":118}')
        self.old_lut.write_bytes(b'original Screen Colors look')
        color = ScreenColor(self.root)
        previous = color.path.read_bytes()
        original_lut = color.cache_path(color.state)
        os.utime(original_lut, (1, 1))
        for i in range(15):
            (self.root / f'other-{i}.cube').write_bytes(b'cached')

        async def check():
            with patch.object(color, 'session', return_value=('/run/user/1000/gamescope-0', 1)), \
                 patch('screen_color.subprocess.run') as run:
                run.return_value.returncode = 0
                with patch.object(Path, 'replace', side_effect=OSError('disk full')):
                    with self.assertRaisesRegex(OSError, 'disk full'):
                        await color.update(enabled=False)
                self.assertEqual([Path(call.args[0][-1]) for call in run.call_args_list],
                                 [color.cache_path(DEFAULT), original_lut])
                self.assertEqual(original_lut.read_bytes(), self.old_lut.read_bytes())
                self.assertEqual(len(list(self.root.glob('*.cube'))), 16)
                self.assertEqual(color.path.read_bytes(), previous)
                self.assertFalse(color.path.with_suffix('.tmp').exists())
                self.assertTrue(color.enabled)
                self.assertTrue(color.status()['applied'])
                self.assertIn('disk full', color.error)
                result = await color.update(enabled=False)
                self.assertFalse(result['enabled'])
                self.assertEqual(result['error'], '')
                self.assertFalse(ScreenColor(self.root).enabled)
        asyncio.run(check())

    def test_failed_save_when_enabling_restores_native_and_preserves_custom_values(self):
        self.root.mkdir()
        (self.root / 'settings.json').write_text('{"enabled":false,"color":{"contrast":9}}')
        color = ScreenColor(self.root)
        with patch.object(color, 'session', return_value=('/run/user/1000/gamescope-0', 1)), \
             patch('screen_color.subprocess.run') as run, \
             patch.object(color, '_save', side_effect=PermissionError('read only')):
            run.return_value.returncode = 0
            with self.assertRaisesRegex(OSError, 'read only'):
                asyncio.run(color.update(preset='vivid'))
            self.assertEqual(Path(run.call_args.args[0][-1]).read_text(), cube(tuple(DEFAULT.values())))
            self.assertFalse(color.enabled)
            self.assertEqual(color.state, {**DEFAULT, 'contrast': 9})
            self.assertTrue(color.status()['applied'])

    def test_failed_save_and_rollback_report_both_errors_and_allow_retry(self):
        async def check(enabled):
            root = self.root / str(enabled)
            root.mkdir(parents=True)
            before = json.dumps({'enabled': enabled, 'color': {'contrast': 9}})
            (root / 'settings.json').write_text(before)
            color = ScreenColor(root)
            with patch.object(color, 'session', return_value=('/run/user/1000/gamescope-0', 1)), \
                 patch('screen_color.subprocess.run') as run:
                run.return_value.returncode = 0
                run.side_effect = [run.return_value, ValueError('not ready'), run.return_value]
                with patch.object(color, '_save', side_effect=OSError('disk full')):
                    with self.assertRaisesRegex(OSError, 'disk full.*not ready'):
                        await color.update(preset='vivid')
                self.assertFalse(color.status()['applied'])
                self.assertIn('not ready', color.error)
                self.assertEqual(color.path.read_text(), before)
                self.assertEqual(color.enabled, enabled)
                self.assertEqual(color.state['contrast'], 9)
                # Disabled profiles stay idle until a manual retry of the same preset.
                result = await color.restore() if enabled else await color.update(preset='vivid')
                self.assertEqual(run.call_count, 3)
                self.assertTrue(result['applied'])
                self.assertEqual(result['error'], '')
                self.assertEqual(result['color']['contrast'], 9 if enabled else 10)
        for enabled in (True, False):
            with self.subTest(enabled=enabled):
                asyncio.run(check(enabled))

    def test_off_applies_identity_but_preserves_custom_values(self):
        async def check(root):
            Path(root, 'settings.json').write_text('{"enabled":true,"color":{"saturation":120,"contrast":10}}')
            color = ScreenColor(root)
            with patch.object(color, 'session', return_value=('/run/user/1000/gamescope-0', 1)), \
                 patch('screen_color.subprocess.run') as run:
                run.return_value.returncode = 0
                await color.update(enabled=False)
                lut = Path(run.call_args.args[0][-1]).read_text()
            self.assertEqual(lut, cube(tuple(DEFAULT.values())))
            restored = ScreenColor(root)
            self.assertFalse(restored.enabled)
            self.assertEqual(restored.state['saturation'], 120)
        with tempfile.TemporaryDirectory() as root:
            asyncio.run(check(root))
