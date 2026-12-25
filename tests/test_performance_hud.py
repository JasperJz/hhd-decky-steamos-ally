import os
import tempfile
import unittest
import asyncio
from types import SimpleNamespace
from unittest.mock import patch
from pathlib import Path
from performance_hud import PerformanceHUD, OPTIONS, FANS, MAKO_EXEC, LEGACY_MAKO, HUD_TEXT, GROUPS
from main import Plugin


class HUDTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / 'output-hud.conf'
        self.original = 'legacy_layout=0\nfont_size=18\nfps\nframetime=0\n' + FANS + '\nexec=other-command\n'
        self.path.write_text(self.original)
        self.reloads = 0
        def reload():
            self.reloads += 1
        self.hud = PerformanceHUD(self.path, reload)

    def test_all_options_enable_disable_and_preserve_unmanaged(self):
        for key in OPTIONS:
            self.assertTrue(self.hud.update({key: True})['selected'][key], key)
            self.assertFalse(self.hud.update({key: False})['selected'][key], key)
        text = self.path.read_text()
        self.assertIn('font_size=18\n', text)
        self.assertIn('exec=other-command\n', text)
        self.assertEqual(self.path.with_name(self.path.name + '.before-hhd-manager').read_text(), self.original)
        self.assertEqual(self.reloads, len(OPTIONS)*2)

    def test_failure_restores_configuration(self):
        def fail():
            raise RuntimeError('reload unavailable')
        self.hud.reload = fail
        with self.assertRaisesRegex(ValueError, '已恢复'):
            self.hud.update({'fps': False})
        self.assertEqual(self.path.read_text(), self.original)

    def test_failed_reload_restores_exact_bytes_and_keeps_first_backup(self):
        original = b'# user config\r\nfps\nfont_size=14'
        self.path.write_bytes(original)
        with patch.object(self.hud, 'reload', side_effect=RuntimeError('unavailable')), \
                self.assertRaisesRegex(ValueError, 'config restored'):
            self.hud.update({'fps': False}, lang='en')
        self.assertEqual(self.path.read_bytes(), original)
        backup = self.path.with_name(self.path.name + '.before-hhd-manager')
        self.assertEqual(backup.read_bytes(), original)
        self.assertEqual(set(self.path.parent.iterdir()), {self.path, backup})

    def test_failed_replace_leaves_config_and_no_temporary_file(self):
        original = self.path.read_bytes()
        backup = self.path.with_name(self.path.name + '.before-hhd-manager')
        backup.write_bytes(b'first backup')
        with patch('performance_hud.os.replace', side_effect=OSError('disk full')), \
                self.assertRaisesRegex(OSError, 'disk full'):
            self.hud.update({'fps': False})
        self.assertEqual(self.path.read_bytes(), original)
        self.assertEqual(backup.read_bytes(), b'first backup')
        self.assertEqual(set(self.path.parent.iterdir()), {self.path, backup})
        self.assertEqual(self.reloads, 0)

    def test_hud_uses_resolved_locale_without_contacting_hhd(self):
        namespace = SimpleNamespace(performance_hud=self.hud, hud_task=None, hhd_locale='C')
        with patch('main.request', side_effect=OSError('daemon restarting')) as request:
            status = asyncio.run(Plugin.hud(namespace))
            self.assertEqual(status['groups'][0]['title'], 'Frame & picture')
            for locale, title in [('zh_CN', '帧率与画面'), ('zh-HK', '幀率與畫面'),
                                  ('zh_TW', '幀率與畫面'), ('en', 'Frame & picture')]:
                with self.subTest(locale=locale):
                    result = asyncio.run(Plugin.hud(namespace, {'fps': True}, locale=locale))
                    self.assertTrue(result['ok'], result)
                    self.assertEqual(result['groups'][0]['title'], title)
                    self.assertEqual([item['key'] for group in result['groups'] for item in group['items']],
                                     list(OPTIONS))
            error = asyncio.run(Plugin.hud(namespace, {'fps': 1}, locale='en'))
            self.assertEqual(error, {'ok': False, 'error': 'Invalid HUD option'})
            request.assert_not_called()

    def test_localized_hud_tables_cover_every_group_and_option(self):
        for locale in ('zh_TW', 'en'):
            with self.subTest(locale=locale):
                required = set(OPTIONS) | {'group.' + title for title in GROUPS}
                self.assertFalse(required.difference(HUD_TEXT[locale]))

    def test_existing_items_keep_their_layout_position(self):
        self.hud.update({'version': True})
        self.assertIn('font_size=18\n', self.path.read_text())
        self.hud.update({'version': False})
        self.assertIn('font_size=18\n', self.path.read_text())

    def test_subfields_enable_the_parent_and_parent_off_disables_children(self):
        state = self.hud.update({'gpu_power_limit': True})
        for key in ('gpu_power_limit', 'gpu_power', 'gpu_stats'):
            self.assertTrue(state['selected'][key])
        state = self.hud.update({'gpu_stats': False})
        for key in ('gpu_power_limit', 'gpu_power', 'gpu_stats'):
            self.assertFalse(state['selected'][key])

    def test_validation_and_global_visibility(self):
        for changes in [{'exec': 'unsafe'}, {'fps': 1}, {'unknown': True}]:
            with self.assertRaises(ValueError):
                self.hud.update(changes)
        self.assertEqual(self.path.read_text(), self.original)
        self.assertFalse(self.hud.update(enabled=False)['enabled'])
        self.assertTrue(self.hud.update(enabled=True)['enabled'])

    def test_disabled_rows_do_not_create_horizontal_slots_or_metrics(self):
        self.hud.update({'fps_metrics': False, 'ram': False, 'version': False})
        active = [line for line in self.path.read_text().splitlines() if not line.startswith('#')]
        for key in ('fps_metrics', 'ram', 'version'):
            self.assertFalse(any(line.split('=')[0] == key for line in active), key)
        self.hud.update({'ram': True})
        self.assertEqual(self.path.read_text().splitlines().count('ram'), 1)

    def test_old_dual_commands_migrate_to_one_fast_command(self):
        self.path.write_text(self.original + '\n'.join(LEGACY_MAKO) + '\n')
        state = self.hud.update({})
        text = self.path.read_text()
        self.assertTrue(state['selected']['mako_fps'])
        self.assertTrue(state['selected']['fps'])
        for command in LEGACY_MAKO:
            self.assertNotIn(command, text)
        self.assertEqual(text.splitlines().count(MAKO_EXEC['mako_fps']), 1)

    def test_padded_mako_commands_survive_unrelated_updates(self):
        for command in [MAKO_EXEC['mako_fps'], *LEGACY_MAKO]:
            with self.subTest(command=command):
                self.path.write_text(self.original + '\t' + command + '  \n')
                self.assertTrue(self.hud.status()['selected']['mako_fps'])
                state = self.hud.update({'cpu_stats': True})
                self.assertTrue(state['selected']['mako_fps'])
                lines = self.path.read_text().splitlines()
                self.assertEqual(lines.count(MAKO_EXEC['mako_fps']), 1)
                self.assertFalse(any(line.strip() in LEGACY_MAKO for line in lines))

    def test_spaced_exec_assignments_match_only_managed_commands(self):
        mako = MAKO_EXEC['mako_fps']
        custom = '  ' + mako + ' | head -1  '
        comment = '# ' + FANS
        lines = [FANS.replace('=', ' = '), mako.replace('=', '\t= '), custom, comment]
        self.path.write_text('\n'.join(lines) + '\n')
        state = self.hud.status()
        self.assertTrue(state['selected']['rog_fans'])
        self.assertTrue(state['selected']['mako_fps'])
        self.hud.update({'rog_fans': False, 'mako_fps': False})
        remaining = self.path.read_text().splitlines()
        self.assertEqual(remaining[:2], [custom, comment])
        self.assertFalse(self.hud.status()['selected']['mako_fps'])
        self.assertFalse(self.hud.status()['selected']['rog_fans'])

    def test_fps_input_and_graph_are_first_and_fps_is_red(self):
        self.hud.update({'fps': True, 'mako_fps': True, 'frame_timing': True})
        lines = self.path.read_text().splitlines()
        self.assertEqual(lines[:3], ['fps', 'frame_timing', MAKO_EXEC['mako_fps']])
        self.assertIn('fps_color_change=0', lines)
        self.assertIn('engine_color=FF4040', lines)


