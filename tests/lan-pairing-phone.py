#!/usr/bin/env python3
r"""A phone and this computer pair over the real Wi-Fi, without a node.

Build and run from Entity with synthetic accounts only. The driver passes the
QR payload through private files and removes its debug package afterwards.

../../ziran/ziran/ziran build tests/lan-pairing-device.ts --sdk-from . --target native -o build/lan-pairing-device
ZIRAN_ANDROID_PACKAGE=xyz.waozi.entity.lantest ZIRAN_ANDROID_ABIS=armeabi-v7a \
  ZIRAN_ANDROID_APK=$PWD/build/lan-pairing-phone.apk \
  ../../ziran/ziran/android/build.sh build $PWD/tests/lan-pairing-phone.tsx
flock -w 600 ~/.cache/harmony/moto.lock python3 -B tests/lan-pairing-phone.py \
  ZE2223BQZT build/lan-pairing-phone.apk
"""
import importlib
import ipaddress
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time

computer = importlib.import_module("lan-pairing")
state = computer.state
PACKAGE = "xyz.waozi.entity.lantest"
SERIAL, APK = sys.argv[1:3]
ADB = ["adb", "-s", SERIAL]


def shell(command, **options):
    return subprocess.run([*ADB, "shell", command], check=True, capture_output=True,
                          text=True, timeout=40, **options).stdout


class Phone(computer.Device):
    def __init__(self, files):
        self.files = files

    def start(self, mode, **control):
        shell(f"am force-stop {PACKAGE}")
        shell(f"run-as {PACKAGE} sh -c 'cd {self.files} && rm -f result.json && cat > control.json'",
              input=json.dumps(dict(mode=mode, **control)))
        self.views, self.done = [], False
        shell(f"am start -n {PACKAGE}/com.ziran.app.ZxActivity")

    def wait(self, wanted, seconds=20):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            result = shell(f"run-as {PACKAGE} sh -c 'cd {self.files} && "
                           "if test -f result.json; then cat result.json; fi'")
            if result:
                snapshot = json.loads(result)
                self.views = [json.loads(line) for line in snapshot["views"]]
                self.done = snapshot["over"]
                for view in self.views:
                    if wanted(view):
                        return time.monotonic(), view
                if self.done:
                    break
            time.sleep(0.1)
        raise AssertionError([(v.get("state"), v.get("error")) for v in self.views])

    def finish(self, seconds=25):
        self.wait(lambda _: self.done, seconds)
        return self.views[-1]


def main():
    if SERIAL != "ZE2223BQZT" or shell("getprop ro.serialno").strip() != SERIAL:
        raise SystemExit("physical Moto required")
    metadata = subprocess.check_output(["aapt", "dump", "badging", APK], text=True)
    if not metadata.startswith(f"package: name='{PACKAGE}' "):
        raise SystemExit("wrong APK")
    match = re.search(r"inet (\S+)", shell("ip -4 addr show wlan0"))
    if not match:
        raise SystemExit("Moto Wi-Fi disconnected")
    wifi = ipaddress.ip_interface(match[1])
    route = subprocess.check_output(["ip", "-j", "route", "get", str(wifi.ip)], text=True)
    host = ipaddress.ip_address(json.loads(route)[0]["prefsrc"])
    if host not in wifi.network or not any(wifi.network.subnet_of(ipaddress.ip_network(net))
                                           for net in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")):
        raise SystemExit("shared private Wi-Fi required")
    if shell(f"pm list packages {PACKAGE}").strip():
        raise SystemExit(f"{PACKAGE} is installed already; it stays as it is")
    try:
        subprocess.run([*ADB, "install", "-t", APK], check=True, capture_output=True, timeout=100)
        shell("input keyevent KEYCODE_WAKEUP")
        phone = Phone("files/ziran/lan-pairing-test")
        shell(f"run-as {PACKAGE} mkdir -p {phone.files}")
        with tempfile.TemporaryDirectory(prefix="entity-lan-") as folder:
            for phone_shows in (True, False):
                for phone_sends in (True, False):
                    desk = computer.Device(Path(folder), f"{phone_shows}-{phone_sends}", [])
                    try:
                        shell(f"am force-stop {PACKAGE}; run-as {PACKAGE} sh -c 'rm -f {phone.files}/*'")
                        source, target = (phone, desk) if phone_sends else (desk, phone)
                        shows, scans = (phone, desk) if phone_shows else (desk, phone)
                        account = source.ask("create")["account"]
                        address = str(wifi.ip if phone_shows else host)
                        shows.start("show", address=address, answer="confirm", seconds=25)
                        _, view = shows.wait(lambda view: view.get("code"))
                        if view["address"] != address or not view["code"].rsplit(":", 1)[0].endswith(":http://" + address):
                            raise AssertionError("unexpected LAN endpoint")
                        scans.start("scan", answer="confirm", code=view["code"], seconds=25)
                        _, first = source.wait(state("confirmation-ready"))
                        _, second = target.wait(state("received"))
                        assert len(first["comparison"]) == 6 and first["comparison"] == second["comparison"]
                        for last in (source.finish(), target.finish()):
                            assert (last["state"], last["open"], last["account"]) == ("completed", False, account), last["state"]
                        assert target.ask("read") == {"account": account, "local": True}
                        print(f"PASS phone {'shows' if phone_shows else 'scans'} and "
                              f"{'sends' if phone_sends else 'receives'} over {address}", flush=True)
                    finally:
                        if desk.process and desk.process.poll() is None:
                            desk.process.kill()
                            desk.process.wait()
    finally:
        if shell(f"pm list packages {PACKAGE}").strip():
            subprocess.run([*ADB, "uninstall", PACKAGE], check=True, capture_output=True, timeout=60)
        assert not shell(f"pm list packages {PACKAGE}").strip()


main()
