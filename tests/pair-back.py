"""Back during a pairing asks first, and the pairing survives the answer.

Drives the real ServerDialog of tests/pair-back.tsx in the state the Moto was
in when Android Back (the same native key path as Escape here) closed the whole
"Add a device" flow without asking: both devices showing the comparison digits.
Escape must open the leave question with the pairing still alive behind it, the
question's own Back must only close the question, "Continue" must return to the
pairing, and "Stop connecting" must close it.

The app exposes its state through its window title; the driver polls that.

Usage (from waozi/entity): ziran/tools/private-app python3 tests/pair-back.py
build/pair-back [SHOTSDIR]
"""
import json
from pathlib import Path
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
PROGRAM = sys.argv[1]
SHOTS = Path(sys.argv[2] if len(sys.argv) > 2 else "/tmp/pair-back-shots")
SHOTS.mkdir(parents=True, exist_ok=True)

# The question dialog is centred in the window; its buttons sit side by side.
STOP = (112, 400)
CONTINUE = (275, 400)


def inside():
    app = subprocess.Popen(["stdbuf", "-oL", PROGRAM], cwd=ROOT,
                           stdout=subprocess.DEVNULL)
    window = subprocess.check_output(["timeout", "20", "xdotool", "search", "--sync",
                                      "--onlyvisible", "--name", "Pair back"],
                                     text=True).split()[-1]
    subprocess.run(["xdotool", "windowfocus", "--sync", window], check=True)
    time.sleep(2)
    geometry = subprocess.check_output(
        ["xdotool", "getwindowgeometry", "--shell", window], text=True)
    box = dict(line.split("=", 1) for line in geometry.strip().split("\n"))
    left, top = int(box["X"]), int(box["Y"])

    def at(point):
        return f"mousemove --window {window} {point[0]} {point[1]}"

    def state_of(step):
        # The title binding settles with the rest of the frame; poll for it.
        deadline = time.monotonic() + 5
        while True:
            name = subprocess.check_output(
                ["xdotool", "getwindowname", window], text=True).strip()
            if " {" in name:
                return json.loads(name[name.index(" {"):])
            assert time.monotonic() < deadline, (step, "no state in title", name)
            time.sleep(0.1)

    def do(step, command, **wanted):
        if command:
            subprocess.run(["xdotool", *command.split()], check=True)
        time.sleep(0.5)
        assert app.poll() is None, (step, "app exited")
        state = state_of(step)
        for key, value in wanted.items():
            assert state[key] == value, (step, key, state[key], value)
        subprocess.run(["import", "-window", "root", str(SHOTS / f"{step}.png")],
                       check=True)
        return state

    pairing = dict(action="server", screen="pair-show", comparison="492813",
                   state="pending")
    do("opens", "", leaving=False, **pairing)
    # Back, as Android's: the question appears, the pairing stays behind it.
    do("back-asks", "key Escape", leaving=True, **pairing)
    # The question's own Back only closes the question.
    do("back-keeps", "key Escape", leaving=False, **pairing)
    # First choice: continue, and the pairing is still there.
    do("back-again", "key Escape", leaving=True, **pairing)
    do("stay", f"{at(CONTINUE)} click 1", leaving=False, **pairing)
    # Second choice: stop, and the whole flow closes.
    do("back-third", "key Escape", leaving=True, **pairing)
    do("stop", f"{at(STOP)} click 1", action="", screen="", leaving=False)
    assert app.poll() is None
    app.terminate()
    print("pair-back: ok")


inside()
