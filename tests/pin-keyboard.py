"""Verify that Android Back hides the Moto keyboard and preserves each PIN page.

From Entity, build a disposable debug APK and run this script under python3.
ZIRAN_ANDROID_PACKAGE=xyz.waozi.entity.pintest ZIRAN_ANDROID_ABIS=armeabi-v7a \
ZIRAN_ANDROID_APK=$PWD/build/pin-keyboard.apk \
../../ziran/ziran/android/build.sh build $PWD/tests/pin-keyboard.tsx
"""
import fcntl
from hashlib import sha256
from pathlib import Path
import re
import subprocess
import time
import xml.etree.ElementTree as ET

PACKAGE = 'xyz.waozi.entity.pintest'
APK = Path('build/pin-keyboard.apk')
SERIAL = 'ZE2223BQZT'


def adb(*args):
    return subprocess.check_output(['adb', '-s', SERIAL, *args], text=True, timeout=100).strip()


def foreground():
    if PACKAGE + '/' not in adb('shell', 'dumpsys window windows | grep mCurrentFocus'):
        raise RuntimeError('PIN test lost focus')


def locate(xml, name):
    if '<?xml' not in xml or '</hierarchy>' not in xml:
        return None
    root = ET.fromstring(xml[xml.index('<?xml'):xml.index('</hierarchy>') + 12])
    for node in root.iter('node'):
        if node.get('resource-id') == PACKAGE + ':id/' + name:
            x, y, right, bottom = map(int, re.findall(r'-?\d+', node.get('bounds')))
            if x < right and y < bottom:
                return (x + right) // 2, (y + bottom) // 2
    return None


def field(name, tap=False):
    deadline = time.monotonic() + 25
    while time.monotonic() < deadline:
        foreground()
        point = locate(adb('exec-out', 'uiautomator', 'dump', '/dev/tty'), name)
        if point:
            foreground()
            if tap:
                adb('shell', 'input tap %d %d' % point)
            return
    raise AssertionError('Missing visible control ' + name)


def keyboard(shown):
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline:
        if 'mInputShown=' + str(shown).lower() in adb('shell', 'dumpsys input_method | grep mInputShown'):
            return
        time.sleep(.2)
    raise AssertionError(f'Expected keyboard visible={shown}')


def run():
    metadata = subprocess.check_output(['aapt', 'dump', 'badging', APK], text=True)
    if not metadata.startswith(f"package: name='{PACKAGE}' ") or 'application-debuggable' not in metadata:
        raise RuntimeError('Expected disposable PIN debug APK')
    if adb('shell', 'getprop ro.serialno') != SERIAL or adb('shell', 'pm list packages ' + PACKAGE):
        raise RuntimeError('Expected physical Moto without test package')
    if 'Success' not in adb('install', '-t', APK):
        raise RuntimeError('Install failed')
    try:
        path = adb('shell', 'pm path ' + PACKAGE).removeprefix('package:')
        with APK.open('rb') as f:
            digest = sha256()
            for chunk in iter(lambda: f.read(65536), b''):
                digest.update(chunk)
        if adb('shell', 'sha256sum ' + path).split()[0] != digest.hexdigest():
            raise RuntimeError('Installed APK differs from build')
        adb('shell', 'input keyevent KEYCODE_WAKEUP')
        for page, name in [('setup', 'entity-pin-new'), ('unlock', 'entity-pin-unlock')]:
            adb('shell', 'am force-stop ' + PACKAGE)
            adb('shell', 'am start -W -n ' + PACKAGE + '/com.ziran.app.ZxActivity')
            field('test-' + page, tap=True)
            field(name, tap=True)
            keyboard(True)
            foreground()
            adb('shell', 'input keyevent KEYCODE_BACK')
            keyboard(False)
            field(name)
            keyboard(False)
            print('PASS', page, digest.hexdigest())
    finally:
        if 'Success' not in adb('uninstall', PACKAGE) or adb('shell', 'pm list packages ' + PACKAGE):
            raise RuntimeError('PIN package cleanup failed')


if __name__ == '__main__':
    with (Path.home()/'.cache/harmony/moto.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        run()
