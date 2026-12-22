"""A small, single-process authoritative multiplayer server."""
import json
import math
import os
import random
import secrets
import string
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent / "public"
LOCK = threading.RLock()
ROOMS = {}
MAX_PLAYERS = 8
ARENA = 23.0
SPEED = 6.0
OBSTACLES = [(-9, -8, 2.0), (0, -10, 2.4), (9, -8, 2.0),
             (-10, 2, 2.3), (10, 2, 2.3), (-5, 9, 2.0),
             (5, 9, 2.0), (0, 0, 2.2)]
SPAWNS = [(-16, -16), (16, 16), (16, -16), (-16, 16),
          (0, -19), (0, 19), (-19, 0), (19, 0)]


def spawn(room):
    alive = [p for p in room["players"].values() if p["health"] > 0]
    return max(SPAWNS, key=lambda s: min(
        ((s[0] - p["x"]) ** 2 + (s[1] - p["z"]) ** 2 for p in alive),
        default=random.random()))


def code():
    while True:
        value = "".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(5))
        if value not in ROOMS:
            return value


def valid_number(value, default=0.0):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return default
    try:
        value = float(value)
    except (ValueError, OverflowError):
        return default
    return value if math.isfinite(value) else default


def visible(room, player):
    return {
        "id": player["id"], "name": player["name"], "x": player["x"],
        "z": player["z"], "yaw": player["yaw"], "health": player["health"],
        "score": player["score"], "deaths": player["deaths"],
        "respawn": max(0, player["respawn"] - time.monotonic()) if player["health"] <= 0 else 0,
    }


def shoot(room, shooter, now):
    if shooter["health"] <= 0 or now - shooter["last_shot"] < 0.22:
        return
    shooter["last_shot"] = now
    yaw, pitch = shooter["yaw"], shooter["pitch"]
    dx, dy, dz = math.sin(yaw) * math.cos(pitch), math.sin(pitch), -math.cos(yaw) * math.cos(pitch)
    ox, oy, oz = shooter["x"], 1.5, shooter["z"]
    distance, hit = 45.0, None
    # Intersect cylindrical cover and use the nearest intersection to block shots.
    for x, z, radius in OBSTACLES:
        a = dx * dx + dz * dz
        b = 2 * ((ox - x) * dx + (oz - z) * dz)
        c = (ox - x) ** 2 + (oz - z) ** 2 - radius ** 2
        disc = b * b - 4 * a * c
        if a > 0.00001 and disc >= 0:
            t = (-b - math.sqrt(disc)) / (2 * a)
            if 0 < t < distance and 0 <= oy + t * dy <= 3.2:
                distance, hit = t, None
    for target in room["players"].values():
        if target is shooter or target["health"] <= 0:
            continue
        # A generous sphere makes the game forgiving and tracks the avatar body.
        vx, vy, vz = target["x"] - ox, 1.0 - oy, target["z"] - oz
        t = vx * dx + vy * dy + vz * dz
        if t <= 0 or t >= distance:
            continue
        if vx * vx + vy * vy + vz * vz - t * t <= 0.85 ** 2:
            distance, hit = t, target
    if hit:
        hit["health"] = max(0, hit["health"] - 34)
        if hit["health"] == 0:
            hit["deaths"] += 1
            hit["respawn"] = now + 3
            shooter["score"] += 1
            room["message"] = f'{shooter["name"]} tagged {hit["name"]}!'
            room["message_until"] = now + 3
    room["event_id"] += 1
    room["shots"].append({"id": room["event_id"], "from": shooter["id"],
                          "start": [ox, oy, oz],
                          "end": [ox + dx * distance, oy + dy * distance, oz + dz * distance],
                          "hit": bool(hit), "time": now})
    room["shots"] = room["shots"][-24:]


def advance(now, dt):
    with LOCK:
        for room_code, room in list(ROOMS.items()):
            for token, p in list(room["players"].items()):
                if now - p["seen"] > 25:
                    del room["players"][token]
                    continue
                if p["health"] <= 0:
                    if now >= p["respawn"]:
                        p["x"], p["z"] = spawn(room)
                        p["health"] = 100
                    continue
                if now - p["input_at"] > 0.5:
                    continue
                mx, mz = p["move_x"], p["move_z"]
                length = math.hypot(mx, mz)
                if length > 1:
                    mx, mz = mx / length, mz / length
                # Inputs are camera-relative: positive z means forward.
                dx = (mx * math.cos(p["yaw"]) + mz * math.sin(p["yaw"])) * SPEED * dt
                dz = (mx * math.sin(p["yaw"]) - mz * math.cos(p["yaw"])) * SPEED * dt
                for axis, delta in (("x", dx), ("z", dz)):
                    x = max(-ARENA, min(ARENA, p["x"] + (delta if axis == "x" else 0)))
                    z = max(-ARENA, min(ARENA, p["z"] + (delta if axis == "z" else 0)))
                    if x * x + z * z <= 24 ** 2 and all((x - cx) ** 2 + (z - cz) ** 2 >= (r + 0.55) ** 2 for cx, cz, r in OBSTACLES):
                        p[axis] = x if axis == "x" else z
            if not room["players"]:
                del ROOMS[room_code]


