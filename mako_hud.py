"""MAKO-owned input/output counters. The system FPS display remains independent."""
import heapq
import json
import os
import re
import stat
import struct
import subprocess
import time
from pathlib import Path

MAGIC = 0x315350464F4B414D
RECORD = struct.Struct('<12Q')
# MAKO writes decimal PIDs. Zero is the unknown-focus sentinel, never a game.
IDENTITY = re.compile(r'([1-9]\d*)-(\d+)-frame-generation-(\d+)\.json\.frames$', re.ASCII)
MAX_AGE_NS = 4_000_000_000
# The sample clock is taken before the xprop focus query and the counter read;
# a live writer legitimately lands slightly after that mark.
SKEW_NS = 2_000_000_000
# Hardening flags for opening untrusted directory entries; absent on some
# non-target platforms, where the tests run with them degraded to 0.
_NOFOLLOW = getattr(os, 'O_NOFOLLOW', 0)
_NONBLOCK = getattr(os, 'O_NONBLOCK', 0)
_CLOEXEC = getattr(os, 'O_CLOEXEC', 0)
# Windows text mode treats 0x1A inside a binary frame record as EOF.
_READ_FLAGS = os.O_RDONLY | _NOFOLLOW | _NONBLOCK | _CLOEXEC | getattr(os, 'O_BINARY', 0)


def _held_lock(path):
    # Same liveness owner as MAKO runtime status, also valid across PID namespaces.
    # O_NONBLOCK so a FIFO planted in the user-writable directory cannot park
    # the sampler on open(); it is a no-op for regular files.
    import fcntl
    descriptor = os.open(path, _READ_FLAGS)
    try:
        if not stat.S_ISREG(os.fstat(descriptor).st_mode):
            return False
        try:
            fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return True
        fcntl.flock(descriptor, fcntl.LOCK_UN)
        return False
    finally:
        os.close(descriptor)


def _frame_entries(root):
    for path in root.glob('*-frame-generation-*.json.frames'):
        match = IDENTITY.fullmatch(path.name)
        if match:
            yield path, match.groups()


def _snapshot(path):
    descriptor = os.open(path, _READ_FLAGS)
    try:
        info = os.fstat(descriptor)
        if not stat.S_ISREG(info.st_mode) or info.st_size != RECORD.size:
            return None
        for _ in range(3):
            os.lseek(descriptor, 0, os.SEEK_SET)
            raw = os.read(descriptor, RECORD.size)
            if len(raw) != RECORD.size:
                return None
            fields = RECORD.unpack(raw)
            os.lseek(descriptor, 16, os.SEEK_SET)
            ending = os.read(descriptor, 8)
            if len(ending) == 8 and fields[2] % 2 == 0 and fields[2] == struct.unpack('<Q', ending)[0]:
                return fields
    finally:
        os.close(descriptor)
    return None


def _sidecar_area(path):
    # Prefer the game's primary surface over small helper windows. The status
    # sidecar lives in a deck-writable directory while the plugin runs as
    # root: never follow links, never read unbounded, never trust the shape.
    try:
        descriptor = os.open(str(path)[:-7], _READ_FLAGS)
        try:
            info = os.fstat(descriptor)
            if not stat.S_ISREG(info.st_mode) or info.st_size > 1_000_000:
                return 0
            state = json.loads(os.read(descriptor, info.st_size))
        finally:
            os.close(descriptor)
        if not isinstance(state, dict):
            return 0
        extents = state.get('spatial_scaling')
        if not isinstance(extents, dict):
            return 0
        width, height = extents.get('source_width'), extents.get('source_height')
        # JSON booleans are also Python ints. Two negative dimensions would
        # otherwise give a bogus positive area and win surface selection.
        if not all(type(n) is int and n > 0 for n in (width, height)):
            return 0
        return width * height
    except (OSError, ValueError, TypeError, RecursionError):
        return 0


def _focused_pid():
    # Gamescope publishes (window, app ID, host PID) triples. One bounded
    # query per sample prevents a background MAKO game leaking into another HUD.
    command = ['xprop', '-display', ':0', '-root',
        'GAMESCOPE_FOCUSED_WINDOW', 'GAMESCOPE_FOCUSABLE_WINDOWS']
    attempts = [command]
    try:
        import pwd
        user = pwd.getpwnam('deck')
        # setpriv switches to the session user without a PAM session; a
        # per-second runuser floods the journal with session open/close.
        attempts.append(['setpriv', f'--reuid={user.pw_uid}', f'--regid={user.pw_gid}',
            '--init-groups', '--', *command])
    except (ImportError, KeyError):
        pass
    attempts.append(['runuser', '-u', 'deck', '--', *command])
    try:
        result = None
        for attempt in attempts:
            try:
                result = subprocess.run(attempt, capture_output=True, text=True,
                    timeout=0.3, check=True)
                break
            except (subprocess.CalledProcessError, OSError):
                # The X server refused this identity or the helper is absent.
                result = None
        if result is None:
            return 0
        properties = {}
        for line in result.stdout.splitlines():
            if '=' in line:
                key, value = line.split('=', 1)
                properties[key.split('(')[0].strip()] = [int(x, 0) for x in
                    re.findall(r'0x[0-9a-fA-F]+|[0-9]+', value)]
        window = properties.get('GAMESCOPE_FOCUSED_WINDOW', [0])[0]
        if not window:
            return 0
        windows = properties.get('GAMESCOPE_FOCUSABLE_WINDOWS', [])
        for index in range(0, len(windows) - 2, 3):
            if windows[index] == window:
                return windows[index + 2]
    except (OSError, ValueError, IndexError, subprocess.SubprocessError):
        pass
    return 0


