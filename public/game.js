import * as THREE from "/vendor/three.module.js";

const $ = id => document.getElementById(id);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa6d7da);
scene.fog = new THREE.Fog(0xa6d7da, 38, 90);
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 150);
camera.rotation.order = "YXZ";
const renderer = new THREE.WebGLRenderer({antialias: true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$("game").appendChild(renderer.domElement);
scene.add(new THREE.HemisphereLight(0xfff3dd, 0x7eaea2, 2.2));
const sun = new THREE.DirectionalLight(0xffe6c6, 2.2);
sun.position.set(-15, 30, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, {left: -28, right: 28, top: 28, bottom: -28, near: 1, far: 80});
sun.shadow.bias = -0.0004;
scene.add(sun);
const material = (color, roughness = 0.82) => new THREE.MeshStandardMaterial({color, roughness});
const cream = material(0xf6e6c9);
const peach = material(0xef927b);
const teal = material(0x74bdb5);
const dark = material(0x465b64);
const pink = material(0xf4b4a1);
const white = material(0xfff9ed);
const shadow = mesh => { mesh.castShadow = true; mesh.receiveShadow = true; return mesh; };
function sphere(radius, mat, x, y, z, parent = scene) {
  const mesh = shadow(new THREE.Mesh(new THREE.SphereGeometry(radius, 20, 14), mat));
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}
function cylinder(radius, height, mat, x, y, z, parent = scene) {
  const mesh = shadow(new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 32), mat));
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}
const ground = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), material(0xb9d5bd));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
// A pale circular court and rounded cover soften the arena.
cylinder(34, 0.08, material(0xd8d6b7), 0, 0.04, 0);
cylinder(24.1, 0.09, material(0xe4c9a7), 0, 0.09, 0);
const obstacles = [[-9,-8,2], [0,-10,2.4], [9,-8,2], [-10,2,2.3], [10,2,2.3], [-5,9,2], [5,9,2], [0,0,2.2]];
obstacles.forEach(([x,z,r], i) => {
  const mat = [teal, peach, cream][i % 3];
  cylinder(r, 2.75, mat, x, 1.375, z);
  sphere(r, mat, x, 2.75, z).scale.y = 0.22;
  cylinder(r + .04, .16, white, x, .28, z);
  cylinder(r + .04, .10, white, x, 1.25, z);
});
const border = material(0xf6e4cc);
for (let i=0; i<32; i++) {
  const t = i / 32 * Math.PI * 2;
  sphere(.38, border, Math.sin(t)*25, .6, Math.cos(t)*25).scale.y = 1.6;
}
for (let i=0; i<16; i++) {
  const t = i / 16 * Math.PI * 2 + .16;
  const distance = 31 + (i % 3) * 2;
  const x = Math.sin(t)*distance, z = Math.cos(t)*distance;
  cylinder(.24, 2.3, material(0xb58d6f), x, 1.15, z);
  sphere(1.5 + (i % 2)*.3, i % 2 ? teal : material(0x93c5a5), x, 3.1, z);
  sphere(1.15, i % 2 ? teal : material(0x93c5a5), x+.8, 3, z);
}
for (let i=0; i<7; i++) {
  const cloud = new THREE.Group();
  const cloudMat = material(0xfff7e7);
  sphere(1.3, cloudMat, 0, 0, 0, cloud);
  sphere(1, cloudMat, 1.4, -.1, 0, cloud);
  sphere(.9, cloudMat, -1.2, -.15, 0, cloud);
  cloud.position.set(-30+i*10, 15+(i%3)*2, -40-(i%2)*12);
  cloud.scale.set(1.8,.55,.7);
  scene.add(cloud);
}

// The blaster is purely decorative; the server decides every hit.
const blaster = new THREE.Group();
const body = sphere(.32, peach, .38, -.34, -.75, blaster);
body.scale.set(1.0, .7, 1.5);
const muzzle = cylinder(.17, .58, white, .38, -.31, -1.13, blaster);
muzzle.rotation.x = Math.PI / 2;
const grip = cylinder(.09, .4, dark, .39, -.54, -.67, blaster);
grip.rotation.z = -.25;
sphere(.16, pink, .52, -.55, -.57, blaster);
blaster.scale.setScalar(.6);
blaster.position.set(.13, -.1, -.5);
camera.add(blaster);
scene.add(camera);
camera.position.set(13, 7, 22);
camera.lookAt(0, 1, 0);

let session = null, yaw = 0, pitch = 0, inputSeq = 0, fire = 0, firing = false;
let state = null, lastShotAt = 0, lastStateOk = 0, leaving = false, toastUntil = 0;
const keys = new Set(), players = new Map(), tracers = [], seenShots = new Set();
const clock = new THREE.Clock();
let ownPosition = new THREE.Vector3();
let firstState = true;