def ticker():
    last = time.monotonic()
    while True:
        time.sleep(1 / 30)
        now = time.monotonic()
        advance(now, min(now - last, 0.1))
        last = now


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass  # Do not log room credentials.

    def send_json(self, status, data):
        body = json.dumps(data, separators=(",", ":"), allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 4096:
                return None
            value = json.loads(self.rfile.read(length))
            return value if isinstance(value, dict) else None
        except (ValueError, UnicodeDecodeError, json.JSONDecodeError):
            return None

    def authenticate(self):
        room = ROOMS.get(self.headers.get("X-Room", ""))
        player = room["players"].get(self.headers.get("X-Player", "")) if room else None
        return room, player

    def do_POST(self):
        path = urlparse(self.path).path
        data = self.read_json()
        if data is None:
            return self.send_json(400, {"error": "Invalid request."})
        with LOCK:
            now = time.monotonic()
            if path == "/api/join":
                name = str(data.get("name", "")).strip()[:18]
                room_code = str(data.get("room", "")).strip().upper()
                if not name or any(ord(c) < 32 for c in name):
                    return self.send_json(400, {"error": "Enter a player name."})
                if room_code and room_code not in ROOMS:
                    return self.send_json(404, {"error": "Room not found. Check the code or create a room."})
                if not room_code:
                    room_code = code()
                    ROOMS[room_code] = {"players": {}, "shots": [], "event_id": 0,
                                        "message": "", "message_until": 0}
                room = ROOMS[room_code]
                if len(room["players"]) >= MAX_PLAYERS:
                    return self.send_json(409, {"error": "This room is full (8 players maximum)."})
                token = secrets.token_urlsafe(24)
                x, z = spawn(room)
                player = {"id": secrets.token_hex(5), "name": name, "x": x, "z": z, "yaw": 0.0,
                          "pitch": 0.0, "move_x": 0.0, "move_z": 0.0, "health": 100,
                          "score": 0, "deaths": 0, "respawn": 0, "last_shot": 0,
                          "seen": now, "input_at": now, "seq": -1, "fire": 0}
                room["players"][token] = player
                return self.send_json(200, {"room": room_code, "token": token, "id": player["id"]})
            room, player = self.authenticate()
            if not player:
                return self.send_json(401, {"error": "Session expired. Join the room again."})
            if path == "/api/leave":
                del room["players"][self.headers["X-Player"]]
                if not room["players"]:
                    del ROOMS[self.headers["X-Room"]]
                return self.send_json(200, {"ok": True})
            if path != "/api/input":
                return self.send_json(404, {"error": "Not found."})
            seq = valid_number(data.get("seq"), -1)
            if seq > player["seq"]:
                player["seq"] = seq
                player["yaw"] = valid_number(data.get("yaw")) % (2 * math.pi)
                player["pitch"] = max(-1.3, min(1.3, valid_number(data.get("pitch"))))
                player["move_x"] = max(-1, min(1, valid_number(data.get("moveX"))))
                player["move_z"] = max(-1, min(1, valid_number(data.get("moveZ"))))
                player["input_at"] = now
                fire = valid_number(data.get("fire"))
                if fire > player["fire"]:
                    player["fire"] = fire
                    shoot(room, player, now)
            player["seen"] = now
            return self.send_json(200, {"ok": True})

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/state":
            with LOCK:
                room, player = self.authenticate()
                if not player:
                    return self.send_json(401, {"error": "Session expired. Join the room again."})
                now = time.monotonic()
                player["seen"] = now
                return self.send_json(200, {"players": [visible(room, p) for p in room["players"].values()],
                                            "shots": [{k: v for k, v in shot.items() if k != "time"}
                                                      for shot in room["shots"] if now - shot["time"] < 1],
                                            "message": room["message"] if now < room["message_until"] else ""})
        filename = {"/": "index.html", "/index.html": "index.html", "/style.css": "style.css",
                    "/game.js": "game.js", "/vendor/three.module.js": "vendor/three.module.js"}.get(path)
        if not filename:
            self.send_error(404)
            return
        file_path = ROOT / filename
        content = file_path.read_bytes()
        content_type = "text/html" if filename.endswith(".html") else "text/css" if filename.endswith(".css") else "text/javascript"
        self.send_response(200)
        self.send_header("Content-Type", content_type + "; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(content)


def main():
    port = int(os.environ.get("PORT", "8000"))
    threading.Thread(target=ticker, daemon=True).start()
    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print(f"Peach Arena running on http://localhost:{server.server_port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
