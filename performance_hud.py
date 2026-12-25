"""Manage the existing MangoApp HUD, without changing game launch options."""
import os
import sys
import asyncio
from mako_hud import FrameMetricsReader, format_sample
import subprocess
import tempfile
import threading
from pathlib import Path

# Display options only; no arbitrary commands or frame limit/driver changes.
GROUPS = {
    '帧率与画面': [('mako_fps','MAKO 输入 / 输出帧率'),('fps','FPS 当前帧率'),('frametime','帧时间'),('frame_timing','帧时间曲线'),('frame_count','累计帧数'),('fps_metrics','平均帧率与 1% Low'),('histogram','帧时间直方图'),('refresh_rate','屏幕刷新率'),('resolution','分辨率'),('show_fps_limit','帧率上限'),('present_mode','呈现模式'),('hdr','HDR 状态'),('fsr','Gamescope FSR 状态'),('debug','Gamescope 帧时间与延迟图')],
    'CPU': [('cpu_stats','CPU 使用率'),('cpu_temp','CPU 温度'),('cpu_power','CPU 功耗'),('cpu_mhz','CPU 频率'),('core_load','各核心负载'),('core_bars','各核心柱状图')],
    'GPU': [('gpu_stats','GPU 使用率'),('gpu_temp','GPU 温度'),('gpu_junction_temp','GPU 热点温度'),('gpu_core_clock','GPU 核心频率'),('gpu_mem_clock','显存频率'),('gpu_mem_temp','显存温度'),('gpu_power','GPU 功耗'),('gpu_power_limit','GPU 功耗上限'),('gpu_voltage','GPU 电压'),('gpu_fan','GPU 风扇'),('throttling_status','降频状态'),('throttling_status_graph','降频状态曲线'),('gpu_name','GPU 名称'),('vulkan_driver','Vulkan 驱动')],
    '内存与磁盘': [('ram','内存占用'),('vram','显存占用'),('swap','交换空间'),('procmem','进程内存'),('procmem_shared','进程共享内存'),('procmem_virt','进程虚拟内存'),('io_read','进程磁盘读取'),('io_write','进程磁盘写入')],
    '电池与风扇': [('battery','电池电量'),('battery_watt','电池功耗'),('battery_time','预计续航'),('rog_fans','ROG 双风扇转速')],
    '系统与其他': [('time','当前时间'),('duration','运行时长'),('arch','程序架构'),('engine_version','引擎 / 图形接口'),('wine','Wine / Proton'),('gamemode','GameMode 状态'),('vkbasalt','vkBasalt 状态'),('exec_name','程序名称'),('version','MangoHud 版本'),('display_server','显示服务器'),('network','网络吞吐量')],
}
OPTIONS = {key: (group, label) for group, items in GROUPS.items() for key, label in items}
# Display text per locale. Keys are the stable option keys above; GROUPS stays
# the zh_CN source so OPTIONS/PARENTS keep working unchanged.
HUD_TEXT = {
    'zh_TW': {
        'group.帧率与画面': '幀率與畫面', 'group.CPU': 'CPU', 'group.GPU': 'GPU', 'group.内存与磁盘': '記憶體與磁碟', 'group.电池与风扇': '電池與風扇', 'group.系统与其他': '系統與其他',
        'mako_fps': 'MAKO 輸入 / 輸出幀率', 'fps': 'FPS 目前幀率', 'frametime': '幀時間', 'frame_timing': '幀時間曲線', 'frame_count': '累計幀數', 'fps_metrics': '平均幀率與 1% Low', 'histogram': '幀時間直方圖', 'refresh_rate': '螢幕更新率', 'resolution': '解析度', 'show_fps_limit': '幀率上限', 'present_mode': '呈現模式', 'hdr': 'HDR 狀態', 'fsr': 'Gamescope FSR 狀態', 'debug': 'Gamescope 幀時間與延遲圖',
        'cpu_stats': 'CPU 使用率', 'cpu_temp': 'CPU 溫度', 'cpu_power': 'CPU 功耗', 'cpu_mhz': 'CPU 頻率', 'core_load': '各核心負載', 'core_bars': '各核心柱狀圖',
        'gpu_stats': 'GPU 使用率', 'gpu_temp': 'GPU 溫度', 'gpu_junction_temp': 'GPU 熱點溫度', 'gpu_core_clock': 'GPU 核心頻率', 'gpu_mem_clock': '顯存頻率', 'gpu_mem_temp': '顯存溫度', 'gpu_power': 'GPU 功耗', 'gpu_power_limit': 'GPU 功耗上限', 'gpu_voltage': 'GPU 電壓', 'gpu_fan': 'GPU 風扇', 'throttling_status': '降頻狀態', 'throttling_status_graph': '降頻狀態曲線', 'gpu_name': 'GPU 名稱', 'vulkan_driver': 'Vulkan 驅動',
        'ram': '記憶體佔用', 'vram': '顯存佔用', 'swap': '交換空間', 'procmem': '處理程序記憶體', 'procmem_shared': '處理程序共享記憶體', 'procmem_virt': '處理程序虛擬記憶體', 'io_read': '處理程序磁碟讀取', 'io_write': '處理程序磁碟寫入',
        'battery': '電池電量', 'battery_watt': '電池功耗', 'battery_time': '預計續航', 'rog_fans': 'ROG 雙風扇轉速',
        'time': '目前時間', 'duration': '執行時長', 'arch': '程式架構', 'engine_version': '引擎 / 圖形介面', 'wine': 'Wine / Proton', 'gamemode': 'GameMode 狀態', 'vkbasalt': 'vkBasalt 狀態', 'exec_name': '程式名稱', 'version': 'MangoHud 版本', 'display_server': '顯示伺服器', 'network': '網路吞吐量',
        'notice': '部分指標需要硬體或遊戲支援。溫度、功耗等會聯動開啟對應 CPU/GPU 行；關閉該行會關閉其附屬項。MAKO 輸入 / 輸出幀率需要已部署遙測的 MAKO 引擎開發版並隨遊戲啟動：INPUT 是遊戲提交給 MAKO 的幀（可能已含遊戲內部插幀），OUT 是 MAKO 向下成功提交的幀，均非螢幕實際更新率；無遙測檔案、非前台遊戲、睡眠喚醒或剛啟動未累積差分時顯示 N/A 或 --，屬正常現象。',
        'invalid_option': '監控選項無效', 'invalid_switch': '監控開關無效', 'reload_failed': '監控重載失敗，已恢復配置：', 'no_config': '找不到目前 MangoApp 配置，尚未修改任何設定',
    },
    'en': {
        'group.帧率与画面': 'Frame & picture', 'group.CPU': 'CPU', 'group.GPU': 'GPU', 'group.内存与磁盘': 'Memory & disk', 'group.电池与风扇': 'Battery & fans', 'group.系统与其他': 'System & other',
        'mako_fps': 'MAKO in / out frame rate', 'fps': 'FPS (current)', 'frametime': 'Frame time', 'frame_timing': 'Frame timing graph', 'frame_count': 'Frame count', 'fps_metrics': 'Average FPS & 1% low', 'histogram': 'Frame time histogram', 'refresh_rate': 'Display refresh rate', 'resolution': 'Resolution', 'show_fps_limit': 'FPS limit', 'present_mode': 'Present mode', 'hdr': 'HDR status', 'fsr': 'Gamescope FSR status', 'debug': 'Gamescope frame time & latency graph',
        'cpu_stats': 'CPU usage', 'cpu_temp': 'CPU temperature', 'cpu_power': 'CPU power', 'cpu_mhz': 'CPU frequency', 'core_load': 'Per-core load', 'core_bars': 'Per-core bars',
        'gpu_stats': 'GPU usage', 'gpu_temp': 'GPU temperature', 'gpu_junction_temp': 'GPU hotspot temperature', 'gpu_core_clock': 'GPU core clock', 'gpu_mem_clock': 'VRAM clock', 'gpu_mem_temp': 'VRAM temperature', 'gpu_power': 'GPU power', 'gpu_power_limit': 'GPU power limit', 'gpu_voltage': 'GPU voltage', 'gpu_fan': 'GPU fan', 'throttling_status': 'Throttling status', 'throttling_status_graph': 'Throttling graph', 'gpu_name': 'GPU name', 'vulkan_driver': 'Vulkan driver',
        'ram': 'RAM usage', 'vram': 'VRAM usage', 'swap': 'Swap', 'procmem': 'Process memory', 'procmem_shared': 'Process shared memory', 'procmem_virt': 'Process virtual memory', 'io_read': 'Process disk read', 'io_write': 'Process disk write',
        'battery': 'Battery level', 'battery_watt': 'Battery power', 'battery_time': 'Estimated battery time', 'rog_fans': 'ROG dual fan speed',
        'time': 'Time', 'duration': 'Session duration', 'arch': 'Binary architecture', 'engine_version': 'Engine / graphics API', 'wine': 'Wine / Proton', 'gamemode': 'GameMode status', 'vkbasalt': 'vkBasalt status', 'exec_name': 'Executable name', 'version': 'MangoHud version', 'display_server': 'Display server', 'network': 'Network throughput',
        'notice': 'Some metrics need hardware or game support. Temperature and power switches also enable their parent CPU/GPU row; turning that row off disables its children. MAKO in / out frame rate needs a MAKO engine development build with telemetry deployed and started with the game: INPUT is frames the game submits to MAKO (possibly already including in-game frame generation), OUT is frames MAKO successfully presents downstream — neither is the real display refresh rate. N/A or -- is normal when there is no telemetry file, the game is not in the foreground, after sleep/wake, or right after start before a delta accumulates.',
        'invalid_option': 'Invalid HUD option', 'invalid_switch': 'Invalid HUD switch', 'reload_failed': 'HUD reload failed, config restored: ', 'no_config': 'Current MangoApp config not found; nothing was changed',
    },
}
DEFAULT_LANG = 'zh_CN'
NOTICE_ZH = '部分指标需要硬件或游戏支持。温度、功耗等会联动开启对应 CPU/GPU 行；关闭该行会关闭其附属项。MAKO 输入 / 输出帧率需要已部署遥测的 MAKO 引擎开发版并随游戏启动：INPUT 是游戏提交给 MAKO 的帧（可能已含游戏内部插帧），OUT 是 MAKO 向下成功提交的帧，均非屏幕实际刷新率；无遥测文件、非前台游戏、睡眠唤醒或刚启动未积累差分时显示 N/A 或 --，属正常现象。'


