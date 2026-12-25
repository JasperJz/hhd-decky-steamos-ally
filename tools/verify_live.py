"""Explicit on-device regression audit. Temporarily changes safe settings, then restores them.

Run with the HHD venv Python as root after backing up the device configuration.
Never invokes reboot/reset/hibernate, firmware updates, or controller mode changes.
"""
import asyncio
import json
from pathlib import Path
import sys
import time
import uuid

if __name__ == '__main__':
    sys.path.insert(0, '/home/deck/homebrew/plugins/hhd-decky')
from main import Plugin, ScreenColor, definitions, get_path, request, hardware, validate

TDP = 'tdp.asus.tdp_v2'
REPORT = Path('/home/deck/.local/state/hhd-recovery/live-audit.json')


def checked(result):
    if not result.get('ok'):
        raise RuntimeError(result.get('error', 'HHD request failed'))
    return result


async def audit(output=REPORT):
    # Keep the installed plugin's sampler running alone. These methods can
    # run without _main, and the color test initializes only its own controller.
    plugin = Plugin()
    snapshot = checked(await plugin.snapshot())
    original, schema = snapshot['state'], snapshot['settings']
    defs = definitions(schema)
    report = []
    restore = [{'path': TDP + suffix, 'value': get_path(original, TDP + suffix)}
               for suffix in ('.mode', '.custom.tdp', '.custom.boost')]
    # If a complete restore cannot be validated, never start changing hardware.
    validate(schema, restore)
    original_mode = get_path(original, TDP + '.mode')
    original_watts = get_path(original, TDP + '.custom.tdp')
    profile = 'HHD Audit ' + uuid.uuid4().hex[:12]
    existing = checked(await plugin.profiles())['result']
    if not isinstance(existing, list) or profile in existing:
        raise RuntimeError('Cannot reserve a temporary HHD profile')
    profile_created = False

    async def apply(changes):
        return checked(await plugin.apply(changes))

    async def exercise(path, value, check=None):
        old = get_path(original, path)
        if path not in defs or old is None:
            report.append({'path': path, 'status': 'unsupported'})
            return
        try:
            result = await apply([{'path': path, 'value': value}])
            assert get_path(result['state'], path) == value
            if check:
                for _ in range(30):
                    if check(hardware()):
                        break
                    await asyncio.sleep(.1)
                else:
                    raise AssertionError('Hardware readback mismatch: ' + path)
            report.append({'path': path, 'status': 'passed'})
            print('PASS', path, flush=True)
        finally:
            await apply([{'path': path, 'value': old}])

    try:
        current_controls = [
            {'path': path, 'value': get_path(original, path)}
            for path, node in defs.items()
            if node['type'] in ('bool', 'int', 'multiple', 'discrete')
            and not any(t in node.get('tags', []) for t in ('hide', 'hidden'))
            and get_path(original, path) is not None
        ]
        for i in range(0, len(current_controls), 32):
            await apply(current_controls[i:i + 32])
        report.append({'feature': 'all available setting writes and API readbacks',
                       'count': len(current_controls), 'status': 'passed'})
        print('PASS', len(current_controls), 'setting writes and API readbacks', flush=True)
        # Test the actual preset -> custom transition which previously lied about success.
        await apply([{'path': 'tdp.asus.tdp_v2.mode', 'value': 'performance'}])
        await exercise('tdp.asus.tdp_v2.custom.tdp', 14,
                       lambda h: h['ppt_pl1_spl'] == '14')
        await exercise('tdp.amd_energy.mode.manual.cpu_boost', 'enabled',
                       lambda h: h['cpu_boost'] == '1')
        await exercise('tdp.battery.charge_limit', 'p80',
                       lambda h: h['charge_limit'] == '80')
        await exercise('tdp.asus.fan.manual.st40', 22)
        await exercise('tdp.amd_energy.gpu_freq.range.max', 1600)
        mode = get_path(original, 'rgb.handheld.mode.mode')
        brightness = f'rgb.handheld.mode.{mode}.brightnessd'
        if brightness in defs:
            await exercise(brightness, 'medium')
        await exercise('shortcuts.touchscreen.top', 'disabled')
        await exercise('controllers.rog_ally.rgb_charging',
                       not get_path(original, 'controllers.rog_ally.rgb_charging'))

        checked(await plugin.profiles('set', profile, original))
        profile_created = True
        assert profile in (await plugin.profiles())['result']
        saved = checked(await plugin.profiles('get', profile))
        assert get_path(saved['result'], TDP + '.custom.tdp') == original_watts
        await apply([{'path': TDP + '.custom.tdp', 'value': 14 if original_watts != 14 else 15}])
        checked(await plugin.profiles('apply', profile, confirmed=True))
        await asyncio.sleep(2)
        current = request('GET', 'state')
        assert get_path(current, TDP + '.custom.tdp') == original_watts
        assert get_path(current, TDP + '.mode') == original_mode
        if original_mode == 'custom':
            assert hardware()['ppt_pl1_spl'] == str(original_watts)
        # A new plugin instance must see profiles persisted by the daemon.
        fresh = Plugin()
        assert profile in (await fresh.profiles())['result']
        checked(await fresh.profiles('del', profile, confirmed=True))
        profile_created = False
        assert profile not in (await fresh.profiles())['result']
        report.append({'feature': 'profile CRUD, apply hardware, fresh instance', 'status': 'passed'})
        print('PASS profile CRUD, apply hardware, fresh instance', flush=True)

        plugin.screen = ScreenColor()
        color = checked(await plugin.color())
        if color.get('error'):
            raise RuntimeError('Screen color state cannot be restored: ' + color['error'])
        try:
            changed = await plugin.color(preset='natural')
            assert changed['ok'] and changed['color']['saturation'] == 110, changed
        finally:
            restored = await plugin.color(changes=color['color'], enabled=color['enabled'])
            assert restored['ok'], restored
        report.append({'feature': 'screen-color preset and restoration', 'status': 'passed'})
        print('PASS screen-color preset and restoration', flush=True)
    finally:
        try:
            # As in profile application, restore the saved mode alongside
            # custom watts without the normal slider's auto-switch to custom.
            checked(await asyncio.to_thread(plugin._apply, restore, False))
        finally:
            if profile_created:
                checked(await plugin.profiles('del', profile, confirmed=True))
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps({'time': time.time(), 'results': report,
                                 'hardware': hardware()}, indent=2))
    print('REPORT', output, flush=True)


if __name__ == '__main__':
    if sys.argv[1:] != ['--exercise']:
        raise SystemExit('Requires --exercise on the SteamOS device; temporarily changes hardware settings.')
    asyncio.run(audit())
