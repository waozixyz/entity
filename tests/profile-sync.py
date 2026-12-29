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
MESH = PROJECT.parent / "mesh-server"
BINARY = Path(os.environ.get("ENTITY_CURRENT_DEVICE", PROJECT / "build/profile-sync-device"))
REFUSE = PROJECT.parents[1] / "ziran/ziran/tools/refuse-user-data"


# A program built from the version before best moves, to test beside the new one.
OLD = os.environ.get("ENTITY_OLD_DEVICE")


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

        def run(device, mode, binary=BINARY, **values):
            control = document(device, "control.json")
            control.parent.mkdir(parents=True, exist_ok=True)
            control.write_text(json.dumps(dict(mode=mode, origin=origin, **values)))
            output = subprocess.run([str(REFUSE), str(binary)], env=dict(env, XDG_DATA_HOME=str(device)),
                                    text=True, capture_output=True, timeout=35)
            assert output.returncode == 0, output.stdout[-2000:] + output.stderr[-2000:]
            if mode not in ("init", "offline-wins"):
                return json.loads(document(device, "result.json").read_text())

        run(devices[0], "init")
        for step in (1, 2, 3):
            run(devices[0], "offline-wins", step=step)
        print("PASS offline wins survive restart, drain durably and leave idle guest storage empty")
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

                # An old device with edits that never left it starts after a newer one has sent its own.
                stale = run(devices[0], "edit", name="old-computer", language="it", picture=5)
                newer = run(devices[1], "edit", name="phone", language="ja", picture=6)
                run(devices[1], "sync")
                late = run(devices[0], "sync")
                assert late["firstUploads"] > 0 and stale["profile"]["identity_changed"] < newer["profile"]["identity_changed"]
                for result in (late, run(devices[1], "sync"), run(devices[0], "sync")):
                    kept = result["profile"]
                    assert (kept["name"], kept["language"], kept["abstract_picture"]) == ("phone", "ja", 6), result
                offline_b = newer
                print("PASS an old device that sends late does not replace newer values")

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

                best_moves(root, origin, devices, document, run)
                late_games(devices, run)
            finally:
                node.terminate()
                try:
                    _, errors = node.communicate(timeout=10)
                except subprocess.TimeoutExpired:
                    node.kill()
                    node.communicate()
                    raise
                assert node.returncode == 0, errors[-2000:]


def late_games(devices, run):
    """The old device played and drew levels offline; the new one sent its own first."""
    old, new = devices
    first, second, third, fourth = ("%032x" % number for number in range(1, 5))
    run(old, "sync", level={"id": first, "name": "shared"})
    run(old, "sync", level={"id": second, "name": "to delete"})
    folder = new / "ziran/profile-sync-test"
    checkpoint = next(folder.glob("profile-sync.*.json"))
    before = checkpoint.read_bytes()
    for damage in ("key", "cipher", "cursor"):
        interrupted = run(new, "damaged", damage=damage)
        assert interrupted["levels"] == {} and checkpoint.read_bytes() == before, damage
        assert run(new, "inspect")["levels"] == {}, damage
    print("PASS unreadable second level and incomplete pages preserve the catalog and checkpoint across restart")
    merged = run(new, "conflict")
    assert set(merged["levels"]) == {first, second} and checkpoint.read_bytes() == before
    for _ in range(2):
        shared = run(new, "sync")
    assert shared["levels"] == merged["levels"] and checkpoint.read_bytes() != before
    print("PASS checkpoint conflict after durable level writes replays the same page on restart")
    # Offline on the old device: an edit of each shared level, a new one, and progress.
    run(old, "inspect", level={"id": first, "name": "old edit"})
    run(old, "inspect", level={"id": second, "name": "old edit"})
    run(old, "inspect", level={"id": third, "name": "only old"}, progress={"unlocked": 4, "completed": "1010"})
    # Later on the new device, sent at once.
    run(new, "sync", level={"id": first, "name": "new edit"}, progress={"unlocked": 3, "completed": "0110001"})
    run(new, "sync", level={"id": second, "deleted": True})
    run(new, "sync", level={"id": fourth, "name": "only new"})
    for _ in range(2):
        run(old, "sync")
        run(new, "sync")
    left, right = (run(device, "inspect") for device in devices)
    names = {key: value if value == "deleted" else json.loads(value)["name"] for key, value in left["levels"].items()}
    assert names == {first: "new edit", second: "deleted", third: "only old", fourth: "only new"}, names
    assert left["levels"] == right["levels"], (left["levels"], right["levels"])
    for result in (left, right):
        assert (result["progress"]["unlocked"], result["progress"]["completed"]) == (4, "1110001"), result
    # A version that skipped every level had moved its cursor past them.
    owner = left["profile"]["owner_id"]
    folder = old / "ziran/profile-sync-test"
    state = folder / f"profile-sync.{owner}.json"
    saved = json.loads(state.read_text())
    saved.update(levels={})
    del saved["levelsRead"]
    state.write_text(json.dumps(saved))
    for path in folder.glob("level-record*"):
        path.unlink()
    assert run(old, "inspect")["levels"] == {}
    assert run(old, "sync")["levels"] == left["levels"]
    print("PASS a device updated from a version that skipped levels reads them once")
    print("PASS an old device that sends late keeps newer levels and deletions, and adds its own levels and progress")