class FrameMetricsReader:
    def __init__(self, root=None, live=None, clock=None, focus=None, wall_clock=None):
        config = Path(os.environ.get('XDG_CONFIG_HOME', str(Path.home() / '.config')))
        self.root = Path(root) if root is not None else config / 'mako-render/runtime-state'
        self.live = live or _held_lock
        self.clock = clock or time.monotonic_ns
        self.focus = focus or _focused_pid
        self.wall_clock = wall_clock or time.time_ns
        self.last_clock = None
        self.previous = {}
        self.samples = {}

    def reset(self):
        # Drop differentials after a failed read so a later read warms up
        # from a clean baseline instead of mixing pre-error history.
        self.last_clock = None
        self.previous.clear()
        self.samples.clear()

    def read(self):
        now = self.clock()
        wall = self.wall_clock()
        if self.last_clock:
            previous_mono, previous_wall = self.last_clock
            # CLOCK_MONOTONIC pauses during suspend; discard pre-sleep rates.
            if wall - previous_wall - (now - previous_mono) > 1_000_000_000:
                self.previous.clear()
                self.samples.clear()
        self.last_clock = (now, wall)
        # Ignore malformed names before the 64-file budget. Keep a bounded
        # selection instead of sorting the entire runtime directory.
        entries = heapq.nsmallest(64, _frame_entries(self.root))
        # Filter to live owners before touching focus: dead-owner leftovers
        # must not spawn an xprop (or a privilege helper) every second.
        candidates = []
        for path, groups in entries:
            try:
                identity = tuple(map(int, groups))
                fields = _snapshot(path)
                if not fields or fields[:2] != (MAGIC, 1):
                    continue
                if fields[3:6] != identity or not self.live(Path(str(path)[:-7] + '.lock')):
                    continue
                candidates.append((identity, path, fields))
            except (OSError, ValueError, TypeError):
                continue
        if not candidates:
            self.previous.clear()
            self.samples.clear()
            return {'status': 'unavailable'}
        focused_pid = self.focus()
        current = {}
        available = []
        live_context = False
        for identity, path, fields in candidates:
            try:
                if identity[0] != focused_pid:
                    continue
                live_context = True
                if not -SKEW_NS <= now - fields[6] <= MAX_AGE_NS:
                    continue
                current[identity] = fields
                old = self.previous.get(identity)
                # A delayed poll must not average a long pause into the
                # reported rate. Both ends of the interval must be fresh.
                if old and now - old[6] <= MAX_AGE_NS and fields[6] > old[6]:
                    elapsed = (fields[6] - old[6]) / 1_000_000_000
                    delta = [fields[n] - old[n] for n in (7, 8, 9)]
                    if min(delta) < 0:
                        # Counter regression invalidates the cached rate no
                        # matter how small the window since the last read is.
                        self.samples.pop(identity, None)
                    elif elapsed >= 0.25 and delta[0] > 0:
                        values = [n / elapsed for n in delta]
                        if max(values) < 10000 and delta[1] <= delta[2]:
                            self.samples[identity] = {'status': 'measured', 'base': values[0],
                                'generated': values[1], 'output': values[2], 'timestamp': fields[6],
                                'pid': identity[0], 'context': identity[2], 'area': _sidecar_area(path)}
                        else:
                            # Impossible ratios: the cached rate no longer holds.
                            self.samples.pop(identity, None)
                    elif elapsed >= 0.25:
                        # Input stalled; warm up again instead of echoing the
                        # pre-stall rate for up to 4 s.
                        self.samples.pop(identity, None)
                elif old:
                    # Expired baseline or stalled/rewound writer clock.
                    self.samples.pop(identity, None)
                sample = self.samples.get(identity)
                if sample and -SKEW_NS <= now - sample['timestamp'] <= MAX_AGE_NS:
                    available.append(sample)
            except (OSError, ValueError, TypeError):
                continue
        self.previous = current
        self.samples = {key: value for key, value in self.samples.items() if key in current}
        if available:
            # Never combine counters from different processes or swapchains.
            return max(available, key=lambda value: (value['area'], value['base']))
        return {'status': 'waiting' if live_context else 'unavailable'}


def format_sample(sample):
    if sample and sample.get('status') == 'measured':
        return f"INPUT {sample['base']:.0f} -> OUT {sample['output']:.0f}"
    return 'INPUT --' if sample and sample.get('status') == 'waiting' else 'INPUT N/A'