class SamplerTests(unittest.IsolatedAsyncioTestCase):
    def test_unchanged_text_avoids_replacing_idle_cache_and_repairs_external_changes(self):
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / 'fps.txt'
            hud = PerformanceHUD()
            sample = {'status': 'measured', 'base': 30, 'output': 120}
            with patch('performance_hud.FPS_TEXT', output), patch('performance_hud.os.replace', wraps=os.replace) as replace:
                for _ in range(300):
                    hud._publish(None)
                self.assertEqual(replace.call_count, 1)
                hud._publish(sample)
                hud._publish(sample)
                self.assertEqual(replace.call_count, 2)
                self.assertEqual(output.read_text().strip(), 'INPUT 30 -> OUT 120')
                output.unlink()
                hud._publish(sample)
                output.write_text('stale')
                hud._publish(sample)
                self.assertEqual(replace.call_count, 4)
                self.assertEqual(output.read_text().strip(), 'INPUT 30 -> OUT 120')
                hud._publish(None)
                self.assertEqual(output.read_text().strip(), 'INPUT N/A')

    async def test_unload_returns_without_another_event_loop_tick_and_blocks_restart(self):
        started, release = asyncio.Event(), asyncio.Event()

        async def slow_cancel():
            started.set()
            try:
                await asyncio.Future()
            except asyncio.CancelledError:
                await release.wait()

        task = asyncio.create_task(slow_cancel())
        await started.wait()
        namespace = SimpleNamespace(performance_hud=PerformanceHUD(), hud_task=task)
        try:
            # A loader that is already shutting down may not dispatch another
            # tick. The coroutine must finish before it yields to the loop.
            with self.assertRaises(StopIteration):
                Plugin._unload(namespace).send(None)
            self.assertFalse(task.done())
            self.assertIsNone(namespace.hud_task)
        finally:
            release.set()
            await task
        Plugin._sync_hud_sampler(namespace, {'enabled': True, 'selected': {'mako_fps': True}})
        self.assertIsNone(namespace.hud_task)

    async def test_retired_sampler_cannot_clear_new_output(self):
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / 'fps.txt'
            hud = PerformanceHUD()
            old_owner, hud._sampler = object(), object()
            with patch('performance_hud.FPS_TEXT', output):
                hud._publish({'status': 'measured', 'base': 24, 'output': 96})
                hud.stop_sampling(old_owner)
                self.assertEqual(output.read_text().strip(), 'INPUT 24 -> OUT 96')
                hud.stop_sampling()
                self.assertEqual(output.read_text().strip(), 'INPUT N/A')
                self.assertEqual(list(Path(folder).iterdir()), [output])

    async def test_decky_namespace_starts_and_stops_sampler(self):
        published = asyncio.Event()

        async def pause_after_publish(interval):
            published.set()
            await asyncio.Future()

        clock = SimpleNamespace(to_thread=asyncio.to_thread, sleep=pause_after_publish)
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / 'fps.txt'
            hud = PerformanceHUD(Path(folder) / 'config', lambda: None)
            namespace = SimpleNamespace(performance_hud=hud, hud_task=None)
            with patch('performance_hud.asyncio', clock), patch('performance_hud.FPS_TEXT', output), \
                    patch('performance_hud.FrameMetricsReader') as reader:
                reader.return_value.read.return_value = {'status': 'measured', 'base': 30, 'output': 117}
                Plugin._sync_hud_sampler(namespace, {'enabled': True, 'selected': {'mako_fps': True}})
                try:
                    await asyncio.wait_for(published.wait(), timeout=3)
                    self.assertEqual(output.read_text(encoding='utf-8').strip(), 'INPUT 30 -> OUT 117')
                finally:
                    await Plugin._unload(namespace)
                self.assertIsNone(namespace.hud_task)
                await asyncio.sleep(0)
                self.assertEqual(output.read_text(encoding='utf-8').strip(), 'INPUT N/A')

    async def test_unload_prevents_late_worker_from_restoring_old_fps(self):
        import threading
        started, release = threading.Event(), threading.Event()
        def blocked_read():
            started.set()
            release.wait(2)
            return {'status': 'measured', 'base': 30, 'output': 120}
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / 'fps.txt'
            hud = PerformanceHUD(Path(folder) / 'config', lambda: None)
            namespace = SimpleNamespace(performance_hud=hud, hud_task=None)
            with patch('performance_hud.FPS_TEXT', output), patch('performance_hud.FrameMetricsReader') as reader:
                reader.return_value.read.side_effect = blocked_read
                Plugin._sync_hud_sampler(namespace, {'enabled': True, 'selected': {'mako_fps': True}})
                for _ in range(100):
                    if started.is_set():
                        break
                    await asyncio.sleep(.01)
                try:
                    await Plugin._unload(namespace)
                finally:
                    release.set()
                await asyncio.sleep(.05)
                self.assertEqual(output.read_text().strip(), 'INPUT N/A')

