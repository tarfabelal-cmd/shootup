import json
import threading
import time
import unittest
import urllib.error
import urllib.request

import server


class MultiplayerSmokeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.http = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.thread = threading.Thread(target=cls.http.serve_forever, daemon=True)
        cls.thread.start()
        cls.url = f"http://127.0.0.1:{cls.http.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown()
        cls.http.server_close()
        cls.thread.join()

    def setUp(self):
        with server.LOCK:
            server.ROOMS.clear()

    def request(self, path, body=None, player=None):
        headers = {}
        if player:
            headers.update({"X-Room": player["room"], "X-Player": player["token"]})
        if body is not None:
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(self.url + path, data=json.dumps(body).encode() if body is not None else None, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=3) as response:
                data = response.read()
                return response.status, json.loads(data) if path.startswith("/api/") else data
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.loads(error.read())

    def join_pair(self):
        status, alice = self.request("/api/join", {"name": "Alice", "room": ""})
        self.assertEqual(status, 200)
        status, bob = self.request("/api/join", {"name": "Bob", "room": alice["room"].lower()})
        self.assertEqual(status, 200)
        return alice, bob

    def test_room_static_movement_and_leave(self):
        for x, z in server.SPAWNS:
            self.assertLess(x * x + z * z, 24 ** 2)
        self.assertEqual(self.request("/")[0], 200)
        self.assertEqual(self.request("/vendor/three.module.js")[0], 200)
        self.assertEqual(self.request("/api/join", {"name": "X", "room": "ZZZZZ"})[0], 404)
        alice, bob = self.join_pair()
        self.assertEqual(len(self.request("/api/state", player=alice)[1]["players"]), 2)
        self.assertEqual(self.request("/api/state")[0], 401)
        before = self.request("/api/state", player=alice)[1]["players"][0]
        self.request("/api/input", {"seq": 1, "yaw": 0, "pitch": 0, "moveX": 0, "moveZ": 1, "fire": 0}, alice)
        server.advance(time.monotonic(), .1)
        after = self.request("/api/state", player=alice)[1]["players"][0]
        self.assertLess(after["z"], before["z"])
        self.request("/api/leave", {}, bob)
        self.assertEqual(len(self.request("/api/state", player=alice)[1]["players"]), 1)

    def test_shoot_cover_tag_and_respawn(self):
        alice, bob = self.join_pair()
        with server.LOCK:
            room = server.ROOMS[alice["room"]]
            a, b = room["players"][alice["token"]], room["players"][bob["token"]]
            a["x"], a["z"], b["x"], b["z"] = 0, 5, 0, -5
        def fire(seq):
            with server.LOCK:
                a["last_shot"] = 0
            return self.request("/api/input", {"seq": seq, "yaw": 0, "pitch": 0, "moveX": 0, "moveZ": 0, "fire": seq}, alice)
        fire(1)
        self.assertEqual(b["health"], 100, "The central cover should block shots")
        with server.LOCK:
            a["x"], b["x"] = 5, 5
        for i in range(2, 5):
            self.assertEqual(fire(i)[0], 200)
        self.assertEqual(b["health"], 0)
        self.assertEqual(a["score"], 1)
        server.advance(time.monotonic() + 3.1, .1)
        self.assertEqual(b["health"], 100)


if __name__ == "__main__":
    unittest.main()
