# Peach Arena

A friendly, non-graphic, first-person 3D tag game for 2–8 players. Three hits tag another player; tagged players automatically respawn after three seconds. The scoreboard tracks tags. There is no time limit: play until you are ready to leave.

## Run on your computer

1. Install Python 3.9 or newer. No Python packages are needed.
2. Open a terminal in this folder and run `python server.py` (on Windows, `py server.py` also works).
3. Open **http://localhost:8000** in a recent desktop Chrome, Edge, or Firefox browser. Enter a nickname and choose **Create room**.
4. Open another browser window or another browser on the same computer, enter a different nickname and the room code, and choose **Join room**. Click **Let's go** to capture the mouse.
5. Move with **W A S D**, look with the mouse, and hold the left mouse button to shoot. Press **Esc** to release the mouse. Click **Let's go** to resume.

The server controls movement, hits, health, scores, and respawns. Keep the terminal open while playing; press Ctrl+C to stop the server. An empty room disappears, and all rooms reset when the server restarts. If a browser closes unexpectedly, its player is removed after about 25 seconds.

## Play with friends on different networks

`localhost` and invite links copied from a local game only work on that same computer. To play from different networks, first deploy this whole folder to a public host that supports a continuously running Python web service and HTTPS. For example, on Render:

1. Put the complete contents of this folder in a Git repository and connect that repository to Render.
2. Create a **Web Service** with a Python runtime, use `pip install -r requirements.txt` as the build command, and `python server.py` as the start command. The service listens on `0.0.0.0` and uses the host-provided `PORT` environment variable.
3. Once the service is running, open its public HTTPS URL. Create a room, click **Copy invite**, and send the link to your friends. They open the same URL, enter their names, and join the prefilled room code. Alternatively, share the URL and the five-character code separately.

Use **one server instance**: room state is in memory and is not shared across instances or retained across restarts. Some hosts sleep idle services, causing a delay or disconnect; hosting limits or charges may apply. This is a casual prototype, not a hardened public service: room codes are unlisted rather than password-protected, and there are no accounts, moderation, persistent data, or cheat prevention guarantees. Only share a room with people you trust.

## Verify

Run `python -m unittest -v test_smoke` in this folder. The smoke test starts a temporary local server and checks room creation and joining, movement, shooting, cover, respawning, and leaving.

## Project files

- `server.py` — standard-library HTTP server, room management, and authoritative game simulation.
- `public/index.html`, `public/style.css`, `public/game.js` — lobby, HUD, 3D scene, and client controls.
- `public/vendor/three.module.js` and `public/vendor/THREE-LICENSE.txt` — bundled Three.js 0.160.1 and its MIT license.
- `test_smoke.py` — multiplayer server smoke test.
- `requirements.txt` — intentionally empty; included for common Python hosting setups.