function avatar(id) {
  const group = new THREE.Group();
  const colors = [0xef987d,0x83bcb6,0xe9bc77,0xc3a6cd,0x91c7d7,0xe69d9d];
  let hash = 0;
  for (const c of id) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  const outfit = material(colors[hash % colors.length]);
  const body = sphere(.58, outfit, 0, .93, 0, group);
  body.scale.set(1, 1.18, .8);
  sphere(.39, cream, 0, 1.72, 0, group);
  sphere(.1, dark, -.14, 1.76, -.35, group);
  sphere(.1, dark, .14, 1.76, -.35, group);
  sphere(.21, outfit, -.64, 1.02, 0, group);
  sphere(.21, outfit, .64, 1.02, 0, group);
  sphere(.25, dark, -.3, .25, 0, group);
  sphere(.25, dark, .3, .25, 0, group);
  scene.add(group);
  return {group, target: new THREE.Vector3()};
}
function tracer(shot) {
  const geometry = new THREE.BufferGeometry().setFromPoints(
    [new THREE.Vector3(...shot.start), new THREE.Vector3(...shot.end)]);
  const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({color: shot.hit ? 0xffe69a : 0xffffff, transparent:true, opacity:.9}));
  scene.add(line);
  tracers.push({line, born: performance.now()});
  if (shot.from === session?.id && shot.hit) {
    $("hit-marker").style.opacity = "1";
    setTimeout(() => $("hit-marker").style.opacity = "0", 180);
  }
}
function displayToast(text, duration=2500) {
  $("toast").textContent = text;
  $("toast").style.opacity = text ? "1" : "0";
  toastUntil = performance.now() + duration;
}
function updateState(data) {
  state = data;
  const me = data.players.find(p => p.id === session.id);
  if (!me) return;
  if (firstState) { ownPosition.set(me.x,1.5,me.z); firstState = false; }
  $("health-number").textContent = me.health;
  $("health-fill").style.width = `${me.health}%`;
  $("health-fill").style.background = me.health <= 34 ? "#ff947f" : "#a7e8ba";
  $("respawn").hidden = me.health > 0;
  $("countdown").textContent = Math.ceil(me.respawn);
  const present = new Set();
  for (const p of data.players) {
    if (p.id === session.id) continue;
    present.add(p.id);
    if (!players.has(p.id)) players.set(p.id, avatar(p.id));
    const other = players.get(p.id);
    other.target.set(p.x, 0, p.z);
    if (!other.initialized) { other.group.position.copy(other.target); other.initialized = true; }
    other.group.rotation.y = -p.yaw;
    other.group.visible = p.health > 0;
  }
  for (const [id, other] of players) if (!present.has(id)) { scene.remove(other.group); players.delete(id); }
  const scores = $("scores");
  scores.replaceChildren();
  [...data.players].sort((a,b) => b.score-a.score || a.deaths-b.deaths).forEach((p,i) => {
    const row = document.createElement("div"); row.className = "score-row";
    const rank = document.createElement("span"); rank.className = "rank"; rank.textContent = String(i+1).padStart(2,"0");
    const name = document.createElement("span"); name.className = "player-name"; name.textContent = p.name + (p.id === session.id ? " (you)" : "");
    const score = document.createElement("strong"); score.textContent = p.score;
    row.append(rank,name,score); scores.append(row);
  });
  for (const shot of data.shots) if (!seenShots.has(shot.id)) { seenShots.add(shot.id); tracer(shot); }
  if (seenShots.size > 200) { const ids = [...seenShots]; ids.slice(0,100).forEach(id => seenShots.delete(id)); }
  if (data.message && data.message !== updateState.lastMessage) { displayToast(data.message, 3000); updateState.lastMessage = data.message; }
  if (!data.message) updateState.lastMessage = "";
}
async function request(path, data, current = session) {
  const options = {headers: {}, cache: "no-store", signal: AbortSignal.timeout(6000)};
  if (current) { options.headers["X-Room"] = current.room; options.headers["X-Player"] = current.token; }
  if (data) { options.method = "POST"; options.headers["Content-Type"] = "application/json"; options.body = JSON.stringify(data); }
  const response = await fetch(path, options);
  const result = await response.json();
  if (!response.ok) { const error = new Error(result.error || "Server error."); error.status = response.status; throw error; }
  return result;
}
async function startRoom(create) {
  const name = $("name").value.trim();
  const room = create ? "" : $("room").value.trim().toUpperCase();
  if (!name || (!create && !room)) { $("error").textContent = !name ? "Choose a nickname first." : "Enter your friend's room code."; return; }
  $("error").textContent = "";
  $("create").disabled = $("join").disabled = true;
  try {
    session = await request("/api/join", {name, room}, null);
    leaving = false; firstState = true; inputSeq = 0; fire = 0; seenShots.clear(); state = null;
    yaw = 0; pitch = 0;
    $("room-code").textContent = session.room;
    $("lobby").hidden = true; $("hud").hidden = false; $("focus").hidden = false;
    history.replaceState(null, "", `/?room=${encodeURIComponent(session.room)}`);
    lastStateOk = performance.now();
    inputLoop(session); stateLoop(session);
  } catch (error) { $("error").textContent = error.message || "Could not connect to the server."; }
  finally { $("create").disabled = $("join").disabled = false; }
}
function endRoom(message) {
  session = null; leaving = true; firing = false; keys.clear();
  if (document.pointerLockElement) document.exitPointerLock();
  for (const other of players.values()) scene.remove(other.group);
  players.clear();
  $("hud").hidden = true; $("lobby").hidden = false;
  $("error").textContent = message || "";
}
async function inputLoop(current) {
  while (session === current && !leaving) {
    const active = document.pointerLockElement === renderer.domElement;
    const moveX = active ? Number(keys.has("KeyD")) - Number(keys.has("KeyA")) : 0;
    const moveZ = active ? Number(keys.has("KeyW")) - Number(keys.has("KeyS")) : 0;
    if (active && firing && performance.now() - lastShotAt >= 250) { fire++; lastShotAt = performance.now(); }
    try { await request("/api/input", {seq: ++inputSeq, yaw, pitch, moveX, moveZ, fire}, current); }
    catch (error) { if (error.status === 401 && session === current) endRoom(error.message); }
    await new Promise(resolve => setTimeout(resolve, 75));
  }
}
async function stateLoop(current) {
  while (session === current && !leaving) {
    try {
      const data = await request("/api/state", null, current);
      if (session === current) { lastStateOk = performance.now(); updateState(data); }
    } catch (error) {
      if (error.status === 401 && session === current) endRoom(error.message);
      else if (session === current && performance.now()-lastStateOk > 2000) displayToast("Connection interrupted. Reconnecting…", 1500);
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}
$("create").addEventListener("click", () => startRoom(true));
$("join").addEventListener("click", () => startRoom(false));
$("room").value = (new URLSearchParams(location.search).get("room") || "").toUpperCase().slice(0,5);
$("capture").addEventListener("click", () => renderer.domElement.requestPointerLock());
document.addEventListener("pointerlockchange", () => {
  if (!session) return;
  const locked = document.pointerLockElement === renderer.domElement;
  $("focus").hidden = locked;
  if (!locked) { keys.clear(); firing = false; }
});
document.addEventListener("pointerlockerror", () => displayToast("Mouse capture failed. Try clicking Let's go again."));
document.addEventListener("mousemove", event => {
  if (document.pointerLockElement !== renderer.domElement) return;
  yaw += event.movementX * .0025;
  pitch = Math.max(-1.3, Math.min(1.3, pitch - event.movementY * .0025));
});
document.addEventListener("keydown", event => {
  if (document.pointerLockElement !== renderer.domElement) return;
  if (["KeyW","KeyA","KeyS","KeyD"].includes(event.code)) { event.preventDefault(); keys.add(event.code); }
});
document.addEventListener("keyup", event => keys.delete(event.code));
document.addEventListener("mousedown", event => { if (event.button === 0 && document.pointerLockElement === renderer.domElement) firing = true; });
document.addEventListener("mouseup", event => { if (event.button === 0) firing = false; });
window.addEventListener("blur", () => { keys.clear(); firing = false; });
$("leave").addEventListener("click", async () => {
  const old = session;
  if (!old) return;
  leaving = true;
  try { await request("/api/leave", {}, old); }
  catch { /* A disconnected player is automatically removed by the server. */ }
  endRoom("");
});
$("copy").addEventListener("click", async () => {
  const url = `${location.origin}/?room=${encodeURIComponent(session.room)}`;
  try { await navigator.clipboard.writeText(url); displayToast("Invite link copied!"); }
  catch { displayToast(`Share this page and room code ${session.room}`, 5000); }
});
window.addEventListener("resize", () => { camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth,innerHeight); });
function render() {
  requestAnimationFrame(render);
  const dt = Math.min(clock.getDelta(), .1);
  if (session && state) {
    const me = state.players.find(p => p.id === session.id);
    if (me) {
      ownPosition.lerp(new THREE.Vector3(me.x,1.5,me.z), 1-Math.exp(-dt*14));
      camera.position.copy(ownPosition);
      camera.rotation.set(pitch, -yaw, 0, "YXZ");
    }
    for (const p of players.values()) p.group.position.lerp(p.target, 1-Math.exp(-dt*12));
    blaster.visible = true;
  } else {
    blaster.visible = false;
    const time = performance.now() * .00012;
    camera.position.set(Math.sin(time)*29, 11, Math.cos(time)*29);
    camera.lookAt(0, 1, 0);
  }
  for (let i=tracers.length-1;i>=0;i--) {
    const t = (performance.now()-tracers[i].born)/200;
    if (t >= 1) { scene.remove(tracers[i].line); tracers[i].line.geometry.dispose(); tracers[i].line.material.dispose(); tracers.splice(i,1); }
    else tracers[i].line.material.opacity = 1-t;
  }
  if (toastUntil && performance.now() > toastUntil) { $("toast").style.opacity = "0"; toastUntil = 0; }
  renderer.render(scene,camera);
}
render();
