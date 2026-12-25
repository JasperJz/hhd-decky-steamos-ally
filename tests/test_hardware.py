"""Exercise the real sysfs reader against disposable sensor directories."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from main import hardware


class HardwareTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.sys = Path(temp.name)

    def device(self, path, **files):
        folder = self.sys / path
        folder.mkdir(parents=True, exist_ok=True)
        for name, value in files.items():
            (folder / name).write_text(str(value) + '\n', encoding='utf-8')
        return folder

    def test_monitor_identity_and_raw_units(self):
        self.device('class/hwmon/hwmon10', name='amdgpu', temp1_input=64000)
        self.device('class/hwmon/hwmon11', name='amdgpu')
        self.device('class/hwmon/hwmon7', name='k10temp', temp1_input=61250)
        self.device('class/hwmon/hwmon1', name='unrelated', temp1_input=99000)
        self.device('class/hwmon/hwmon3', name='asus', fan1_input=0)
        self.device('class/hwmon/hwmon9', name='asus_custom_fan_curve', pwm1_enable=1, pwm2_enable=2)
        self.device('devices/system/cpu/cpufreq', boost=0)
        readings = hardware(self.sys)
        self.assertEqual(readings['cpu_temp'], '61250')
        self.assertEqual(readings['gpu_temp'], '64000')
        self.assertEqual(readings['cpu_boost'], '0')
        self.assertEqual(readings['fan_rpm'], ['0', None])
        self.assertEqual(readings['fan_custom'], ['1', '2'])

    def test_battery_uses_one_present_pack_and_keeps_zero(self):
        self.device('class/power_supply/BAT2', capacity=91, status='Full', charge_control_end_threshold=95)
        self.device('class/power_supply/BAT1', capacity=0, status='Not charging')
        self.device('class/power_supply/BAT0', present=0, capacity=75, status='Discharging')
        readings = hardware(self.sys)
        self.assertEqual(readings['battery_capacity'], '0')
        self.assertEqual(readings['battery_status'], 'Not charging')
        self.assertIsNone(readings['charge_limit'])
        self.device('class/power_supply/BAT0', present=1, charge_control_end_threshold=80)
        readings = hardware(self.sys)
        self.assertEqual(readings['battery_capacity'], '75')
        self.assertEqual(readings['battery_status'], 'Discharging')
        self.assertEqual(readings['charge_limit'], '80')

    def discharge(self):
        readings = hardware(self.sys)
        return readings['battery_power_mw'], readings['battery_minutes']

    def test_battery_discharge_uses_pack_power_and_prefers_reported_seconds(self):
        path = 'class/power_supply/BAT0'
        self.device(path, status='Discharging', capacity=31, energy_now=24271000,
                    energy_full=78538000, power_now=11944000, voltage_now=14967000)
        self.assertEqual(self.discharge(), (11944, 122))
        self.device(path, time_to_empty_now=3600, current_now=2000000, charge_now=5000000)
        self.assertEqual(self.discharge(), (11944, 60))
        for invalid in (0, -1, 65535, 4294967295, 'unknown', 86401):
            with self.subTest(seconds=invalid):
                self.device(path, time_to_empty_now=invalid)
                self.assertEqual(self.discharge(), (11944, 122))

    def test_battery_current_can_supply_runtime_and_power_independently(self):
        path = 'class/power_supply/BAT0'
        self.device(path, status='Discharging', charge_now=1500000, current_now=1000000)
        self.assertEqual(self.discharge(), (None, 90))
        self.device(path, voltage_now=14967000)
        self.assertEqual(self.discharge(), (14967, 90))
        self.device(path, charge_now=0, voltage_now=15000000, energy_now=10000000)
        self.assertEqual(self.discharge(), (15000, 40))
        self.device(path, current_now=0, time_to_empty_now=300)
        self.assertEqual(self.discharge(), (None, 5))

    def test_battery_does_not_mix_packs_or_report_charge_as_drain(self):
        self.assertEqual(self.discharge(), (None, None))
        self.device('class/power_supply/BAT1', status='Discharging', power_now=10000000,
                    time_to_empty_now=1200)
        path = 'class/power_supply/BAT0'
        self.device(path, status='Discharging', energy_now=20000000)
        self.assertEqual(self.discharge(), (None, None))
        for status in ('Charging', 'Not charging', 'Full', 'Unknown', ''):
            with self.subTest(status=status):
                self.device(path, status=status, capacity=45, power_now=5000000, time_to_empty_now=1800)
                self.assertEqual(self.discharge(), (None, None))
        self.device(path, present=0)
        self.assertEqual(self.discharge(), (10000, 20))

    def test_bad_battery_samples_do_not_create_implausible_estimates(self):
        path = 'class/power_supply/BAT0'
        self.device(path, status='Discharging', energy_now=20000000, voltage_now=15000000)
        for bad in (0, -1, 65535, 4294967295, 'NaN', '1.5', '8' * 5000):
            with self.subTest(bad=str(bad)[:16]):
                self.device(path, power_now=bad, current_now=bad)
                self.assertEqual(self.discharge(), (None, None))
        self.device(path, power_now=100000)
        self.assertEqual(self.discharge(), (100, None))
        self.device(path, power_now=15000000, energy_full=9000000)
        self.assertEqual(self.discharge(), (15000, None))

    def test_unreadable_or_removed_sensors_do_not_break_others(self):
        cpu = self.device('class/hwmon/hwmon1', name='k10temp')
        (cpu / 'temp1_input').write_bytes(b'\xff')
        gpu = self.device('class/hwmon/hwmon2', name='amdgpu', temp1_input='  ')
        self.assertIsNone(hardware(self.sys)['cpu_temp'])
        self.assertIsNone(hardware(self.sys)['gpu_temp'])
        (gpu / 'temp1_input').write_text('67000')
        (cpu / 'name').unlink()
        self.assertEqual(hardware(self.sys)['gpu_temp'], '67000')
        with patch.object(Path, 'glob', side_effect=PermissionError):
            self.assertIsNone(hardware(self.sys)['ppt_pl1_spl'])

    def test_tdp_retry_does_not_scan_hwmon_or_batteries(self):
        self.device('devices/platform/asus-nb-wmi', ppt_pl1_spl=15, ppt_pl2_sppt=20, ppt_fppt=25)
        with patch.object(Path, 'glob', side_effect=AssertionError('unexpected device scan')):
            self.assertEqual(hardware(self.sys, power_only=True),
                             {'ppt_pl1_spl': '15', 'ppt_pl2_sppt': '20', 'ppt_fppt': '25'})
