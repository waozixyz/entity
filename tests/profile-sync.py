#!/usr/bin/env python3
"""Two real Entity devices and a private Mesh node, never the host network/data."""
import json
import os
from pathlib import Path
import socket
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time

PROJECT = Path(__file__).resolve().parents[1]
MESH = PROJECT.parents[1] / "mesh-server"
BINARY = PROJECT / "build/profile-sync-device"


def main():
    if len(sys.argv) == 1:
        original = os.readlink("/proc/self/ns/net")
        subprocess.run(["unshare", "-rn", sys.executable, "-B", __file__, original], check=True)
        return
    assert os.readlink("/proc/self/ns/net") != sys.argv[1], "network isolation required"
    subprocess.run(["ip", "link", "set", "lo", "up"], check=True)
    with tempfile.TemporaryDirectory(prefix="entity-profile-sync-", dir=os.environ.get("TMPDIR")) as temporary:
        root = Path(temporary)
        env = {key: value for key, value in os.environ.items()
               if not key.startswith(("MESH_", "DAOCHI_")) and key not in
               ("DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS")}
        env.update(HOME=str(root), XDG_CONFIG_HOME=str(root / "config"),
                   XDG_DATA_HOME=str(root / "node-data"), HARMONY_DESKTOP_RECOVERY="0",
                   MESH_ADDR="127.0.0.1:18291", MESH_DB=str(root / "mesh.db"),
                   MESH_NODE_IDENTITY_KEY_FILE=str(root / "node.key"),
                   MESH_TOKEN_SECRET_HEX="00" * 32, MESH_LAN_ONLY="1",
                   MESH_LAN_NETWORKS="127.0.0.1/8", MESH_BASE_URL="http://127.0.0.1:18291",
                   MESH_LAN_DISCOVERY="0", MESH_NODE_SYNC_INTERVAL_SECONDS="0",
                   NO_PROXY="*", no_proxy="*")
        origin = env["MESH_BASE_URL"]
        devices = [root / "device-a", root / "device-b"]

        def document(device, name):
            return device / "ziran/profile-sync-test" / name

        def run(device, mode, **values):
            control = document(device, "control.json")
            control.parent.mkdir(parents=True, exist_ok=True)
            control.write_text(json.dumps(dict(mode=mode, origin=origin, **values)))
            output = subprocess.run([str(BINARY)], env=dict(env, XDG_DATA_HOME=str(device)),
                                    text=True, capture_output=True, timeout=35)
            assert output.returncode == 0, output.stdout[-2000:] + output.stderr[-2000:]
            if mode != "init":
                return json.loads(document(device, "result.json").read_text())

        run(devices[0], "init")
        document(devices[1], "fixture-keys.json").parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(document(devices[0], "fixture-keys.json"), document(devices[1], "fixture-keys.json"))
        base = int(time.time() * 1000) - 100000
        run(devices[0], "set", name="original", language="en", picture=1, clock=base)
        run(devices[1], "set", name="", language="", picture=0, clock=0)
        with subprocess.Popen([str(MESH / "mesh")], env=env, cwd=root,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE) as node:
            try:
                deadline = time.monotonic() + 10
                while True:
                    if node.poll() is not None:
                        _, errors = node.communicate()
                        raise AssertionError("private node startup: " + errors[-2000:].decode(errors="replace"))
                    try:
                        with socket.create_connection(("127.0.0.1", 18291), timeout=0.2):
                            break
                    except OSError:
                        assert time.monotonic() < deadline, "private node startup timed out"
                        time.sleep(0.05)
                first = run(devices[0], "sync")
                assert not first["readyBefore"] and first["readyAfter"] and first["firstUploads"] == 0, first
                second = run(devices[1], "sync")
                assert not second["readyBefore"] and second["readyAfter"] and second["firstUploads"] == 0, second
                assert second["profile"]["name"] == "original", second
                assert second["profile"]["language"] == "en", second
                assert second["profile"]["abstract_picture"] == 1, second
                print("PASS first pull before upload and locale readiness on both devices")

                # Separate processes perform edits without ever calling the network.
                offline_a = run(devices[0], "edit", name="offline-a", language="es", picture=2)
                offline_b = run(devices[1], "edit", name="offline-b", language="fr", picture=3)
                assert offline_b["profile"]["identity_changed"] > offline_a["profile"]["identity_changed"]
                assert offline_b["profile"]["appearance_changed"] > offline_a["profile"]["appearance_changed"]
                run(devices[0], "sync")
                run(devices[1], "sync")
                a = run(devices[0], "sync")
                b = run(devices[1], "sync")
                for result in (a, b):
                    assert result["profile"]["name"] == "offline-b", result
                    assert result["profile"]["language"] == "fr", result
                    assert result["profile"]["abstract_picture"] == 3, result
                    assert result["profile"]["identity_changed"] == offline_b["profile"]["identity_changed"], result
                print("PASS later clocks win after offline edits and conflict")

                # Put a distinct local value at exactly the remote clock. A full
                # pull must retain it, even when the server has a different value.
                run(devices[0], "set", name="tie-local", language="es", picture=4, clock=offline_b["profile"]["identity_changed"],
                    appearance_clock=offline_b["profile"]["appearance_changed"])
                owner = a["profile"]["owner_id"]
                document(devices[0], "profile-sync." + owner + ".json").unlink()
                tie = run(devices[0], "sync")
                assert tie["profile"]["name"] == "tie-local", tie
                assert tie["profile"]["language"] == "es", tie
                assert tie["profile"]["abstract_picture"] == 4, tie
                print("PASS equal clocks retain the local identity, locale and appearance")

                # Every run is a new process; inspect persisted readiness without
                # making even one HTTP request, and test its node/owner boundary.
                restart = run(devices[0], "inspect")
                assert restart["readyBefore"] and restart["readyAfter"] and restart["requests"] == 0, restart
                assert restart["profile"]["name"] == "tie-local", restart
                changed = run(devices[0], "set", name="tie-local", language="es", picture=4,
                              clock=offline_b["profile"]["identity_changed"],
                              appearance_clock=offline_b["profile"]["appearance_changed"], origin_override="http://127.0.0.1:18292")
                # Driver switches only the selected profile node for this check.
                assert not changed["readyAfter"], changed
                print("PASS restart persists readiness, a different node requires a first pull, guests ready immediately")

                with sqlite3.connect(root / "mesh.db") as database:
                    ids = database.execute("SELECT id FROM server_encrypted_records WHERE collection='private.entity.v1.profile'").fetchall()
                    assert {row[0] for row in ids} == {"0" * 31 + "1", "0" * 31 + "8"}, ids
                print("PASS only released appearance/details IDs written; legacy details ID remains read only")
            finally:
                node.terminate()
                try:
                    _, errors = node.communicate(timeout=10)
                except subprocess.TimeoutExpired:
                    node.kill()
                    node.communicate()
                    raise
                assert node.returncode == 0, errors[-2000:]


if __name__ == "__main__":
    main()