def hud_lang(locale):
    """Map an hhd.settings.language value onto a HUD_TEXT table name."""
    text = str(locale or '').strip().lower().replace('_', '-')
    if text.startswith(('zh-tw', 'zh-hk', 'zh-hant', 'zh-mo')):
        return 'zh_TW'
    if text.startswith('zh'):
        return 'zh_CN'
    if text == '':
        return DEFAULT_LANG
    return 'en'


def hud_text(lang, key):
    """Localized HUD string: zh_CN comes from the existing GROUPS/zh literals."""
    if lang != DEFAULT_LANG:
        return HUD_TEXT[lang].get(key, key)
    return {'notice': NOTICE_ZH, 'invalid_option': '监控选项无效', 'invalid_switch': '监控开关无效',
            'reload_failed': '监控重载失败，已恢复配置：', 'no_config': '未找到当前 MangoApp 配置，尚未修改任何设置'}.get(key, key)


def localized_groups(lang):
    if lang == DEFAULT_LANG:
        return [{'title': group, 'items': [{'key': key, 'label': label} for key, label in items]} for group, items in GROUPS.items()]
    table = HUD_TEXT[lang]
    return [{'title': table.get('group.' + group, group), 'items': [{'key': key, 'label': table.get(key, label)} for key, label in items]} for group, items in GROUPS.items()]


