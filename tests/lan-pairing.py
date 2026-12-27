#!/usr/bin/env python3
"""Two real Entity devices pair over a private cable. There is no node, no other
network and no user data: both ends are network namespaces of this test."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import tempfile
import threading
import time

PROJECT = Path(__file__).resolve().parents[1]
BINARY = PROJECT / "build/lan-pairing-device"
REFUSE = PROJECT.parents[1] / "ziran/ziran/tools/refuse-user-data"
SHOWS, SCANS = "192.168.50.5", "192.168.50.9"
# A connection through a proxy cannot work here, so any use of these fails.
PROXY = "http://192.168.50.77:3128"


def ip(command, *prefix):
    subprocess.run([*prefix, "ip", *command.split()], check=True)


class Device:
    """One device with its own storage, at one end of the cable."""

    def __init__(self, root, name, enter):
        self.data = root / name
        self.enter = enter
        self.process = None
        self.files = self.data / "ziran/lan-pairing-test"
        self.files.mkdir(parents=True)

    def start(self, mode, **control):
        (self.files / "control.json").write_text(json.dumps(dict(mode=mode, **control)))
        env = {key: value for key, value in os.environ.items() if key not in
               ("DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS")
               and not key.lower().endswith("_proxy")}
        env.update(HOME=str(self.data), XDG_DATA_HOME=str(self.data),
                   XDG_CONFIG_HOME=str(self.data / "config"), HARMONY_DESKTOP_RECOVERY="0",
                   http_proxy=PROXY, https_proxy=PROXY, ws_proxy=PROXY, all_proxy=PROXY)
        self.views = []
        self.process = subprocess.Popen([*self.enter, "stdbuf", "-oL", str(REFUSE), str(BINARY)], env=env,
                                        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        self.reader = threading.Thread(target=self.read, daemon=True)
        self.reader.start()

    def read(self):
        for line in self.process.stdout:
            self.views.append((time.monotonic(), json.loads(line)))

    def wait(self, wanted, seconds=12):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            for when, view in list(self.views):
                if wanted(view):
                    return when, view
            if not self.reader.is_alive():
                break
            time.sleep(0.02)
        raise AssertionError([(v.get("state"), v.get("error")) for _, v in self.views[-3:]])

    def finish(self, seconds=25):
        errors = self.process.stderr.read()
        assert self.process.wait(seconds) == 0, errors[-2000:]
        self.reader.join()
        return self.views[-1][1]

    def ask(self, mode):
        self.start(mode)
        return self.finish()


def state(name):
    return lambda view: view.get("state") == name


def raw(port, request):
    """What a device without the code gets, read to the end."""
    with socket.create_connection((SHOWS, port), 5) as client:
        client.settimeout(8)
        client.sendall(request.replace("HOST", f"{SHOWS}:{port}").encode())
        reply = b""
        try:
            while part := client.recv(4096):
                reply += part
                if reply.startswith(b"HTTP/1.1 101") and reply.endswith(b"\r\n\r\n"):
                    text = json.dumps({"n": 1, "action": "get", "body": json.dumps(
                        {"id": "0" * 32, "slot": "response"})}).encode()
                    client.sendall(bytes([0x81, 0x80 | len(text), 0, 0, 0, 0]) + text)
        except ConnectionError:
            pass
    return reply


def main():
    if len(sys.argv) == 1:
        original = os.readlink("/proc/self/ns/net")
        sys.exit(subprocess.run(["unshare", "-rn", sys.executable, "-B", __file__, original]).returncode)
    assert os.readlink("/proc/self/ns/net") != sys.argv[1], "network isolation required"
    ip("link set lo up")
    ip("link add wlan0 type veth peer name wlan1")
    ip(f"addr add {SHOWS}/24 dev wlan0")
    ip("link set wlan0 up")
    other = subprocess.Popen(["unshare", "-n", "sh", "-c", "echo; exec sleep 300"], stdout=subprocess.PIPE)
    other.stdout.readline()
    enter = ["nsenter", "-t", str(other.pid), "-n"]
    ip(f"link set wlan1 netns {other.pid}")
    ip("link set lo up", *enter)
    ip(f"addr add {SCANS}/24 dev wlan1", *enter)
    ip("link set wlan1 up", *enter)
    capture = socket.socket(socket.AF_PACKET, socket.SOCK_RAW, socket.htons(3))
    capture.bind(("wlan0", 0))
    capture.settimeout(0.2)
    packets, secrets, listening = [], [], threading.Event()
    listening.set()

    def record():
        while listening.is_set():
            try:
                packets.append(capture.recv(65535))
            except OSError:
                pass

    recorder = threading.Thread(target=record)
    recorder.start()
    try:
        with tempfile.TemporaryDirectory(prefix="entity-lan-", dir=os.environ.get("TMPDIR")) as folder:
            root = Path(folder)

            def pair(name, sender_shows=True, sender="confirm", receiver="confirm", seconds=20):
                shows = Device(root, f"{name}-shows", [])
                scans = Device(root, f"{name}-scans", enter)
                source, target = (shows, scans) if sender_shows else (scans, shows)
                account = source.ask("create")["account"]
                assert len(account) == 64
                answers = {source: sender, target: receiver}
                shows.start("show", answer=answers[shows], seconds=seconds)
                _, view = shows.wait(lambda view: view.get("code"))
                assert view["address"] == SHOWS and view["addresses"] == [SHOWS], view
                assert f":http://{SHOWS}:" in view["code"], view
                scans.start("scan", answer=answers[scans], code=view["code"], seconds=seconds)
                return source, target, account, int(view["code"].rsplit(":", 1)[1])

            def moves(sender_shows):
                name = "shows" if sender_shows else "scans"
                source, target, account, _ = pair("move-" + name, sender_shows)
                asked, first = source.wait(state("confirmation-ready"))
                received, second = target.wait(state("received"))
                assert received - asked > 0.9, "sent before the sender confirmed"
                assert len(first["comparison"]) == 6 and first["comparison"] == second["comparison"]
                assert (first["role"], second["role"]) == ("sender", "receiver")
                imported, _ = target.wait(lambda view: view.get("account"))
                assert imported - received > 0.9, "imported before the receiver confirmed"
                for device in (source, target):
                    last = device.finish()
                    assert (last["state"], last["open"], last["account"]) == ("completed", False, account), last
                assert target.ask("read") == {"account": account, "local": True}
                key = re.findall("[0-9a-f]{64,}", (source.files / "account.key").read_text())
                assert account in key and max(map(len, key)) == 5120
                secrets.extend(key)
                print(f"PASS account device {name}: same digits, two confirmations, no node allowed", flush=True)

            def declines(who, answer):
                source, target, _, _ = pair(f"{who}-{answer}", **{who: answer})
                last = source.finish(), target.finish()
                if answer == "cancel":
                    assert last[0 if who == "sender" else 1]["state"] == "cancelled", last
                if who == "sender":
                    assert last[1]["error"] == "peer-cancelled", last
                assert target.ask("read")["account"] == ""
                print(f"PASS {who} answers {answer}: the new device stays empty", flush=True)

            upgrade = ("GET /api/v1/link HTTP/1.1\r\nHost: HOST\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                       "Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\n")

            def waits():
                source, target, _, port = pair("wait", sender="nothing", seconds=6)
                source.wait(state("confirmation-ready"))
                assert raw(port, upgrade + "\r\n").startswith(b"HTTP/1.1 404"), "a second device got in"
                source.finish()
                target.finish()
                assert target.ask("read")["account"] == ""
                print("PASS nothing is sent without a confirmation, or to a second device", flush=True)

            def strangers():
                alone = Device(root, "alone", [])
                alone.start("show", answer="nothing", seconds=5)
                _, view = alone.wait(lambda view: view.get("code"))
                port = int(view["code"].rsplit(":", 1)[1])
                assert raw(port, "GET / HTTP/1.1\r\nHost: HOST\r\n\r\n").startswith(b"HTTP/1.1 404")
                assert raw(port, upgrade + "Origin: https://example.com\r\n\r\n").startswith(b"HTTP/1.1 404")
                guess = raw(port, upgrade + "\r\n")
                assert guess.startswith(b"HTTP/1.1 101") and b"status" not in guess, "answered without the code"
                assert alone.finish()["state"] == "pending"
                print("PASS browsers and devices without the code get nothing", flush=True)

            # Each device keeps one processor busy, so not everything at once.
            with ThreadPoolExecutor(3) as workers:
                runs = [workers.submit(*task) for task in (
                    (moves, True), (moves, False), (declines, "receiver", "cancel"),
                    (declines, "sender", "cancel"), (declines, "sender", "dispose"), (waits,), (strangers,))]
            for run in runs:
                run.result()
            sent = b"".join(packets)
            assert len(secrets) >= 4 and len(sent) > 20000
            for secret in secrets:
                assert secret.encode() not in sent and bytes.fromhex(secret) not in sent, "readable on the network"
            print("PASS no key or account ID is readable on the network", flush=True)

            source, target, _, _ = pair("leave", sender="nothing")
            source.wait(state("confirmation-ready"))
            ip("link set wlan0 down")
            assert source.finish()["error"] == "lan-changed"
            target.process.kill()
            alone = Device(root, "offline", [])
            alone.start("show", answer="nothing", seconds=5)
            assert alone.finish()["error"] == "no-lan"
            print("PASS leaving the network ends the pairing", flush=True)
    finally:
        listening.clear()
        recorder.join()
        other.kill()
    hosts = {(packet[26:30], packet[30:34]) for packet in packets if packet[12:14] == b"\x08\x00"}
    pairs = {tuple(map(socket.inet_ntoa, pair)) for pair in hosts}
    assert pairs <= {(SHOWS, SCANS), (SCANS, SHOWS)}, pairs
    print("PASS only the two devices talked to each other", flush=True)


if __name__ == "__main__":
    main()