def best_moves(root, origin, devices, document, run):
    a, b = devices
    owner = json.loads(document(a, "result.json").read_text())["profile"]["owner_id"]
    state = f"profile-sync.{owner}.json"

    def rows():
        with sqlite3.connect(root / "mesh.db") as database:
            return database.execute("SELECT id, updated_at, content_hash, server_version FROM server_encrypted_records "
                                    "WHERE collection='private.entity.v1.game-progress'").fetchall()

    def settle():
        """Every device syncs until none has news; both must agree."""
        for device in (a, b, a, b):
            run(device, "sync")
        left, right = (run(device, "inspect")["best"] for device in devices)
        assert left == right, (left, right)
        return left

    # Without the node nothing is lost; each device keeps its own.
    run(a, "inspect", best={"1.7": 51, "2.7": 40})
    run(b, "inspect", best={"1.7": 60, "3.7": 70})
    assert settle() == {"1.7": 51, "2.7": 40, "3.7": 70}
    assert len(rows()) == 1, rows()
    print("PASS two devices end with the fewest moves of both and every level")

    # Repeating the same or a worse result changes nothing, neither here nor on the node.
    before = rows()
    run(a, "sync", best={"1.7": 51})
    run(b, "sync", best={"1.7": 99, "2.7": 41})
    assert settle() == {"1.7": 51, "2.7": 40, "3.7": 70} and rows() == before, (before, rows())
    print("PASS repeated and worse results change nothing")

    # Both have pulled everything, then play apart and send without reading each other first.
    # B's clock is an hour behind, so its better result has the older time.
    hour = int(time.time() * 1000) - 3600000
    run(a, "inspect", best={"4.7": 30})
    run(b, "inspect", best={"1.7": 45, "5.7": 20}, best_clock=hour)
    assert settle() == {"1.7": 45, "2.7": 40, "3.7": 70, "4.7": 30, "5.7": 20}
    print("PASS a device whose clock is behind still brings its better result")

    # A released version skipped the record and moved its cursor past it.
    saved = json.loads(document(b, state).read_text())
    del saved["best"]
    document(b, state).write_text(json.dumps(saved))
    for path in document(b, "x").parent.glob("game-best.*"):
        path.unlink()
    assert saved["since"] > 0
    assert run(b, "inspect")["best"] == {}
    assert run(b, "sync")["best"] == settle() == {"1.7": 45, "2.7": 40, "3.7": 70, "4.7": 30, "5.7": 20}
    print("PASS a device updated from a version without best moves reads them once")

    if OLD:
        # Publish a better result while B is away. The old reader must skip
        # it, then the upgraded reader must recover it from that same cursor.
        def local_best():
            return {path: path.read_bytes() for path in document(b, state).parent.glob("game-best.*")}

        saved = local_best()
        assert saved and run(b, "inspect")["best"]["1.7"] == 45
        previous = rows()
        run(a, "sync", best={"1.7": 42})
        node = rows()
        assert node != previous
        document(b, state).unlink()
        legacy = run(b, "sync", binary=OLD)
        checkpoint = json.loads(document(b, state).read_text())
        assert legacy["requests"] > 0 and "best" not in legacy, "expected a client from before best moves"
        assert checkpoint["since"] >= max(row[3] for row in node) and "best" not in checkpoint
        assert rows() == node and local_best() == saved
        assert run(b, "inspect")["best"]["1.7"] == 45
        assert run(b, "sync")["best"] == settle() == {"1.7": 42, "2.7": 40, "3.7": 70, "4.7": 30, "5.7": 20}
        print("PASS the old client leaves best moves untouched and the upgrade reads the skipped improvement")

    # A device that cannot reach the node, and one the node turns away, keep their results.
    offline = document(a, state).read_text()
    failed = run(a, "refused", best={"6.7": 11})
    assert failed["best"]["6.7"] == 11 and document(a, state).read_text() == offline, failed
    assert settle()["6.7"] == 11
    print("PASS a refused upload stays on the device and is sent again")


if __name__ == "__main__":
    main()