FANS = 'exec=/home/deck/.local/bin/rog-hud-fans'
SPECIAL = {'fps_metrics': 'fps_metrics=avg,0.01', 'network': 'network', 'rog_fans': FANS}
LEGACY_MAKO = ['exec=/usr/bin/python3 /home/deck/homebrew/plugins/hhd-decky/mako_hud.py ' + arg for arg in ('base', 'output')]
FPS_TEXT = Path('/home/deck/.cache/hhd-mako-hud/fps.txt')
MAKO_EXEC = {'mako_fps': 'exec=cat /home/deck/.cache/hhd-mako-hud/fps.txt'}
_EXEC_OPTIONS = {'rog_fans': FANS, **MAKO_EXEC}
_EXEC_KEYS = {command: key for key, command in _EXEC_OPTIONS.items()}
_EXEC_KEYS.update(dict.fromkeys(LEGACY_MAKO, 'mako_fps'))
PARENTS = {
    **dict.fromkeys(('cpu_temp', 'cpu_power', 'cpu_mhz'), 'cpu_stats'),
    **dict.fromkeys(('gpu_temp', 'gpu_junction_temp', 'gpu_core_clock', 'gpu_power', 'gpu_voltage', 'gpu_fan'), 'gpu_stats'),
    **dict.fromkeys(('gpu_mem_clock', 'gpu_mem_temp'), 'vram'),
    **dict.fromkeys(('battery_watt', 'battery_time'), 'battery'),
    **dict.fromkeys(('procmem_shared', 'procmem_virt'), 'procmem'),
    'core_bars': 'core_load', 'frametime': 'fps', 'histogram': 'frame_timing',
    'throttling_status_graph': 'frame_timing', 'gpu_power_limit': 'gpu_power',
}
DISPLAY_ROWS = set('fps frame_timing core_load cpu_stats gpu_stats ram vram procmem io_read io_write arch wine gamemode vkbasalt engine_version vulkan_driver resolution show_fps_limit gpu_name battery fsr debug frame_count throttling_status exec_name duration fps_metrics hdr refresh_rate present_mode network display_server time version'.split())


