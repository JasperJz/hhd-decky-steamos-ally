"""Release cached HHD 4.1.12 uinput keys after disconnect (LGPL-2.1-or-later)."""
from pathlib import Path
import argparse
import importlib.metadata
import importlib.util
import os
import shutil
import tempfile

OLD = '''    def close(self, exit: bool, in_cache: bool = False) -> bool:
        if not in_cache and self.cache:
            if self.motions_device:
'''
NEW = '''    def close(self, exit: bool, in_cache: bool = False) -> bool:
        if not in_cache and self.cache:
            # Local SteamOS input-cache fix: a disconnect can lose key-up events.
            # Keep the virtual node, but never preserve a held chord across reconnect.
            if self.dev:
                for keycode in self.capabilities.get(B("EV_KEY"), ()):
                    self.dev.write(B("EV_KEY"), keycode, 0)
                self.dev.syn()
            if self.motions_device:
'''
MARKER = '# Local SteamOS input-cache fix:'
BACKUP = Path('/var/lib/hhd-trial/input-cache-uinput-original.py')


def patch_source(text):
    if MARKER in text:
        if text.count(NEW) != 1:
            raise RuntimeError('Input-cache patch differs; refusing to overwrite')
        return text
    if text.count(OLD) != 1:
        raise RuntimeError('Unsupported HHD uinput layout; source was not changed')
    patched = text.replace(OLD, NEW, 1)
    compile(patched, '<HHD uinput>', 'exec')
    return patched


def install(check=False):
    if importlib.metadata.version('hhd') != '4.1.12':
        raise RuntimeError('Only HHD 4.1.12 is supported')
    source = Path(importlib.util.find_spec('hhd.controller.virtual.uinput').origin)
    text = source.read_text()
    patched = patch_source(text)
    if check:
        print('Input-cache source supported; patch ' + ('installed' if patched == text else 'not installed'))
        return
    if os.geteuid() != 0:
        raise RuntimeError('Run with sudo and the HHD venv Python')
    if patched == text:
        print('Input-cache fix already installed')
        return
    BACKUP.parent.mkdir(parents=True, exist_ok=True)
    if not BACKUP.exists():
        shutil.copy2(source, BACKUP)
    elif BACKUP.read_text() != text:
        raise RuntimeError('Backup differs from current source; refusing to overwrite')
    original = source.stat()
    fd, temporary = tempfile.mkstemp(prefix='.input-cache-', dir=source.parent)
    try:
        with os.fdopen(fd, 'w') as output:
            output.write(patched)
            output.flush()
            os.fsync(output.fileno())
        os.chmod(temporary, original.st_mode)
        os.chown(temporary, original.st_uid, original.st_gid)
        os.replace(temporary, source)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    print('Installed input-cache fix; restart hhd-power to load it. Backup: ' + str(BACKUP))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    install(check=parser.parse_args().check)
