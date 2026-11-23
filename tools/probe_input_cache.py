"""Linux-only kernel regression for HHD 4.1.12 cached-key release.

Run as root with the HHD venv Python. The temporary output is exclusively
 grabbed before generating events, so Steam never receives test presses.
"""
import unittest
import time
from evdev import InputDevice, ecodes, list_devices
from hhd.controller.virtual.uinput import UInputDevice


class KernelCacheTests(unittest.TestCase):
    def test_lost_release_does_not_survive_cached_reconnect(self):
        options = dict(capabilities={ecodes.EV_KEY: [ecodes.BTN_Y, ecodes.BTN_MODE, ecodes.BTN_TRIGGER_HAPPY7]},
                       btn_map={'y': ecodes.BTN_Y, 'guide': ecodes.BTN_MODE, 'extra_l1': ecodes.BTN_TRIGGER_HAPPY7},
                       axis_map={}, name='HHD cache regression isolated', phys='hhd-cache-regression',
                       vid=0x1209, pid=0x0001, cache=True, ignore_cmds=True)
        first = UInputDevice(**options)
        second = None
        reader = None
        try:
            first.open()
            for _ in range(100):
                for path in list_devices():
                    candidate = InputDevice(path)
                    if candidate.phys == options['phys']:
                        reader = candidate
                        break
                    candidate.close()
                if reader:
                    break
                time.sleep(0.02)
            self.assertIsNotNone(reader, 'temporary uinput node did not appear')
            reader.grab()
            first.consume([{'type': 'button', 'code': k, 'value': True} for k in ('y', 'guide', 'extra_l1')])
            self.assertEqual(set(reader.active_keys()), {ecodes.BTN_Y, ecodes.BTN_MODE, ecodes.BTN_TRIGGER_HAPPY7})
            first.close(False)  # physical disconnect: release events never arrived
            self.assertEqual(reader.active_keys(), [], 'kernel still reports held keys after cache handoff')
            second = UInputDevice(**options)
            second.open()
            self.assertIs(second.dev, first.dev, 'cached kernel device should be retained')
            self.assertEqual(reader.active_keys(), [])
            # A real press/release still works after taking the node back.
            second.consume([{'type': 'button', 'code': 'y', 'value': True}])
            self.assertEqual(reader.active_keys(), [ecodes.BTN_Y])
            second.consume([{'type': 'button', 'code': 'y', 'value': False}])
            self.assertEqual(reader.active_keys(), [])
        finally:
            UInputDevice.close_cached()
            if second and second.dev:
                second.close(True, in_cache=True)
            elif first.dev:
                first.close(True, in_cache=True)
            if reader:
                reader.close()


if __name__ == '__main__':
    unittest.main(verbosity=2)
