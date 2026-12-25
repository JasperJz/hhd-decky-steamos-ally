import json, unittest
from pathlib import Path
from main import definitions,validate,MAINTENANCE,Plugin
import asyncio
from unittest.mock import patch
schema=json.loads(Path(__file__).parent.joinpath('fixtures/schema.json').read_text(encoding='utf-8'))
defs=definitions(schema)


async def start_test_plugin():
    # Running the suite on a handheld must not import live color settings or
    # start a sampler that writes to the active game's HUD.
    with patch('main.ScreenColor'), patch('main.PerformanceHUD.status', return_value={'enabled': False}):
        await Plugin._main(Plugin)


class Tests(unittest.TestCase):
    def test_every_control_definition_validates(self):
        tested=0
        for path,node in defs.items():
            if path in MAINTENANCE:continue
            kind=node['type']
            if kind in ('bool','action'):value=False
            elif kind=='int':value=node['min']
            elif kind=='multiple':value=next(iter(node['options']))
            elif kind=='discrete':value=node['options'][0]
            else:continue
            with self.subTest(path=path):validate(schema,[{'path':path,'value':value}])
            tested+=1
        self.assertGreater(tested,90)
        print('Validated all',tested,'control paths across all mode branches')
    def test_rejects_invalid_values_and_paths(self):
        for path,value in [('tdp.asus.tdp_v2.custom.tdp',999),('tdp.asus.tdp_v2.custom.tdp',True),('tdp.asus.tdp_v2.mode','invalid'),('fake.key',1),('hhd.settings.version','x'),('tdp.asus.tdp_v2.custom.boost','false')]:
            with self.subTest(path=path),self.assertRaises(ValueError):validate(schema,[{'path':path,'value':value}])
    def test_update_is_blocked(self):
        for path in MAINTENANCE:
            with self.assertRaises(ValueError):validate(schema,[{'path':path,'value':True}])

    def test_invalid_batch_never_reaches_hardware(self):
        first = {'path': 'hhd.settings.rgb', 'value': False}
        for batch in (None, {}, [], [False], [{'path': []}], [{'path': 'x'}],
                      [first, dict(first, value=True)], [first] * 65):
            with self.subTest(batch=batch), patch('main.request') as request:
                response = asyncio.run(Plugin().apply(batch))
                self.assertFalse(response['ok'])
                request.assert_not_called()

    def test_profile_actions_require_explicit_boolean_and_name(self):
        with patch('main.request') as request:
            for action in ('apply', 'del'):
                for confirmed in ('false', 'yes', 1, {}, None):
                    response = asyncio.run(Plugin().profiles(action, 'Profile', confirmed=confirmed))
                    self.assertFalse(response['ok'])
                for name in (None, 1, {}, ' ', 'bad/name'):
                    response = asyncio.run(Plugin().profiles(action, name, confirmed=True))
                    self.assertFalse(response['ok'])
            request.assert_not_called()

    def test_option_values_keep_their_json_type(self):
        sample = {'mode': {'type': 'multiple', 'options': {'1': 'One'}},
                  'speed': {'type': 'discrete', 'options': [0, 1, 2]}}
        for key, value in [('mode', 1), ('speed', True), ('speed', False)]:
            with self.assertRaises(ValueError):
                validate(sample, [{'path': key, 'value': value}])

    def test_maintenance_uses_last_snapshot_language_without_extra_state_reads(self):
        plugin = Plugin()
        for locale, message in [('C', 'maintenance updater'), ('zh_TW', '內建更新'), ('zh_CN', '内置更新')]:
            state = {'version': locale, 'hhd': {'settings': {'language': locale}}}
            def fake(method, endpoint, data=None):
                self.assertEqual(method, 'GET')
                return {'settings': schema, 'sections': {}, 'state': state}[endpoint]
            with self.subTest(locale=locale), patch('main.request', side_effect=fake) as request, \
                    patch('main.hardware', return_value={}):
                plugin._snapshot()
                request.reset_mock()
                with self.assertRaisesRegex(ValueError, message):
                    plugin._apply([{'path': 'hhd.settings.update_stable', 'value': True}])
                request.assert_called_once_with('GET', 'settings')

    def test_ordinary_write_keeps_readback_but_skips_language_lookup(self):
        events = []
        state = {'version': 'test', 'hhd': {'settings': {'language': 'C', 'rgb': True}}}
        def fake(method, endpoint, data=None):
            events.append((method, endpoint))
            return {'settings': schema, 'sections': {}, 'state': state}[endpoint]
        with patch('main.request', side_effect=fake), patch('main.hardware', return_value={}):
            result = Plugin()._apply([{'path': 'hhd.settings.rgb', 'value': True}])
        self.assertTrue(result['ok'])
        self.assertEqual(events[:3], [('GET', 'settings'), ('POST', 'state'), ('GET', 'state')])
        self.assertEqual(events.count(('GET', 'state')), 1)

    def test_advanced_controls_not_omitted(self):
        self.assertIn('controllers.rog_ally.rgb_boot',defs)
        self.assertIn('controllers.rog_ally.rgb_charging',defs)
        self.assertIn('tdp.amd_energy.mode.manual.cpu_boost',defs)
    def test_actual_decky_legacy_class_calling_convention(self):
        state={'version':'test','tdp':{'asus':{'tdp_v2':{'custom':{'tdp':14}}}}}
        def fake(method,endpoint,data=None):
            return {'settings':schema,'state':state,'sections':{'tdp':'TDP'}}[endpoint]
        async def check():
            await start_test_plugin()
            result=await Plugin.snapshot(Plugin)
            self.assertTrue(result['ok'],result)
            result=await Plugin.apply(Plugin,[{'path':'tdp.asus.tdp_v2.custom.tdp','value':14}])
            self.assertTrue(result['ok'],result)
        state['tdp']['asus']['tdp_v2']['mode']='custom'
        with patch('main.request',side_effect=fake),patch('main.hardware',return_value={'ppt_pl1_spl':'14','ppt_pl2_sppt':'14','ppt_fppt':'14'}):asyncio.run(check())

    def test_profile_saves_more_than_64_settings_without_actions(self):
        state=json.loads(Path(__file__).parent.joinpath('fixtures/state.json').read_text())
        saved=[]
        def fake(method,endpoint,data=None):
            if endpoint=='settings':return schema
            if endpoint=='profile/list':return []
            saved.append(data);return None
        async def check():
            result=await Plugin().profiles('set','Regression Profile',state)
            self.assertTrue(result['ok'],result)
        with patch('main.request',side_effect=fake):asyncio.run(check())
        flattened={p for p in defs if __import__('main').get_path(saved[0],p) is not None}
        self.assertGreater(len(flattened),64)
        self.assertTrue(all(defs[p]['type']!='action' for p in flattened))

    def test_profile_overwrite_needs_explicit_confirmation(self):
        state=json.loads(Path(__file__).parent.joinpath('fixtures/state.json').read_text())
        writes=[]
        def fake(method,endpoint,data=None):
            if endpoint=='settings':return schema
            if endpoint=='profile/list':return ['Existing']
            writes.append(endpoint)
        with patch('main.request',side_effect=fake):
            for flag in (None,False,'true',1):
                result=asyncio.run(Plugin().profiles('set','Existing',state,confirmed=flag))
                self.assertFalse(result['ok'])
                self.assertIn('覆盖',result['error'])
            self.assertEqual(writes,[])
            result=asyncio.run(Plugin().profiles('set','Existing',state,confirmed=True))
            self.assertTrue(result['ok'])
            self.assertEqual(writes,['profile/set?profile=Existing'])

    def test_tdp_edit_activates_custom_and_checks_hardware(self):
        from main import get_path
        state={'version':'fixture','tdp':{'asus':{'tdp_v2':{'mode':'performance','custom':{'tdp':30,'boost':False}}}}}
        writes=[]
        def fake(method,endpoint,data=None):
            if endpoint=='settings':return schema
            if endpoint=='sections':return {}
            if method=='POST':
                writes.append(data)
                state['tdp']['asus']['tdp_v2'].update(data['tdp']['asus']['tdp_v2'])
            return state
        p=Plugin()
        with patch('main.request',side_effect=fake),patch('main.hardware',return_value={'ppt_pl1_spl':'15','ppt_pl2_sppt':'15','ppt_fppt':'15'}):
            result=p._apply([{'path':'tdp.asus.tdp_v2.custom.tdp','value':15}])
        self.assertEqual(get_path(writes[0],'tdp.asus.tdp_v2.mode'),'custom')
        self.assertTrue(result['ok'])
        with patch('main.request',side_effect=fake),patch('main.hardware',return_value={'ppt_pl1_spl':'30'}),patch('main.time.sleep'):
            with self.assertRaisesRegex(ValueError,'硬件'):
                p._apply([{'path':'tdp.asus.tdp_v2.custom.tdp','value':15}])

    def test_profile_apply_uses_saved_values_despite_stale_post_response(self):
        from copy import deepcopy
        from main import get_path
        desired=json.loads(Path(__file__).parent.joinpath('fixtures/state.json').read_text())
        desired['tdp']['asus']['tdp_v2'].update(mode='custom',custom={'tdp':15,'boost':False})
        current=deepcopy(desired)
        current['tdp']['asus']['tdp_v2']['custom']['tdp']=14
        def merge(target,source):
            for key,value in source.items():
                if isinstance(value,dict):merge(target.setdefault(key,{}),value)
                else:target[key]=value
        def fake(method,endpoint,data=None):
            if endpoint=='settings':return schema
            if endpoint=='sections':return {}
            if endpoint.startswith('profile/get?'):return desired
            self.assertFalse(endpoint.startswith('profile/apply'), 'Unverified shared-condition endpoint used')
            if method=='POST':
                stale=deepcopy(current);merge(current,data);return stale
            return current
        async def check():
            result=await Plugin().profiles('apply','Regression Profile',confirmed=True)
            self.assertTrue(result['ok'],result)
            self.assertEqual(get_path(result['result'],'tdp.asus.tdp_v2.custom.tdp'),15)
        with patch('main.request',side_effect=fake),patch('main.hardware',return_value={'ppt_pl1_spl':'15','ppt_pl2_sppt':'15','ppt_fppt':'15'}),patch('main.time.sleep'):
            asyncio.run(check())
    def test_snapshot_cache_preserves_full_schema_on_version_change(self):
        state={'version':'fixture-version'}
        def fake(method,endpoint,data=None):
            return {'settings':schema,'state':state,'sections':{'tdp':'TDP'}}[endpoint]
        async def check():
            await start_test_plugin()
            full=await Plugin.snapshot(Plugin)
            self.assertIn('settings',full)
            cached=await Plugin.snapshot(Plugin,known_version='fixture-version')
            self.assertTrue(cached['ok'])
            self.assertNotIn('settings',cached)
            self.assertNotIn('sections',cached)
            self.assertEqual(cached['state'],state)
            changed=await Plugin.snapshot(Plugin,known_version='older-version')
            self.assertIn('settings',changed)
            self.assertIn('sections',changed)
        with patch('main.request',side_effect=fake),patch('main.hardware',return_value={}):asyncio.run(check())
if __name__=='__main__':unittest.main(verbosity=2)
