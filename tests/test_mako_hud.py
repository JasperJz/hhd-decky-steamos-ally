import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import mako_hud
from mako_hud import FrameMetricsReader, RECORD, MAGIC, format_sample


class MakoHUDTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.root = Path(self.folder.name)
        self.now = 10_000_000_000
        self.alive = True
        self.reader = FrameMetricsReader(self.root, live=lambda _: self.alive, clock=lambda: self.now, focus=lambda: 100)

    def write(self, inputs=10, generated=20, output=30, stamp=None, pid=100, context=7, seq=2, area=1920):
        path = self.root / f'{pid}-200-frame-generation-{context}.json.frames'
        path.write_bytes(RECORD.pack(MAGIC, 1, seq, pid, 200, context,
                                    self.now if stamp is None else stamp, inputs, generated, output, 0, 0))
        Path(str(path)[:-7]).write_text('{"spatial_scaling":{"source_width":'+str(area)+',"source_height":1080}}')
        return path

    def test_rates_from_actual_counters_not_multiplier_or_target(self):
        self.write()
        self.assertEqual(self.reader.read()['status'], 'waiting')
        self.now += 1_000_000_000
        self.write(inputs=40, generated=107, output=147, seq=4)
        sample = self.reader.read()
        self.assertEqual((sample['base'], sample['generated'], sample['output']), (30, 87, 117))
        self.assertEqual(format_sample(sample), 'INPUT 30 -> OUT 117')

    def test_frame_record_is_read_as_binary_on_all_platforms(self):
        # A valid even seqlock value contains the Windows text EOF byte.
        self.write(seq=0x1A)
        self.assertEqual(self.reader.read()['status'], 'waiting')
        self.now += 1_000_000_000
        self.write(40, 80, 120, seq=0x1C)
        self.assertEqual(format_sample(self.reader.read()), 'INPUT 30 -> OUT 90')

    def test_missing_disabled_exit_and_stale_are_not_zero_or_old_fps(self):
        self.assertEqual(format_sample(self.reader.read()), 'INPUT N/A')
        self.write()
        self.reader.read()
        self.now += 1_000_000_000
        self.write(40, 20, 60, seq=4)
        self.assertEqual(self.reader.read()['output'], 30)  # active MAKO, FG off
        self.now += 5_000_000_000
        self.assertEqual(format_sample(self.reader.read()), 'INPUT --')
        self.alive = False
        self.assertEqual(format_sample(self.reader.read()), 'INPUT N/A')

    def test_pid_reuse_context_recreation_and_counter_reset_warm_up(self):
        self.write()
        self.reader.read()
        self.now += 1_000_000_000
        self.write(40, 80, 120, seq=4)
        self.assertEqual(self.reader.read()['base'], 30)
        for p in self.root.glob('*'):
            p.unlink()
        self.now += 1_000_000_000
        self.write(1, 0, 1, context=8)
        self.assertEqual(self.reader.read()['status'], 'waiting')
        self.now += 1_000_000_000
        self.write(0, 0, 0, context=8, seq=4)
        self.assertEqual(self.reader.read()['status'], 'waiting')

    def test_partial_odd_sequence_wrong_identity_and_foreign_schema_ignored(self):
        p = self.write(seq=3)
        self.assertEqual(self.reader.read()['status'], 'unavailable')
        p.write_bytes(b'partial')
        self.assertEqual(self.reader.read()['status'], 'unavailable')
        p = self.write()
        data = list(RECORD.unpack(p.read_bytes()))
        data[3] = 999
        p.write_bytes(RECORD.pack(*data))
        self.assertEqual(self.reader.read()['status'], 'unavailable')
        data[3] = 100
        data[1] = 99
        p.write_bytes(RECORD.pack(*data))
        self.assertEqual(self.reader.read()['status'], 'unavailable')

    def test_primary_surface_selected_without_adding_multiple_contexts(self):
        self.write(context=7, area=1920)
        self.write(context=8, area=128)
        self.reader.read()
        self.now += 1_000_000_000
        self.write(40, 80, 120, context=7, seq=4, area=1920)
        self.write(130, 20, 150, context=8, seq=4, area=128)
        sample = self.reader.read()
        self.assertEqual((sample['context'], sample['base']), (7, 30))

    def test_non_mako_foreground_does_not_display_background_game(self):
        self.write()
        self.reader.read()
        self.now += 1_000_000_000
        self.write(40, 80, 120, seq=4)
        self.assertEqual(self.reader.read()['base'], 30)
        self.reader.focus = lambda: 999
        self.assertEqual(format_sample(self.reader.read()), 'INPUT N/A')

    def test_unknown_focus_never_matches_pid_zero(self):
        self.reader.focus = lambda: 0
        self.write(pid=0)
        self.assertEqual(self.reader.read()['status'], 'unavailable')
        self.now += 1_000_000_000
        self.write(40, 80, 120, seq=4, pid=0)
        self.assertEqual(format_sample(self.reader.read()), 'INPUT N/A')

    def test_malformed_names_do_not_consume_the_snapshot_budget(self):
        for i in range(64):
            (self.root / f'00bad-{i}-frame-generation-1.json.frames').touch()
        self.write()
        self.assertEqual(self.reader.read()['status'], 'waiting')
        for i in range(65):
            (self.root / f'999-200-frame-generation-{i}.json.frames').touch()
        self.now += 1_000_000_000
        self.write(40, 80, 120, seq=4)
        with mock.patch.object(mako_hud, '_snapshot', wraps=mako_hud._snapshot) as snapshot:
            self.assertEqual(format_sample(self.reader.read()), 'INPUT 30 -> OUT 90')
            self.assertLessEqual(snapshot.call_count, 64)

    def test_missing_or_zero_focused_window_cannot_select_a_placeholder(self):
        for focused in ('', 'GAMESCOPE_FOCUSED_WINDOW(CARDINAL) = 0\n'):
            reply = focused + 'GAMESCOPE_FOCUSABLE_WINDOWS(CARDINAL) = 0, 769, 100\n'
            with mock.patch.object(mako_hud.subprocess, 'run',
                                   return_value=subprocess.CompletedProcess([], 0, stdout=reply)):
                self.assertEqual(mako_hud._focused_pid(), 0)

    def test_delayed_poll_does_not_average_in_a_long_pause(self):
        self.write()
        self.reader.read()
        self.now += 1_000_000_000
        self.write(40, 80, 120, seq=4)
        self.assertEqual(self.reader.read()['base'], 30)
        # The event loop and game paused together without suspending the OS.
        self.now += 12_000_000_000
        self.write(70, 140, 210, seq=6)
        self.assertEqual(format_sample(self.reader.read()), 'INPUT --')
        self.now += 1_000_000_000
        self.write(100, 200, 300, seq=8)
        self.assertEqual(format_sample(self.reader.read()), 'INPUT 30 -> OUT 90')

    def test_resume_discards_pre_sleep_sample_even_when_monotonic_clock_paused(self):
        wall = [100_000_000_000]
        self.reader.wall_clock = lambda: wall[0]
        self.write()
        self.reader.read()
        self.now += 1_000_000_000
        wall[0] += 1_000_000_000
        self.write(40, 80, 120, seq=4)
        self.assertEqual(self.reader.read()['base'], 30)
        wall[0] += 60_000_000_000
        self.assertEqual(self.reader.read()['status'], 'waiting')

    def test_focused_pid_falls_back_to_session_user_when_x_denies_root(self):
        reply = ('GAMESCOPE_FOCUSED_WINDOW(CARDINAL) = 69206017\n'
                 'GAMESCOPE_FOCUSABLE_WINDOWS(CARDINAL) = '
                 '69206017, 3561900974, 44954, 31457333, 769, 2945\n')

        class Denied(subprocess.CalledProcessError):
            def __init__(self):
                super().__init__(1, 'xprop')

        def denied(command, **kwargs):
            raise Denied()

        def granted(command, **kwargs):
            # Any privilege helper forwarding the exact xprop query is fine;
            # setpriv is preferred when a pwd database is importable.
            self.assertIn(command[0], ('setpriv', 'runuser'), command)
            self.assertEqual(command[-2:], ['GAMESCOPE_FOCUSED_WINDOW', 'GAMESCOPE_FOCUSABLE_WINDOWS'])
            self.assertIn('xprop', command)
            return subprocess.CompletedProcess(command, 0, stdout=reply)

        with mock.patch.object(mako_hud.subprocess, 'run', side_effect=denied):
            self.assertEqual(mako_hud._focused_pid(), 0)

        def deny_bare_then_grant(command, **kwargs):
            if command[0] == 'xprop':
                raise Denied()
            return granted(command, **kwargs)

        with mock.patch.object(mako_hud.subprocess, 'run', side_effect=deny_bare_then_grant):
            self.assertEqual(mako_hud._focused_pid(), 44954)

    def test_counter_timestamp_slightly_ahead_of_sample_clock_is_measured(self):
        # Directory and lock checks can delay reads after taking the sample
        # clock, so a live writer can sit just past that mark.
        self.write(stamp=self.now + 500_000_000)
        self.reader.read()
        self.now += 1_000_000_000
        self.write(40, 80, 120, seq=4, stamp=self.now + 500_000_000)
        sample = self.reader.read()
        self.assertEqual(sample['status'], 'measured')
        self.assertEqual(format_sample(sample), 'INPUT 30 -> OUT 90')
        # A far-future timestamp stays rejected as unusable data.
        self.now += 1_000_000_000
        self.write(50, 90, 130, seq=6, stamp=self.now + 30_000_000_000)
        self.assertEqual(self.reader.read()['status'], 'waiting')

    def test_invalid_sidecar_keeps_sampling_with_zero_area(self):
        shapes = ('[]', '{"spatial_scaling": null}', '{"spatial_scaling": [1920, 1080]}',
                  '"text"', '{"spatial_scaling": {"source_width": "1920", "source_height": 1080}}',
                  '{"spatial_scaling": {"source_width": -3840, "source_height": -2160}}',
                  '[' * 20_000 + ']' * 20_000)
        for bad in shapes:
            for existing in self.root.iterdir():
                existing.unlink()
            self.reader.previous.clear()
            self.reader.samples.clear()
            self.write()
            (self.root / '100-200-frame-generation-7.json').write_text(bad)
            self.reader.read()
            self.now += 1_000_000_000
            self.write(40, 80, 120, seq=4)
            (self.root / '100-200-frame-generation-7.json').write_text(bad)
            sample = self.reader.read()
            self.assertEqual(sample['status'], 'measured', bad[:100])
            self.assertEqual(sample['area'], 0, bad[:100])

    def test_counter_reset_discards_cached_rate_and_warms_up_again(self):
        self.write()
        self.reader.read()
        self.now += 1_000_000_000
        self.write(40, 80, 120, seq=4)
        self.assertEqual(self.reader.read()['status'], 'measured')
        self.now += 1_000_000_000
        self.write(0, 0, 0, seq=6)
        self.assertEqual(self.reader.read()['status'], 'waiting')
        self.now += 1_000_000_000
        self.write(30, 60, 90, seq=8)
        sample = self.reader.read()
        self.assertEqual((sample['status'], sample['base'], sample['output']), ('measured', 30.0, 90.0))

    def test_focus_query_skipped_when_only_dead_owners_remain(self):
        self.write()
        self.alive = False
        calls = []
        self.reader.focus = lambda: calls.append(1) or 0
        self.assertEqual(self.reader.read()['status'], 'unavailable')
        self.assertEqual(calls, [])
        self.alive = True
        self.reader.focus = lambda: calls.append(1) or 0
        self.reader.read()
        self.assertEqual(len(calls), 1)

    def test_setpriv_preferred_over_runuser_for_root_focus_query(self):
        import sys
        import types
        reply = ('GAMESCOPE_FOCUSED_WINDOW(CARDINAL) = 69206017\n'
                 'GAMESCOPE_FOCUSABLE_WINDOWS(CARDINAL) = '
                 '69206017, 3561900974, 44954, 31457333, 769, 2945\n')
        fake_pwd = types.ModuleType('pwd')
        fake_pwd.getpwnam = lambda name: types.SimpleNamespace(pw_uid=1000, pw_gid=1000)
        attempted = []

        def routing(command, **kwargs):
            attempted.append(command[0])
            if command[0] == 'xprop':
                raise subprocess.CalledProcessError(1, command)
            self.assertEqual(command[:4], ['setpriv', '--reuid=1000', '--regid=1000', '--init-groups'], command)
            self.assertEqual(command[4], '--')
            return subprocess.CompletedProcess(command, 0, stdout=reply)

        with mock.patch.dict(sys.modules, {'pwd': fake_pwd}), \
                mock.patch.object(mako_hud.subprocess, 'run', side_effect=routing):
            self.assertEqual(mako_hud._focused_pid(), 44954)
        self.assertEqual(attempted, ['xprop', 'setpriv'])

    def test_counter_regression_clears_rate_even_in_tiny_window(self):
        # Two snapshots less than the 0.25 s rate window apart must still
        # invalidate a cached rate when the counters moved backwards.
        self.write()
        self.reader.read()
        self.now += 1_000_000_000
        self.write(40, 80, 120, seq=4)
        self.assertEqual(self.reader.read()['status'], 'measured')
        self.now += 100_000_000
        self.write(0, 0, 0, seq=6)
        self.assertEqual(self.reader.read()['status'], 'waiting')
        self.now += 1_000_000_000
        self.write(30, 60, 90, seq=8)
        sample = self.reader.read()
        self.assertEqual((sample['status'], sample['base'], sample['output']), ('measured', 30.0, 90.0))

    def test_reset_drops_history_for_clean_warmup(self):
        self.write()
        self.reader.read()
        self.now += 1_000_000_000
        self.write(40, 80, 120, seq=4)
        self.assertEqual(self.reader.read()['status'], 'measured')
        self.reader.reset()
        self.assertEqual(self.reader.previous, {})
        self.assertEqual(self.reader.samples, {})
        self.assertIsNone(self.reader.last_clock)
        self.assertEqual(self.reader.read()['status'], 'waiting')