class SamplerSurvivalTests(unittest.IsolatedAsyncioTestCase):
    async def sample_sequence(self, readings):
        # Capture each completed publication at the sampler's sleep boundary.
        # Polling fps.txt during os.replace can race the rename on Windows.
        observed = []
        done = asyncio.Event()
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / 'fps.txt'
            hud = PerformanceHUD(Path(folder) / 'config', lambda: None)
            namespace = SimpleNamespace(performance_hud=hud, hud_task=None)

            async def after_sample(interval):
                observed.append(output.read_text(encoding='utf-8').strip())
                if len(observed) == len(readings):
                    done.set()
                    await asyncio.Future()  # Wait for normal plugin cancellation.

            clock = SimpleNamespace(to_thread=asyncio.to_thread, sleep=after_sample)
            with patch('performance_hud.asyncio', clock), patch('performance_hud.FPS_TEXT', output), \
                    patch('performance_hud.FrameMetricsReader') as reader:
                reader.return_value.read.side_effect = readings
                Plugin._sync_hud_sampler(namespace, {'enabled': True, 'selected': {'mako_fps': True}})
                try:
                    await asyncio.wait_for(done.wait(), timeout=3)
                    self.assertFalse(namespace.hud_task.done())
                finally:
                    await Plugin._unload(namespace)
                self.assertEqual(reader.return_value.reset.call_count,
                                 sum(isinstance(item, Exception) for item in readings))
        return observed

    async def test_unexpected_reader_error_does_not_end_sampling(self):
        observed = await self.sample_sequence([
            AttributeError("'list' object has no attribute 'get'"),
            {'status': 'measured', 'base': 30, 'output': 120},
        ])
        self.assertEqual(observed, ['INPUT N/A', 'INPUT 30 -> OUT 120'])

    async def test_continuous_read_failures_fall_back_to_na_then_recover(self):
        observed = await self.sample_sequence([
            {'status': 'measured', 'base': 30, 'output': 120},
            RuntimeError('telemetry gone'), RuntimeError('still unavailable'),
            {'status': 'measured', 'base': 31, 'output': 119},
        ])
        self.assertEqual(observed, ['INPUT 30 -> OUT 120', 'INPUT N/A', 'INPUT N/A', 'INPUT 31 -> OUT 119'])
