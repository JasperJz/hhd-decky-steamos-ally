"""Decky -> local HHD Unix API. No tokens, second hardware daemon, or idle polling."""
import asyncio
import http.client
import json
import socket
import re
import time
import sys
from pathlib import Path
from urllib.parse import urlencode
# Decky's frozen backend may only put py_modules on the import path.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from screen_color import ScreenColor
from performance_hud import PerformanceHUD, hud_lang

MAINTENANCE = {'hhd.settings.update_stable', 'hhd.settings.update_beta'}
# User-facing backend errors follow HHD's own language so the plugin never
# mixes a Chinese sentence into an English deck. HHD uses 'C' for English.
MAINTENANCE_TEXT = {
    'zh_CN': '此 SteamOS 安装请使用维护更新，内置更新会破坏依赖',
    'zh_TW': '此 SteamOS 安裝請使用維護更新，內建更新會破壞依賴',
    'C': 'Use the maintenance updater on this SteamOS install; the built-in self-update breaks dependencies',
}


def maintenance_text(locale):
    return MAINTENANCE_TEXT.get(hud_lang(locale), MAINTENANCE_TEXT['C'])


class HHDConnection(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect('/run/hhd/api')


def request(method, endpoint, data=None):
    c = HHDConnection('localhost', timeout=4)
    try:
        payload = None if data is None else json.dumps(data)
        c.request(method, '/api/v1/' + endpoint, payload, {'Content-Type': 'application/json'})
        r = c.getresponse()
        body = r.read()
        if r.status != 200:
            raise ValueError('HHD API HTTP ' + str(r.status))
        return json.loads(body) if body else None
    finally:
        c.close()


def get_path(tree, path, default=None):
    for key in path.split('.'):
        if not isinstance(tree, dict) or key not in tree:
            return default
        tree = tree[key]
    return tree


def definitions(schema):
    out = {}
    def walk(node, path):
        if not isinstance(node, dict):
            return
        kind = node.get('type')
        if kind == 'container':
            for key, child in node.get('children', {}).items():
                walk(child, path + '.' + key)
        elif kind == 'mode':
            out[path + '.mode'] = {**node, 'type': 'multiple', 'options': node.get('modes', {})}
            for key, child in node.get('modes', {}).items():
                walk(child, path + '.' + key)
        elif kind:
            out[path] = node
        else:
            for key, child in node.items():
                walk(child, path + '.' + key if path else key)
    walk(schema, '')
    return out


def check_changes(changes, max_changes):
    if not isinstance(changes, list) or not 1 <= len(changes) <= max_changes:
        raise ValueError('修改列表无效')
    paths = set()
    for change in changes:
        if not isinstance(change, dict) or 'value' not in change or not isinstance(change.get('path'), str):
            raise ValueError('修改列表无效')
        if change['path'] in paths:
            # A nested POST would keep only the last value, leaving the first
            # one impossible to acknowledge after hardware was already changed.
            raise ValueError('重复设置：' + change['path'])
        paths.add(change['path'])


def validate(schema, changes, max_changes=64, locale=None):
    check_changes(changes, max_changes)
    defs = definitions(schema)
    tree = {}
    for change in changes:
        path, value = change['path'], change['value']
        if path in MAINTENANCE:
            raise ValueError(maintenance_text(locale))
        node = defs.get(path)
        if not node:
            raise ValueError('当前设备没有此设置：' + path)
        kind = node['type']
        if kind in ('bool', 'action'):
            valid = isinstance(value, bool)
        elif kind == 'int':
            valid = type(value) is int and node['min'] <= value <= node['max']
        elif kind == 'multiple':
            valid = isinstance(value, str) and value in node.get('options', {})
        elif kind == 'discrete':
            valid = any(type(value) is type(option) and value == option for option in node.get('options', []))
        else:
            valid = False
        if not valid:
            raise ValueError('设置值无效或只读：' + path)
        cursor = tree
        parts = path.split('.')
        for key in parts[:-1]:
            cursor = cursor.setdefault(key, {})
        cursor[parts[-1]] = value
    return tree


def hardware(sysfs=Path('/sys'), *, power_only=False):
    """Read one set of sysfs values. Hardware can disappear during a read."""
    def read(p):
        try:
            return p.read_text(encoding='utf-8').strip() or None
        except (OSError, ValueError):
            return None

    def devices(folder, pattern):
        try:
            return sorted((sysfs / 'class' / folder).glob(pattern))
        except OSError:
            return []

    def discharge(pack):
        # sysfs supplies µW, µWh, µA, µAh, µV and seconds. Reject unknown
        # firmware values and implausible readings for a handheld battery.
        def number(name, low=1, high=300_000_000):
            raw = read(pack / name)
            if not raw or len(raw) > 9 or not raw.isdecimal():
                return None
            value = int(raw)
            return value if low <= value <= high and value != 65535 else None

        def minutes(unit, rate):
            left = number(unit + '_now')
            if not left or left > 24 * rate:
                return None
            full = number(unit + '_full')
            if full and left > full:
                return None
            return max(1, round(60 * left / rate))

        power = number('power_now', low=1000)
        seconds = number('time_to_empty_now', high=24 * 3600)
        remaining = max(1, round(seconds / 60)) if seconds else None
        if not remaining and power:
            remaining = minutes('energy', power)
        if not power or not remaining:
            current = number('current_now', high=100_000_000)
            if current and not remaining:
                remaining = minutes('charge', current)
            if current and not power:
                voltage = number('voltage_now', 1_000_000, 60_000_000)
                derived = current * voltage // 1_000_000 if voltage else 0
                if 1000 <= derived <= 300_000_000:
                    power = derived
                    if not remaining:
                        remaining = minutes('energy', power)
        return (power + 500) // 1000 if power else None, remaining

    base = sysfs / 'devices/platform/asus-nb-wmi'
    result = {key: read(base / key) for key in ('ppt_fppt', 'ppt_pl2_sppt', 'ppt_pl1_spl')}
    if power_only:
        return result
    result['cpu_boost'] = read(sysfs / 'devices/system/cpu/cpufreq/boost')
    result['battery_power_mw'] = result['battery_minutes'] = None
    # Keep charge, status and limit from one battery rather than mixing packs.
    for p in devices('power_supply', 'BAT*'):
        if read(p / 'present') == '0':
            continue
        battery = {'battery_capacity': read(p / 'capacity'), 'battery_status': read(p / 'status'),
                   'charge_limit': read(p / 'charge_control_end_threshold')}
        if any(value is not None for value in battery.values()):
            result.update(battery)
            if battery['battery_status'] == 'Discharging':
                result['battery_power_mw'], result['battery_minutes'] = discharge(p)
            break
    for p in devices('hwmon', 'hwmon*'):
        name = read(p / 'name')
        if name == 'asus_custom_fan_curve':
            result['fan_custom'] = [read(p / ('pwm' + str(n) + '_enable')) for n in (1, 2)]
        elif name == 'asus':
            result['fan_rpm'] = [read(p / ('fan' + str(n) + '_input')) for n in (1, 2)]
        elif name in ('amdgpu', 'k10temp'):
            key = 'gpu_temp' if name == 'amdgpu' else 'cpu_temp'
            if result.get(key) is None:
                result[key] = read(p / 'temp1_input')
    return result


class Plugin:
    async def _main(self):
        self.lock = asyncio.Lock()
        self.cache = None
        self.hhd_locale = None
        self.screen = ScreenColor()
        self.performance_hud = PerformanceHUD()
        self.hud_task = None
        self._closing = False
        try:
            Plugin._sync_hud_sampler(self, self.performance_hud.status())
        except (OSError, ValueError):
            pass

    async def _unload(self):
        self._closing = True
        task = getattr(self, 'hud_task', None)
        self.hud_task = None
        if task and not task.done():
            # Decky can stop dispatching event-loop callbacks during shutdown.
            # Retire the publisher synchronously before cancelling the reader.
            self.performance_hud.stop_sampling()
            task.cancel()

    def _sync_hud_sampler(self, status):
        running = getattr(self, 'hud_task', None)
        wanted = (not getattr(self, '_closing', False) and status['enabled']
                  and status['selected'].get('mako_fps', False))
        if wanted and (running is None or running.done()):
            self.hud_task = asyncio.create_task(self.performance_hud.sample_loop())
        elif not wanted and running:
            self.performance_hud.stop_sampling()
            running.cancel()
            self.hud_task = None

    async def hud(self, changes=None, enabled=None, locale=None):
        try:
            # Only the UI can resolve HHD's "system" setting to Steam's locale.
            # A local MangoApp edit must also work during a daemon restart.
            lang = hud_lang(locale or getattr(self, 'hhd_locale', None))
            if changes is None and enabled is None:
                return await asyncio.to_thread(self.performance_hud.status, lang)
            status = await asyncio.to_thread(self.performance_hud.update, changes, enabled, lang=lang)
            Plugin._sync_hud_sampler(self, status)
            return status
        except Exception as e:
            return {'ok': False, 'error': str(e)}

    async def color_restore(self):
        return await self.screen.restore()

    async def color(self, changes=None, preset=None, enabled=None):
        try:
            if changes is None and preset is None and enabled is None:
                return self.screen.status()
            return await self.screen.update(changes, preset, enabled)
        except Exception as e:
            return {'ok': False, 'error': str(e)}

    def _snapshot(self):
        state = request('GET', 'state')
        version = state.get('version')
        self.hhd_locale = get_path(state, 'hhd.settings.language')
        if not getattr(self, 'cache', None) or self.cache[0] != version:
            self.cache = (version, request('GET', 'settings'), request('GET', 'sections'))
        return {'state': state, 'settings': self.cache[1], 'sections': self.cache[2],
                'hardware': hardware(), 'time': time.time()}

    async def snapshot(self, known_version=None):
        try:
            result = await asyncio.to_thread(Plugin._snapshot, self)
            if known_version is not None and known_version == result['state'].get('version'):
                result.pop('settings', None)
                result.pop('sections', None)
            return {'ok': True, **result}
        except Exception as e:
            return {'ok': False, 'error': 'HHD 后台未响应：' + str(e)}

    def _apply(self, changes, activate_tdp=True):
        check_changes(changes, 64)
        schema = request('GET', 'settings')
        # Editing a custom wattage must activate that mode; inactive values are
        # otherwise accepted by the API while the hardware stays at its preset.
        if activate_tdp and any(c.get('path') == 'tdp.asus.tdp_v2.custom.tdp' for c in changes):
            changes = [c for c in changes if c.get('path') != 'tdp.asus.tdp_v2.mode']
            changes = [*changes, {'path': 'tdp.asus.tdp_v2.mode', 'value': 'custom'}]
        payload = validate(schema, changes, locale=getattr(self, 'hhd_locale', None))
        state = request('POST', 'state', payload)
        # Actions automatically return to false; ordinary values must read back exactly.
        defs = definitions(schema)
        def mismatches(s):
            return [c['path'] for c in changes if defs[c['path']]['type'] != 'action'
                    and get_path(s, c['path']) != c['value']]
        # HHD's shared condition may wake on an unrelated hardware event before the
        # requested state is processed. A successful POST alone is not an acknowledgement.
        mismatch = mismatches(state)
        for _ in range(20):
            if not mismatch:
                break
            time.sleep(.15)
            state = request('GET', 'state')
            mismatch = mismatches(state)
        if mismatch:
            raise ValueError('后台未接受：' + ', '.join(mismatch))
        if (get_path(state, 'tdp.asus.tdp_v2.mode') == 'custom'
                and any(c['path'] == 'tdp.asus.tdp_v2.custom.tdp' for c in changes)):
            target = get_path(state, 'tdp.asus.tdp_v2.custom.tdp')
            boost = get_path(state, 'tdp.asus.tdp_v2.custom.boost')
            # The driver debounces hardware writes after the API acknowledgement.
            for _ in range(25):
                hw = hardware(power_only=True)
                keys = ('ppt_pl1_spl',) if boost else ('ppt_pl1_spl', 'ppt_pl2_sppt', 'ppt_fppt')
                if all(str(hw.get(k)) == str(target) for k in keys):
                    break
                time.sleep(.1)
            else:
                raise ValueError('TDP 配置已提交，但硬件尚未达到目标，请检查是否有其他功耗控制器')
        return {'ok': True, **Plugin._snapshot(self), 'written': changes}

    async def apply(self, changes):
        if not hasattr(self, 'lock'):
            self.lock = asyncio.Lock()
        async with self.lock:
            try:
                return await asyncio.to_thread(Plugin._apply, self, changes)
            except Exception as e:
                return {'ok': False, 'error': '修改未确认成功：' + str(e)}

    async def profiles(self, operation='list', name='', state=None, confirmed=False):
        if not hasattr(self, 'lock'):
            self.lock = asyncio.Lock()
        async with self.lock:
            return await Plugin._profiles(self, operation, name, state, confirmed)

    async def _profiles(self, operation='list', name='', state=None, confirmed=False):
        if operation not in ('list', 'get', 'set', 'apply', 'del'):
            return {'ok': False, 'error': '配置操作无效'}
        if operation in ('apply', 'del') and confirmed is not True:
            return {'ok': False, 'error': '请确认配置操作'}
        if operation != 'list' and (not isinstance(name, str) or not name.strip()):
            return {'ok': False, 'error': '请输入配置名称'}
        if operation != 'list' and re.sub(r'[^ a-zA-Z0-9]+', '', name) != name:
            return {'ok': False, 'error': 'HHD 配置名称仅支持英文字母、数字和空格'}
        endpoint = 'profile/' + operation
        if operation != 'list':
            endpoint += '?' + urlencode({'profile': name})
        try:
            if operation == 'apply':
                # HHD profile/apply waits on a shared condition which may wake
                # on unrelated events and return the *previous* configuration.
                # Read the saved profile, then use verified setting writes.
                saved = await asyncio.to_thread(request, 'GET', 'profile/get?' + urlencode({'profile': name}))
                schema = await asyncio.to_thread(request, 'GET', 'settings')
                changes = [
                    {'path': path, 'value': get_path(saved, path)}
                    for path, node in definitions(schema).items()
                    if node['type'] in ('bool', 'int', 'multiple', 'discrete')
                    and not any(t in node.get('tags', []) for t in ('hide', 'hidden'))
                    and get_path(saved, path) is not None
                ]
                if not changes:
                    raise ValueError('配置中没有可应用的设置')
                validate(schema, changes, max_changes=len(definitions(schema)),
                         locale=get_path(saved, 'hhd.settings.language'))
                result = None
                for start in range(0, len(changes), 64):
                    result = await asyncio.to_thread(Plugin._apply, self, changes[start:start + 64], False)
                return {'ok': True, 'result': result['state']}
            data = state if operation == 'set' else None
            if operation == 'set':
                if not isinstance(state, dict):
                    return {'ok': False, 'error': '配置内容无效'}
                for key in MAINTENANCE:
                    if get_path(state, key):
                        return {'ok': False, 'error': '配置包含不兼容的自更新操作'}
                # Save configuration only, never transient actions, telemetry, or API internals.
                schema = await asyncio.to_thread(request, 'GET', 'settings')
                selected = []
                for path, node in definitions(schema).items():
                    if node['type'] not in ('bool', 'int', 'multiple', 'discrete'):
                        continue
                    if any(tag in node.get('tags', []) for tag in ('hide', 'hidden')):
                        continue
                    value = get_path(state, path)
                    if value is not None:
                        selected.append({'path': path, 'value': value})
                data = validate(schema, selected, max_changes=len(definitions(schema)),
                                locale=get_path(state, 'hhd.settings.language'))
                # The menu may have been open while another client saved a
                # profile. A new-name save must not silently replace it.
                if confirmed is not True:
                    existing = await asyncio.to_thread(request, 'GET', 'profile/list')
                    if not isinstance(existing, list):
                        raise ValueError('无法确认已有配置，未保存')
                    if name in existing:
                        raise ValueError('已有同名配置，请确认覆盖')
            result = await asyncio.to_thread(request, 'POST' if data else 'GET', endpoint, data)
            return {'ok': True, 'result': result}
        except Exception as e:
            return {'ok': False, 'error': str(e)}

    async def diagnostics(self):
        try:
            return {'ok': True, 'api': await asyncio.to_thread(request, 'GET', 'version'),
                    'hardware': await asyncio.to_thread(hardware)}
        except Exception as e:
            return {'ok': False, 'error': str(e)}