def split_line(line):
    if line.strip().startswith('# hhd-disabled:'):
        return line.strip().split(':', 1)[1], '0'
    parts = line.strip().split('=', 1)
    return parts[0], parts[1].strip() if len(parts) > 1 else '1'


def _exec_key(line):
    # Ignore spacing around the assignment, but match the entire command.
    # User commands can share a prefix with ours and must stay untouched.
    key, _, command = line.partition('=')
    if key.strip() == 'exec':
        return _EXEC_KEYS.get('exec=' + command.strip())


class PerformanceHUD:
    def __init__(self, config=None, reload=None):
        self.path = Path(config or '/home/deck/.config/MangoHud/output-hud.conf')
        self.reload = reload or self._reload
        self.lock = threading.Lock()
        self._publish_lock = threading.Lock()
        self._sampler = None
        self._published = None

    @staticmethod
    def _stamp(info):
        return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns

    def _publish(self, value):
        text = format_sample(value) + '\n'
        # The overlay runs "cat" on its own schedule. Avoid a file replacement
        # every second when idle, but recreate a deleted or edited cache file.
        if self._published and self._published[0] == text:
            try:
                if self._stamp(FPS_TEXT.lstat()) == self._published[1]:
                    return
            except FileNotFoundError:
                pass
        FPS_TEXT.parent.mkdir(parents=True, exist_ok=True)
        fd, temporary = tempfile.mkstemp(dir=FPS_TEXT.parent, prefix='.fps-')
        try:
            with os.fdopen(fd, 'w', encoding='utf-8') as stream:
                stream.write(text)
                # MangoApp runs as the desktop user, Decky as root.
                if hasattr(os, 'fchmod'):
                    os.fchmod(stream.fileno(), 0o644)
            stamp = self._stamp(os.stat(temporary))
            os.replace(temporary, FPS_TEXT)
            self._published = (text, stamp)
        finally:
            Path(temporary).unlink(missing_ok=True)

    def stop_sampling(self, owner=None):
        # Cancelling to_thread cannot stop an outstanding read. Retire its
        # publication rights before returning control to the loader.
        with self._publish_lock:
            if self._sampler is None or (owner is not None and self._sampler is not owner):
                return
            self._sampler = None
            try:
                self._publish(None)
            except OSError:
                pass

    async def sample_loop(self):
        reader = FrameMetricsReader(Path('/home/deck/.config/mako-render/runtime-state'))
        owner = object()
        with self._publish_lock:
            self._sampler = owner

        def sample():
            try:
                value = reader.read()
            except Exception:
                # A failed read must not leave the previous rate on screen;
                # drop differentials so the next good read warms up cleanly.
                value = None
                reader.reset()
            with self._publish_lock:
                if self._sampler is owner:
                    self._publish(value)
        try:
            while self._sampler is owner:
                try:
                    await asyncio.to_thread(sample)
                except OSError:
                    pass
                except Exception as error:
                    # One malformed context must never end the sampler; the
                    # reader is expected to be total, so leave a trace instead.
                    print(f'mako hud sampler error: {error!r}', file=sys.stderr)
                await asyncio.sleep(1)
        finally:
            self.stop_sampling(owner)

    @staticmethod
    def _reload():
        # MangoApp uses a SysV control queue shared with Gamescope.
        subprocess.run(['/usr/bin/mangohudctl', 'set', 'reload_config', '1'],
                       check=True, timeout=3, capture_output=True, cwd='/home/deck')

    def _read(self, lang):
        if not self.path.is_file():
            raise ValueError(hud_text(lang, 'no_config'))
        return self.path.read_bytes()

    @staticmethod
    def _replace(path, content, metadata):
        # Decky runs as root. Keep MangoApp's user able to read and edit the
        # replacement, and never expose a partially written config on rollback.
        fd, name = tempfile.mkstemp(dir=path.parent, prefix=path.name + '.')
        try:
            with os.fdopen(fd, 'wb') as stream:
                stream.write(content)
                if hasattr(os, 'fchown') and os.geteuid() == 0:
                    os.fchown(fd, metadata.st_uid, metadata.st_gid)
                if hasattr(os, 'fchmod'):
                    os.fchmod(fd, metadata.st_mode & 0o777)
            os.replace(name, path)
        finally:
            Path(name).unlink(missing_ok=True)

    def status(self, lang=DEFAULT_LANG):
        lines = self._read(lang).decode('utf-8').splitlines()
        values = dict(split_line(line) for line in lines if line.strip() and not line.lstrip().startswith('#'))
        selected = {key: values.get(key, '0') not in ('0', 'false') for key in OPTIONS}
        active_exec = {_exec_key(line) for line in lines}
        selected.update({key: key in active_exec for key in _EXEC_OPTIONS})
        for _ in range(3):
            for child, parent in PARENTS.items():
                selected[child] = selected[child] and selected[parent]
        return {'ok': True, 'enabled': values.get('no_display', '0') in ('0', 'false'),
                'selected': selected,
                'lang': lang,
                'groups': localized_groups(lang),
                'notice': hud_text(lang, 'notice')}

    def update(self, changes=None, enabled=None, lang=DEFAULT_LANG):
        if changes is not None and (not isinstance(changes, dict) or any(k not in OPTIONS or type(v) is not bool for k, v in changes.items())):
            raise ValueError(hud_text(lang, 'invalid_option'))
        if enabled is not None and type(enabled) is not bool:
            raise ValueError(hud_text(lang, 'invalid_switch'))
        with self.lock:
            original = self._read(lang)
            metadata = self.path.stat()
            lines = original.decode('utf-8').splitlines()
            edits = dict(changes or {})
            edits.setdefault('mako_fps', any(_exec_key(line) == 'mako_fps' for line in lines))

            # MangoHud renders several subfields inside a parent row. Keep
            # switches honest instead of accepting an enabled but invisible item.
            for _ in range(3):
                for child, parent in PARENTS.items():
                    if edits.get(parent) is False and child not in edits:
                        edits[child] = False
                    if edits.get(child) is True:
                        edits[parent] = True
            replacements = {key: (SPECIAL.get(key, key) if value else key + '=0')
                            for key, value in edits.items() if key not in _EXEC_OPTIONS}
            # In custom layout every named display row gets a separator even
            # when disabled. Preserve its order as a comment, not a live row.
            for key in DISPLAY_ROWS:
                if key in edits and not edits[key]:
                    replacements[key] = '# hhd-disabled:' + key
            # Migrate rows written by earlier versions on every update.
            for line in lines:
                key, value = split_line(line)
                if key in DISPLAY_ROWS and value in ('0', 'false') and key not in replacements:
                    replacements[key] = '# hhd-disabled:' + key
            if enabled is not None:
                replacements['no_display'] = 'no_display=' + ('0' if enabled else '1')
            # Preserve fonts, colours, layout and unrelated custom exec entries.
            updated, seen = [], set()
            for line in lines:
                key = split_line(line)[0]
                custom = _exec_key(line)
                if custom in edits:
                    if edits[custom] and custom not in seen:
                        updated.append(_EXEC_OPTIONS[custom])
                    seen.add(custom)
                    continue
                if key in replacements:
                    if key not in seen:
                        updated.append(replacements[key])
                    seen.add(key)
                else:
                    updated.append(line)
            updated.extend(value for key, value in replacements.items() if key not in seen)
            for key, command in _EXEC_OPTIONS.items():
                if edits.get(key) and key not in seen:
                    updated.append(command)
            # Keep the FPS block first, immediately followed by its graph.
            front = []
            for key in ('fps',):
                match = next((line for line in updated if split_line(line)[0] == key), None)
                if match:
                    front.append(match)
            front.extend(line for line in updated if split_line(line)[0] == 'frame_timing')
            front.extend(line for line in updated if line in MAKO_EXEC.values())
            updated = front + [line for line in updated if line not in front]
            style = {'fps_text': 'FPS', 'engine_color': 'FF4040', 'fps_color_change': '0', 'fps_color': 'FF4040,FF4040,FF4040', 'fps_value': '0,1', 'hide_fps_superscript': '1'}
            updated = [line for line in updated if split_line(line)[0] not in style]
            updated.extend(key + '=' + value for key, value in style.items())
            lines = updated
            backup = self.path.with_name(self.path.name + '.before-hhd-manager')
            if not backup.exists():
                self._replace(backup, original, metadata)
            self._replace(self.path, ('\n'.join(lines) + '\n').encode('utf-8'), metadata)
            try:
                self.reload()
            except Exception as error:
                self._replace(self.path, original, metadata)
                try:
                    self.reload()
                except Exception:
                    pass
                raise ValueError(hud_text(lang, 'reload_failed') + str(error)) from error
            return self.status(lang)
