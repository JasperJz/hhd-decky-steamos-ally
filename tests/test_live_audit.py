"""Run the maintenance audit entirely against an in-memory HHD and fake display."""
import asyncio
from copy import deepcopy
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import AsyncMock, patch
from urllib.parse import parse_qs, urlsplit

from tools import verify_live as audit


def merge(target, source):
    for key, value in source.items():
        if isinstance(value, dict):
            merge(target.setdefault(key, {}), value)
        else:
            target[key] = value


class AuditTests(unittest.TestCase):
    def setUp(self):
        fixtures = Path(__file__).parent / 'fixtures'
        self.schema = json.loads((fixtures / 'schema.json').read_text(encoding='utf-8'))
        self.state = json.loads((fixtures / 'state.json').read_text(encoding='utf-8'))
        self.tdp = self.state['tdp']['asus']['tdp_v2']
        self.tdp['custom'].update(tdp=19, boost=True)
        self.profiles = {'HHD Regression Temporary': {'user': 'keep me'}}
        self.writes = []
        self.failure_path = None
        self.refuse_restore = False
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.output = Path(folder.name) / 'reports' / 'result.json'

    def request(self, method, endpoint, data=None):
        path, query = urlsplit(endpoint).path, parse_qs(urlsplit(endpoint).query)
        if method == 'POST' or path == 'profile/del':
            self.writes.append(path)
        if path == self.failure_path:
            raise OSError('simulated interruption')
        if path == 'state':
            if method == 'POST':
                if self.refuse_restore and 'profile/set' in self.writes:
                    raise OSError('restore refused')
                merge(self.state, data)
            return deepcopy(self.state)
        if path == 'settings':
            return self.schema
        if path == 'sections':
            return {}
        if path == 'profile/list':
            return list(self.profiles)
        name = query['profile'][0]
        if path == 'profile/set':
            self.profiles[name] = deepcopy(data)
        elif path == 'profile/get':
            return deepcopy(self.profiles[name])
        elif path == 'profile/del':
            del self.profiles[name]
        else:
            self.fail('Unexpected endpoint ' + endpoint)

    def hardware(self, **kwargs):
        watts = str(self.tdp['custom']['tdp'])
        return {'ppt_pl1_spl': watts, 'ppt_pl2_sppt': watts, 'ppt_fppt': watts,
                'charge_limit': '80', 'cpu_boost': '1'}

    def run_audit(self):
        with patch('main.request', self.request), patch('main.hardware', self.hardware), \
                patch.object(audit, 'request', self.request), patch.object(audit, 'hardware', self.hardware), \
                patch.object(audit, 'ScreenColor') as screen, patch.object(audit.asyncio, 'sleep', new=AsyncMock()), \
                patch('builtins.print'):
            screen.return_value.status.return_value = {'ok': True, 'color': {'saturation': 105}, 'enabled': False}
            screen.return_value.update = AsyncMock(return_value={'ok': True, 'color': {'saturation': 110}})
            asyncio.run(audit.audit(self.output))

    def test_success_preserves_profiles_and_restores_original_settings(self):
        for mode, watts in [('balanced', 19), ('custom', 14)]:
            self.tdp['mode'] = mode
            self.tdp['custom']['tdp'] = watts
            original, profiles = deepcopy(self.state), deepcopy(self.profiles)
            with self.subTest(mode=mode):
                self.run_audit()
                self.assertEqual(self.state, original)
                self.assertEqual(self.profiles, profiles)
                self.assertTrue(self.output.is_file())

    def test_interrupted_after_profile_creation_restores_preset_and_deletes_only_own_profile(self):
        original, profiles = deepcopy(self.state), deepcopy(self.profiles)
        self.failure_path = 'profile/get'
        with self.assertRaisesRegex(RuntimeError, 'simulated interruption'):
            self.run_audit()
        self.assertEqual(self.state, original)
        self.assertEqual(self.profiles, profiles)
        self.assertNotIn('profile/apply', self.writes)

    def test_cleanup_attempted_even_if_power_restore_fails(self):
        profiles = deepcopy(self.profiles)
        self.failure_path = 'profile/get'
        self.refuse_restore = True
        with self.assertRaisesRegex(OSError, 'restore refused'):
            self.run_audit()
        self.assertEqual(self.profiles, profiles)

    def test_missing_restore_values_or_name_collision_stop_before_writes(self):
        with patch.object(audit.uuid, 'uuid4') as uid:
            uid.return_value.hex = '123456789abc'
            self.profiles['HHD Audit 123456789abc'] = {}
            with self.assertRaisesRegex(RuntimeError, 'temporary'):
                self.run_audit()
        del self.tdp['custom']['boost']
        with self.assertRaises(ValueError):
            self.run_audit()
        self.assertEqual(self.writes, [])
