import * as THREE from "three";
import { OrbitControls } from "three/addons/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/CSS2DRenderer.js";

// Điện thoại: giảm tải đồ họa cho mượt
const MOBILE = matchMedia("(pointer: coarse)").matches || innerWidth < 800;
// Mã truy cập (khi chạy server với --lan): lấy từ ?key=... rồi nhớ lại
const KEY = new URLSearchParams(location.search).get("key") || localStorage.getItem("officeKey") || "";
if (KEY) localStorage.setItem("officeKey", KEY);
const keyQ = KEY ? `?key=${encodeURIComponent(KEY)}` : "";

// ---------------- Nhân viên (các con claw) ----------------
const TEAM = {
  manager: { name: "An", role: "Trưởng nhóm", color: "#d97757", cow: [0, -6.5], rot: 0, cowScale: 1.25 },
  // dev bên trái (xa → gần giữa), sáng tạo bên phải (gần giữa → xa)
  debugger: { name: "Bọ", role: "Debug lỗi", color: "#e63946" },
  "web-dev": { name: "Nam", role: "Dev web", color: "#38bdf8" },
  "luau-gui": { name: "Mi", role: "Dev Luau GUI", color: "#ff9f43" },
  "luau-logic": { name: "Khoa", role: "Dev Luau logic", color: "#4c8dff" },
  "video-editor": { name: "Vy", role: "Editor video", color: "#ff5d8f" },
  "image-maker": { name: "Hoa", role: "Designer", color: "#f4c542" },
  "idea-davinci": { name: "Leo", role: "Ý tưởng video & logo", color: "#c8a165" },
  "idea-picasso": { name: "Cubi", role: "Ý tưởng video & logo", color: "#4f7cff" },
  researcher: { name: "Tra", role: "Tra cứu hình ảnh", color: "#2ec4b6" },
};
// xếp 10 con bò thành hàng cong trước mặt bò trưởng nhóm, cách đều nhau, đầu bò quay ra ngoài
{
  const row = Object.keys(TEAM).filter((k) => k !== "manager");
  row.forEach((k, i) => {
    const x = (i - (row.length - 1) / 2) * 3, z = 1.5 - 0.035 * x * x;
    TEAM[k].cow = [x, z];
    TEAM[k].rot = Math.atan2(-(z + 6.5), x) + (i % 2 ? 0.2 : -0.2);
    TEAM[k].cowScale = 1;
  });
}
const STATE_TEXT = { idle: "Rảnh", working: "Đang làm", thinking: "Đang nghĩ", waiting: "Chờ team" };

// ---------------- Khung cảnh ----------------
const stage = document.getElementById("stage");
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, MOBILE ? 1.5 : 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
Object.assign(labelRenderer.domElement.style, { position: "absolute", top: "0", left: "0", pointerEvents: "none" });
stage.appendChild(labelRenderer.domElement);

const HORIZON = new THREE.Color("#cfe6f5");
const scene = new THREE.Scene();
scene.background = HORIZON;
scene.fog = new THREE.Fog(HORIZON, 35, 140);

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 800);
camera.position.set(0, 13, 21);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.5, -2.5);
if (MOBILE) { camera.position.set(0, 17, 22); controls.target.set(0, 0.5, -2.5); } // điện thoại: đứng gần hơn
controls.enableDamping = true;
controls.minDistance = 4; controls.maxDistance = 60;
controls.maxPolarAngle = Math.PI * 0.48;

scene.add(new THREE.HemisphereLight("#fff8e7", "#5d7a3a", 1.2));
const sun = new THREE.DirectionalLight("#fff1d6", 2.0);
sun.position.set(-14, 20, 10);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(MOBILE ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 18, bottom: -18, far: 70 });
scene.add(sun);

const uTime = { value: 0 };
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
function box(w, h, d, material, x = 0, y = 0, z = 0, parent = scene) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof material === "string" ? mat(material) : material);
  m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
}
function canvasTex(w, h, draw) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d"); draw(g, c);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.userData = { canvas: c, ctx: g }; return t;
}
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// địa hình: phẳng ở giữa, đồi thoai thoải ra xa
function terrainH(x, z) {
  const r = Math.hypot(x, z);
  const k = THREE.MathUtils.smoothstep(r, 16, 40);
  return k * (Math.sin(x * 0.045) * Math.cos(z * 0.05) * 3.2 + Math.sin(x * 0.12 + z * 0.07) * 1.1 + Math.cos(z * 0.09 - x * 0.03) * 1.5);
}

// bầu trời
{
  const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color("#3f8fe0") }, bottom: { value: HORIZON } },
    vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 top; uniform vec3 bottom; varying vec3 vP;
      void main(){ float h = clamp(normalize(vP).y*2.2, 0.0, 1.0); gl_FragColor = vec4(mix(bottom, top, pow(h,0.7)), 1.0); }`,
  }));
  scene.add(sky);
  const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(14, 24, 16), new THREE.MeshBasicMaterial({ color: "#fff6cf", fog: false }));
  sunDisc.position.set(-160, 190, -380); scene.add(sunDisc);
}

// mặt đất
{
  const geo = new THREE.PlaneGeometry(700, 700, 220, 220);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, colors = [];
  const c1 = new THREE.Color("#6fae3e"), c2 = new THREE.Color("#8cc04f"), tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, terrainH(x, z));
    tmp.copy(c1).lerp(c2, 0.5 + 0.5 * Math.sin(x * 0.2) * Math.cos(z * 0.17));
    colors.push(tmp.r, tmp.g, tmp.b);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  ground.receiveShadow = true; scene.add(ground);
}

// cỏ đung đưa theo gió (instanced + shader)
{
  const N = MOBILE ? 9000 : 26000, R = MOBILE ? 38 : 48;
  const blade = new THREE.ConeGeometry(0.045, 0.55, 3, 1); blade.translate(0, 0.275, 0);
  const shade = new Float32Array(N);
  const grassMat = new THREE.ShaderMaterial({
    uniforms: { uTime, fogColor: { value: HORIZON } },
    vertexShader: `
      uniform float uTime; attribute float aShade; varying float vH; varying float vShade; varying float vDist;
      void main(){
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        float h = clamp(position.y / 0.55, 0.0, 1.0);
        float w = sin(uTime*1.7 + wp.x*0.33 + wp.z*0.21)*0.6 + sin(uTime*3.3 + wp.x*1.1)*0.18;
        wp.x += w*h*h*0.28; wp.z += w*h*h*0.1;
        vH = h; vShade = aShade; vDist = length(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform vec3 fogColor; varying float vH; varying float vShade; varying float vDist;
      void main(){
        vec3 c = mix(vec3(0.22,0.42,0.12), vec3(0.62,0.82,0.32), vH) * vShade;
        c = mix(c, fogColor, smoothstep(35.0, 75.0, vDist));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const grass = new THREE.InstancedMesh(blade, grassMat, N);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    const r = Math.sqrt(rnd()) * R, a = rnd() * Math.PI * 2;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    p.set(x, terrainH(x, z) - 0.02, z);
    q.setFromEuler(e.set((rnd() - 0.5) * 0.4, rnd() * Math.PI, (rnd() - 0.5) * 0.4));
    const sc = 0.6 + rnd() * 0.9; s.set(sc, sc * (0.7 + rnd() * 0.8), sc);
    grass.setMatrixAt(i, m4.compose(p, q, s));
    shade[i] = 0.75 + rnd() * 0.45;
  }
  blade.setAttribute("aShade", new THREE.InstancedBufferAttribute(shade, 1));
  grass.frustumCulled = false;
  scene.add(grass);

  // hoa dại
  const F = 1600;
  const flowers = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 6, 4), new THREE.MeshLambertMaterial(), F);
  const pal = ["#ffffff", "#ffe35c", "#c79bff", "#ff8fb1", "#fff2a8"].map((c) => new THREE.Color(c));
  for (let i = 0; i < F; i++) {
    const r = 3 + Math.sqrt(rnd()) * 45, a = rnd() * Math.PI * 2;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    flowers.setMatrixAt(i, m4.compose(p.set(x, terrainH(x, z) + 0.35 + rnd() * 0.2, z), q.identity(), s.setScalar(0.8 + rnd() * 0.6)));
    flowers.setColorAt(i, pal[(rnd() * pal.length) | 0]);
  }
  scene.add(flowers);
}

// cây, đồi xa, mây
const treeMat = mat("#4f8a32"), trunkMat = mat("#7a5232");
for (let i = 0; i < 40; i++) {
  const r = 32 + rnd() * 110, a = rnd() * Math.PI * 2;
  const x = Math.cos(a) * r, z = Math.sin(a) * r, y = terrainH(x, z), sc = 1 + rnd() * 1.4;
  const t = new THREE.Group(); t.position.set(x, y, z); t.scale.setScalar(sc); scene.add(t);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 2, 6), trunkMat); trunk.position.y = 1; t.add(trunk);
  for (let j = 0; j < 3; j++) {
    const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1 - j * 0.2, 0), treeMat);
    leaf.position.set((rnd() - 0.5) * 0.6, 2.4 + j * 0.7, (rnd() - 0.5) * 0.6); leaf.castShadow = true; t.add(leaf);
  }
}
for (let i = 0; i < 14; i++) {
  const a = (i / 14) * Math.PI * 2 + rnd() * 0.3, r = 200 + rnd() * 60;
  const hill = new THREE.Mesh(new THREE.SphereGeometry(60 + rnd() * 40, 20, 12), mat(i % 2 ? "#6a9e45" : "#7fb052"));
  hill.position.set(Math.cos(a) * r, -40 - rnd() * 15, Math.sin(a) * r); hill.scale.y = 0.6; scene.add(hill);
}
const clouds = [];
const cloudMat = new THREE.MeshLambertMaterial({ color: "#ffffff", emissive: "#ffffff", emissiveIntensity: 0.35 });
for (let i = 0; i < 16; i++) {
  const c = new THREE.Group();
  for (let j = 0; j < 5; j++) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(3 + rnd() * 3, 12, 8), cloudMat);
    puff.position.set(j * 3.5 - 7, rnd() * 2, rnd() * 3); c.add(puff);
  }
  c.position.set((rnd() - 0.5) * 300, 38 + rnd() * 25, -60 - rnd() * 180);
  c.userData.speed = 0.6 + rnd() * 0.8; scene.add(c); clouds.push(c);
}

// ---------------- Bò sữa ----------------
const spotTex = [0, 1, 2, 3].map((k) => canvasTex(256, 128, (g) => {
  g.fillStyle = "#f7f5f0"; g.fillRect(0, 0, 256, 128);
  g.fillStyle = "#1d1d1f";
  for (let i = 0; i < 7 + k; i++) {
    g.beginPath();
    const cx = rnd() * 256, cy = rnd() * 128, r = 12 + rnd() * 26;
    for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.5) {
      const rr = r * (0.7 + rnd() * 0.5);
      g.lineTo(cx + Math.cos(a) * rr * 1.3, cy + Math.sin(a) * rr);
    }
    g.fill();
  }
}));
const cowWhite = mat("#f7f5f0"), cowPink = mat("#f2a7b0"), cowDark = mat("#1d1d1f"), hornMat = mat("#efe3c2"), hoofMat = mat("#3b2f2a");

function makeCow(scale = 1, bell = false) {
  const root = new THREE.Group(); root.scale.setScalar(scale);
  const bodyMat = new THREE.MeshStandardMaterial({ map: spotTex[(rnd() * 4) | 0], roughness: 0.9 });
  const body = box(2.2, 1.0, 1.05, bodyMat, 0, 1.38, 0, root);
  box(0.5, 0.22, 0.5, cowPink, -0.45, 0.82, 0, root); // bầu sữa
  const legs = [];
  for (const [x, z] of [[0.78, 0.33], [0.78, -0.33], [-0.78, 0.33], [-0.78, -0.33]]) {
    const pivot = new THREE.Group(); pivot.position.set(x, 0.92, z); root.add(pivot);
    box(0.24, 0.82, 0.24, cowWhite, 0, -0.41, 0, pivot);
    box(0.26, 0.12, 0.26, hoofMat, 0, -0.86, 0, pivot);
    legs.push(pivot);
  }
  const head = new THREE.Group(); head.position.set(1.1, 1.62, 0); root.add(head);
  box(0.4, 0.4, 0.5, cowWhite, 0.15, 0, 0, head);
  box(0.6, 0.55, 0.6, cowWhite, 0.5, 0.05, 0, head);
  box(0.24, 0.32, 0.58, cowPink, 0.86, -0.08, 0, head);
  box(0.03, 0.06, 0.06, cowDark, 0.99, -0.04, 0.14, head);
  box(0.03, 0.06, 0.06, cowDark, 0.99, -0.04, -0.14, head);
  for (const s of [-1, 1]) {
    box(0.08, 0.1, 0.04, cowDark, 0.74, 0.14, 0.3 * s, head);
    const ear = box(0.12, 0.08, 0.26, cowDark, 0.4, 0.22, 0.4 * s, head); ear.rotation.x = 0.3 * s;
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.2, 6), hornMat);
    horn.position.set(0.45, 0.42, 0.2 * s); horn.rotation.x = -0.4 * s; head.add(horn);
  }
  if (bell) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 0.16, 10), mat("#e8b83a", { metalness: 0.6, roughness: 0.3 }));
    b.position.set(0.15, -0.32, 0); head.add(b);
    box(0.06, 0.06, 0.55, "#b5452f", 0.15, -0.2, 0, head);
  }
  const tail = new THREE.Group(); tail.position.set(-1.1, 1.75, 0); root.add(tail);
  box(0.06, 0.7, 0.06, cowWhite, 0, -0.35, 0, tail);
  box(0.12, 0.18, 0.12, cowDark, 0, -0.75, 0, tail);
  return { root, body, head, tail, legs, phase: rnd() * 10, graze: rnd() * 6, backY: 1.88 };
}

function animateCow(c, t, dt, walking = false) {
  c.tail.rotation.x = Math.sin(t * 2.2 + c.phase) * 0.45;
  c.graze -= dt;
  if (c.graze < -4) c.graze = 4 + rnd() * 8;
  const down = c.graze < 0 || c.forceGraze;
  const target = walking ? -0.05 : down ? -0.85 + Math.sin(t * 7) * 0.05 : Math.sin(t * 0.7 + c.phase) * 0.1;
  c.head.rotation.z += (target - c.head.rotation.z) * Math.min(1, dt * 3);
  c.head.rotation.y = down ? 0 : Math.sin(t * 0.4 + c.phase) * 0.25;
  c.body.scale.y = 1 + Math.sin(t * 2 + c.phase) * 0.012;
  c.legs.forEach((l, i) => {
    const sw = walking ? Math.sin(t * 7 + c.phase + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.45 : 0;
    l.rotation.z += (sw - l.rotation.z) * Math.min(1, dt * 10);
  });
}

// đàn bò lang thang trên đồng cỏ
const herd = [];
function randomSpot() {
  const r = 19 + rnd() * 48, a = rnd() * Math.PI * 2;
  return new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
}
for (let i = 0; i < (MOBILE ? 12 : 26); i++) {
  const c = makeCow(0.9 + rnd() * 0.25);
  const p = randomSpot();
  c.root.position.set(p.x, terrainH(p.x, p.z), p.z);
  c.root.rotation.y = rnd() * Math.PI * 2;
  c.root.traverse((m) => m.isMesh && (m.castShadow = Math.hypot(p.x, p.z) < 25));
  scene.add(c.root);
  herd.push({ cow: c, target: randomSpot(), mode: rnd() < 0.5 ? "graze" : "walk", timer: 3 + rnd() * 6 });
}

// ---------------- Shader tranh xoáy (cảm hứng "Đêm đầy sao" — Van Gogh) ----------------
const STARRY_FRAG = `
  uniform float uTime; uniform float uSpeed; uniform float uReveal; varying vec2 vUv;
  void main(){
    float t = uTime * uSpeed;
    vec2 p = vUv * 2.6;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      p += 0.32 * vec2(sin(p.y * 2.1 + t * 0.8 + fi), cos(p.x * 1.9 - t * 0.7 + fi * 1.3));
    }
    float s = sin(p.x * 2.5 + p.y * 1.7);
    vec3 col = mix(vec3(0.05, 0.11, 0.34), vec3(0.17, 0.38, 0.76), smoothstep(-1.0, 1.0, s));
    col = mix(col, vec3(0.58, 0.8, 0.97), smoothstep(0.72, 1.0, sin(p.x * 5.0 + p.y * 3.0)) * 0.6);
    col *= 0.84 + 0.16 * sin((p.x * 0.7 + p.y) * 46.0);
    vec2 st[4];
    st[0] = vec2(0.18, 0.72); st[1] = vec2(0.5, 0.84); st[2] = vec2(0.78, 0.55); st[3] = vec2(0.33, 0.35);
    for (int i = 0; i < 4; i++) {
      float d = length(vUv - st[i]);
      float ring = 0.5 + 0.5 * sin(d * 70.0 - t * 4.0 + float(i));
      col += vec3(1.0, 0.86, 0.35) * (0.010 / (d + 0.012) + smoothstep(0.13, 0.0, d) * ring * 0.35);
    }
    col += vec3(1.0, 0.82, 0.3) * smoothstep(0.085, 0.06, length(vUv - vec2(0.86, 0.86)));
    float edge = vUv.x + 0.07 * sin(vUv.y * 22.0);
    if (edge > uReveal) col = vec3(0.94, 0.91, 0.83);
    gl_FragColor = vec4(col, 1.0);
  }`;
const UV_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const starryMat = (reveal = 2) => new THREE.ShaderMaterial({
  uniforms: { uTime, uSpeed: { value: 0.4 }, uReveal: { value: reveal } }, vertexShader: UV_VERT, fragmentShader: STARRY_FRAG,
});

// ---------------- Con claw ----------------
const eyeBlack = mat("#151515");

function makeLaptop(parent, color, z = 0.42) {
  const lap = new THREE.Group(); lap.position.set(0, 0, z); parent.add(lap);
  box(0.46, 0.025, 0.3, "#c8ccd6", 0, 0.012, 0, lap);
  const hinge = new THREE.Group(); hinge.position.set(0, 0.025, 0.15); hinge.rotation.x = 0.25; lap.add(hinge);
  box(0.46, 0.3, 0.02, "#c8ccd6", 0, 0.15, 0, hinge);
  box(0.07, 0.07, 0.01, mat(color, { emissive: color, emissiveIntensity: 0.6 }), 0, 0.16, 0.012, hinge);
  const screenMat = new THREE.MeshStandardMaterial({ color: "#111", emissive: color, emissiveIntensity: 0.05 });
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.26), screenMat);
  scr.position.set(0, 0.155, -0.012); scr.rotation.y = Math.PI; hinge.add(scr);
  return screenMat;
}

function textSprite(text, color) {
  const tex = canvasTex(128, 64, (g) => {
    g.font = "bold 40px monospace"; g.textAlign = "center"; g.textBaseline = "middle";
    g.shadowColor = color; g.shadowBlur = 10; g.fillStyle = color; g.fillText(text, 64, 32);
  });
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
  sp.scale.set(0.5, 0.25, 1); return sp;
}

// ---- họa tiết thân cho từng nghề ----
const parchmentTex = () => canvasTex(256, 192, (g) => { // giấy da + phác thảo kiểu sổ tay Da Vinci
  g.fillStyle = "#e8d5a8"; g.fillRect(0, 0, 256, 192);
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(140,100,50,${0.04 + rnd() * 0.06})`; g.beginPath(); g.arc(rnd() * 256, rnd() * 192, 6 + rnd() * 30, 0, 7); g.fill(); }
  g.strokeStyle = "#6b4a2a"; g.lineWidth = 2;
  g.beginPath(); g.arc(128, 96, 66, 0, 7); g.stroke(); g.strokeRect(66, 34, 124, 124);
  g.lineWidth = 1; g.font = "italic 13px serif"; g.fillStyle = "#6b4a2a";
  g.save(); g.translate(256, 0); g.scale(-1, 1); // chữ viết ngược như gương
  for (let i = 0; i < 6; i++) g.fillText("studio della natura", 10 + (i % 2) * 110, 20 + i * 30);
  g.restore();
});
const cubistTex = () => canvasTex(256, 192, (g) => { // mảng màu lập thể + áo sọc Breton
  const pal = ["#e9a23b", "#3a6ea5", "#d9735b", "#c9c1a8", "#6b8f71", "#24315e", "#f2e3c6"];
  g.fillStyle = "#c9c1a8"; g.fillRect(0, 0, 256, 192);
  for (let i = 0; i < 16; i++) {
    g.fillStyle = pal[(rnd() * pal.length) | 0]; g.strokeStyle = "#141414"; g.lineWidth = 3;
    g.beginPath(); const cx = rnd() * 256, cy = rnd() * 120;
    for (let k = 0; k < 3 + ((rnd() * 3) | 0); k++) g.lineTo(cx + (rnd() - 0.5) * 120, cy + (rnd() - 0.5) * 90);
    g.closePath(); g.fill(); g.stroke();
  }
  for (let y = 120; y < 192; y += 16) { g.fillStyle = "#f4f1ea"; g.fillRect(0, y, 256, 8); g.fillStyle = "#1e2a55"; g.fillRect(0, y + 8, 256, 8); }
});
const ladybugTex = () => canvasTex(256, 192, (g) => { // bọ rùa đỏ chấm đen
  g.fillStyle = "#d62828"; g.fillRect(0, 0, 256, 192); g.fillStyle = "#151515";
  for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(20 + rnd() * 216, 20 + rnd() * 152, 12 + rnd() * 10, 0, 7); g.fill(); }
});
const LOOK = {
  manager: { body: "#d97757" },
  "luau-logic": { body: "#16213e", eye: "#5cc8ff", jaw: "#4c8dff" },
  "luau-gui": { body: "#ff9f43", limb: "#e07b1a", jaw: "#fff3e0" },
  "web-dev": { body: "#0f172a", eye: "#38bdf8" },
  "video-editor": { body: "#e0457b" },
  "image-maker": { body: () => starryMat(), limb: "#1d3b78", jaw: "#f4c542" },
  "idea-davinci": { body: () => new THREE.MeshStandardMaterial({ map: parchmentTex(), roughness: 1 }), limb: "#8a6a43", jaw: "#6b4f2e" },
  "idea-picasso": { body: () => new THREE.MeshStandardMaterial({ map: cubistTex(), roughness: 0.9, flatShading: true }), limb: "#24315e", jaw: "#e9a23b" },
  debugger: { body: () => new THREE.MeshStandardMaterial({ map: ladybugTex(), roughness: 0.5 }), limb: "#151515", jaw: "#151515" },
  researcher: { body: "#1f7a72", jaw: "#9ff0e6" },
};

// chữ/ký hiệu bay vòng quanh claw, hiện rõ khi đang làm
function orbiters(root, labels, color, r = 0.75, y = 0.78) {
  const sps = labels.map((l) => { const sp = textSprite(l, color); root.add(sp); return sp; });
  return (t, working, dt) => sps.forEach((sp, i) => {
    const a = t * 1.1 + (i / sps.length) * Math.PI * 2;
    sp.position.set(Math.cos(a) * r, y + Math.sin(t * 2 + i) * 0.12, Math.sin(a) * r * 0.6);
    sp.material.opacity += ((working ? 1 : 0) - sp.material.opacity) * Math.min(1, dt * 4);
  });
}
function gear(r, teeth, m) {
  const g = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.05, 20), m); disc.rotation.x = Math.PI / 2; g.add(disc);
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    const tt = box(0.06, 0.06, 0.05, m, Math.cos(a) * (r + 0.02), Math.sin(a) * (r + 0.02), 0, g); tt.rotation.z = a;
  }
  const hole = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.3, r * 0.3, 0.06, 12), mat("#3a2a18")); hole.rotation.x = Math.PI / 2; g.add(hole);
  return g;
}
// sổ/sách mở đặt trước mặt claw, trang hướng về phía người xem
function openBook(root, coverColor, w = 256, h = 160) {
  const tex = canvasTex(w, h, () => {});
  const book = new THREE.Group(); book.position.set(0, 0.2, 0.52); book.rotation.x = 0.9; root.add(book);
  box(0.58, 0.03, 0.38, coverColor, 0, -0.02, 0, book);
  const page = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.34), new THREE.MeshBasicMaterial({ map: tex }));
  page.rotation.x = -Math.PI / 2; page.position.y = 0.002; book.add(page);
  return { book, tex, ctx: tex.userData.ctx };
}

function makeClaw(key, cfg, parent) {
  const root = new THREE.Group(); parent.add(root);
  const body = new THREE.Group(); root.add(body);
  const x = { extras: () => {}, jaws: [] };
  const look = LOOK[key] || { body: cfg.color };

  const bodyMat = typeof look.body === "function" ? look.body() : mat(look.body);
  const limbMat = look.limb ? mat(look.limb) : bodyMat;
  box(0.9, 0.6, 0.56, bodyMat, 0, 0.42, 0, body);
  for (const [lx, lz] of [[-0.3, 0.16], [-0.1, 0.16], [0.1, 0.16], [0.3, 0.16], [-0.3, -0.16], [0.3, -0.16]])
    box(0.1, 0.13, 0.1, look.leg ? mat(look.leg) : limbMat, lx, 0.065, lz, body);

  // mắt
  const eyeMat = look.eye ? new THREE.MeshBasicMaterial({ color: look.eye }) : eyeBlack;
  const lensEye = (s, len, barrelColor, glassColor) => {
    const g = new THREE.Group(); g.position.set(0.18 * s, 0.52, 0.29); body.add(g);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, len, 16), mat(barrelColor)); barrel.rotation.x = Math.PI / 2; barrel.position.z = len / 2 - 0.04; g.add(barrel);
    const glass = new THREE.Mesh(new THREE.CircleGeometry(0.065, 16), new THREE.MeshStandardMaterial({ color: "#1a2a55", emissive: glassColor, emissiveIntensity: 0.6, metalness: 0.8, roughness: 0.15 }));
    glass.position.z = len - 0.039; g.add(glass);
    return g;
  };
  const eyes = [-1, 1].map((s) => {
    if (key === "video-editor") return lensEye(s, 0.08, "#222", "#4a7bff"); // mắt ống kính máy quay
    if (key === "researcher") return lensEye(s, 0.2, "#22443f", "#6effe0"); // mắt ống nhòm
    if (key === "idea-picasso") { // hai mắt lệch nhau kiểu lập thể
      const e = s < 0 ? box(0.14, 0.14, 0.02, eyeBlack, -0.2, 0.56, 0.285, body) : box(0.06, 0.2, 0.02, eyeBlack, 0.17, 0.47, 0.285, body);
      if (s > 0) e.rotation.z = 0.35;
      return e;
    }
    return box(0.09, 0.17, 0.02, eyeMat, 0.17 * s, 0.52, 0.285, body);
  });

  // tay + càng
  const arms = [-1, 1].map((s) => {
    const pivot = new THREE.Group(); pivot.position.set(0.45 * s, 0.42, 0); body.add(pivot);
    box(0.2, 0.12, 0.12, limbMat, 0.1 * s, 0, 0, pivot);
    const claw = new THREE.Group(); claw.position.set(0.22 * s, 0, 0); pivot.add(claw);
    if (key === "web-dev") { // càng hình < > như thẻ HTML
      const cm = new THREE.MeshBasicMaterial({ color: "#38bdf8" });
      for (const d of [1, -1]) {
        const b = box(0.16, 0.045, 0.08, cm, 0.06 * s, 0.045 * d, 0, claw);
        b.rotation.z = -0.75 * d * s;
      }
    } else {
      const jm = look.jaw ? mat(look.jaw) : limbMat;
      const up = new THREE.Group(), lo = new THREE.Group();
      up.position.y = 0.035; lo.position.y = -0.035; claw.add(up, lo);
      box(0.17, 0.055, 0.11, jm, 0.085 * s, 0, 0, up);
      box(0.17, 0.055, 0.11, jm, 0.085 * s, 0, 0, lo);
      x.jaws.push({ up, lo, s });
    }
    pivot.userData.claw = claw;
    return pivot;
  });

  // ---- phụ kiện theo nghề ----
  let screenMat = null;
  if (key === "manager") {
    const crown = new THREE.Group(); crown.position.set(0, 0.76, 0); body.add(crown);
    const gold = mat("#f2c230", { metalness: 0.7, roughness: 0.3 });
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 16, 1, true), gold); ring.material.side = THREE.DoubleSide; crown.add(ring);
    for (let i = 0; i < 5; i++) {
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 6), gold);
      const a = (i / 5) * Math.PI * 2; sp.position.set(Math.cos(a) * 0.19, 0.11, Math.sin(a) * 0.19); crown.add(sp);
    }
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.04), mat("#e63946", { emissive: "#e63946", emissiveIntensity: 0.4 }));
    gem.position.set(0, 0, 0.2); crown.add(gem);
    box(0.08, 0.2, 0.02, "#b5232f", 0, 0.28, 0.29, body);
    screenMat = makeLaptop(root, cfg.color);
    x.extras = (t, st) => { crown.rotation.y = st === "working" ? t * 1.5 : Math.sin(t * 0.6) * 0.2; };
  }

  if (key === "video-editor") {
    const stripes = canvasTex(256, 32, (g) => {
      g.fillStyle = "#111"; g.fillRect(0, 0, 256, 32); g.fillStyle = "#fff";
      for (let i = -2; i < 12; i++) { g.beginPath(); g.moveTo(i * 26, 32); g.lineTo(i * 26 + 13, 32); g.lineTo(i * 26 + 26, 0); g.lineTo(i * 26 + 13, 0); g.fill(); }
    });
    const sm = new THREE.MeshStandardMaterial({ map: stripes });
    box(0.92, 0.07, 0.58, sm, 0, 0.75, 0, body);
    const hinge = new THREE.Group(); hinge.position.set(-0.45, 0.79, 0); body.add(hinge);
    box(0.92, 0.07, 0.58, sm, 0.46, 0.035, 0, hinge);
    // cuộn phim trong càng
    const reels = arms.map((arm, i) => {
      const s = i ? 1 : -1, r = new THREE.Group();
      r.position.set(0.3 * s, 0, 0); arm.userData.claw.add(r);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.04, 20), mat("#b9bec9", { metalness: 0.7, roughness: 0.3 }));
      disc.rotation.x = Math.PI / 2; r.add(disc);
      for (let k = 0; k < 4; k++) {
        const h = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 10), mat("#333"));
        h.rotation.x = Math.PI / 2; const a = (k / 4) * Math.PI * 2; h.position.set(Math.cos(a) * 0.08, Math.sin(a) * 0.08, 0); r.add(h);
      }
      return r;
    });
    // dải phim bay vòng
    const strip = new THREE.Group(); strip.position.y = 0.5; root.add(strip);
    const frameMat = new THREE.MeshStandardMaterial({ color: "#1a1a1a", emissive: "#ff5d8f", emissiveIntensity: 0.25, transparent: true, opacity: 0 });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.01), frameMat);
      f.position.set(Math.cos(a) * 0.85, 0, Math.sin(a) * 0.85); f.rotation.y = -a + Math.PI / 2; strip.add(f);
    }
    screenMat = makeLaptop(root, cfg.color);
    x.extras = (t, st, dt) => {
      const working = st === "working";
      const clap = working ? Math.pow(Math.abs(Math.sin(t * 3.2)), 8) : 0;
      hinge.rotation.z = 0.55 * (1 - clap) * (working ? 1 : 0.15);
      reels.forEach((r, i) => (r.rotation.z += dt * (working ? 6 : 0.3) * (i ? 1 : -1)));
      strip.rotation.y = t * 0.9; strip.position.y = 0.5 + Math.sin(t * 1.5) * 0.08;
      frameMat.opacity += ((working ? 0.95 : 0) - frameMat.opacity) * Math.min(1, dt * 4);
    };
  }

  if (key === "image-maker") {
    // vương miện hoa hướng dương
    const sunflower = new THREE.Group(); sunflower.position.set(0, 0.77, 0); body.add(sunflower);
    const center = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.06, 16), mat("#5a3416")); sunflower.add(center);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const petal = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), mat(i % 2 ? "#f4c542" : "#f7a823"));
      petal.scale.set(1.2, 0.25, 0.5); petal.position.set(Math.cos(a) * 0.19, 0, Math.sin(a) * 0.19); petal.rotation.y = -a; sunflower.add(petal);
    }
    // cọ vẽ trong càng phải
    const brush = new THREE.Group(); brush.position.set(0.22, 0.02, 0.05); arms[1].userData.claw.add(brush); brush.rotation.z = 0.9;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.02, 0.4, 8), mat("#a0522d")); handle.position.y = 0.12; brush.add(handle);
    const tipMat = mat("#f4c542");
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.1, 8), tipMat); tip.position.y = 0.36; brush.add(tip);
    // giá vẽ với bức tranh đang vẽ dở
    const easel = new THREE.Group(); easel.position.set(0.85, 0, 0.05); easel.rotation.y = -0.35; root.add(easel);
    const wood = mat("#8b5a2b");
    for (const [lx, rz] of [[-0.2, 0.15], [0.2, -0.15]]) { const l = box(0.04, 0.85, 0.04, wood, lx, 0.4, 0, easel); l.rotation.z = rz; }
    const back = box(0.04, 0.85, 0.04, wood, 0, 0.4, -0.18, easel); back.rotation.x = 0.35;
    const art = starryMat(0); art.uniforms.uSpeed.value = 0.25;
    const canvasMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.46), art);
    canvasMesh.position.set(0, 0.6, 0.04); easel.add(canvasMesh);
    box(0.64, 0.5, 0.02, "#e9e1cf", 0, 0.6, 0.02, easel);
    // hạt màu bắn ra khi vẽ
    const drops = Array.from({ length: 18 }, () => {
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 4), new THREE.MeshBasicMaterial({ color: "#fff", transparent: true }));
      d.visible = false; root.add(d); return { d, life: 0, v: new THREE.Vector3() };
    });
    const paints = ["#f4c542", "#2b5fc9", "#7fb8ff", "#f7a823", "#ffffff", "#163a8a"].map((c) => new THREE.Color(c));
    let reveal = 0, spawn = 0;
    const tipWorld = new THREE.Vector3();
    x.extras = (t, st, dt) => {
      const working = st === "working";
      bodyMat.uniforms.uSpeed.value += ((working ? 1.6 : 0.35) - bodyMat.uniforms.uSpeed.value) * Math.min(1, dt * 2);
      sunflower.rotation.y += dt * (working ? 1.2 : 0.25);
      if (working) { reveal += dt * 0.09; if (reveal > 1.25) reveal = 0; }
      art.uniforms.uReveal.value = reveal;
      tipMat.color.copy(paints[Math.floor(t * 1.5) % paints.length]);
      spawn -= dt;
      if (working && spawn < 0) {
        spawn = 0.07;
        const p = drops.find((q) => q.life <= 0);
        if (p) {
          tip.getWorldPosition(tipWorld); root.worldToLocal(tipWorld);
          p.d.position.copy(tipWorld); p.life = 1; p.d.visible = true;
          p.d.material.color.copy(paints[(rnd() * paints.length) | 0]);
          p.v.set((rnd() - 0.5) * 0.8, 0.6 + rnd() * 0.6, 0.3 + rnd() * 0.5);
        }
      }
      drops.forEach((p) => {
        if (p.life <= 0) return;
        p.life -= dt * 1.1; p.v.y -= dt * 2.2;
        p.d.position.addScaledVector(p.v, dt); p.d.material.opacity = Math.max(0, p.life);
        if (p.life <= 0) p.d.visible = false;
      });
    };
  }

  if (key === "idea-davinci") {
    // mũ nồi đỏ Phục Hưng + râu dài
    const red = mat("#8b1e1e");
    const cap = new THREE.Group(); cap.position.set(0, 0.74, 0); cap.rotation.z = 0.12; body.add(cap);
    cap.add(new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.06, 20), red));
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), red);
    dome.scale.y = 0.55; dome.position.set(0.04, 0.02, 0); cap.add(dome);
    const beardMat = mat("#e7e1d3");
    const beard = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.38, 10), beardMat);
    beard.rotation.x = Math.PI; beard.scale.z = 0.35; beard.position.set(0, 0.25, 0.3); body.add(beard);
    box(0.32, 0.05, 0.04, beardMat, 0, 0.43, 0.3, body); // ria mép
    // bút lông ngỗng ở càng phải
    const quill = new THREE.Group(); quill.position.set(0.22, 0.02, 0.05); quill.rotation.z = 0.8; arms[1].userData.claw.add(quill);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.008, 0.45, 6), mat("#f4efe6")); shaft.position.y = 0.15; quill.add(shaft);
    const feather = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), mat("#f8f4ea")); feather.scale.set(0.5, 2.2, 0.12); feather.position.y = 0.26; quill.add(feather);
    // bánh răng cơ khí phía sau
    const brass = mat("#b08d57", { metalness: 0.6, roughness: 0.4 });
    const g1 = gear(0.16, 10, brass), g2 = gear(0.11, 7, brass);
    g1.position.set(-0.85, 0.62, -0.32); g2.position.set(-0.64, 0.82, -0.32); root.add(g1, g2);
    // máy bay vỗ cánh (ornithopter) bay vòng
    const orni = new THREE.Group(); root.add(orni);
    const wood = mat("#8b6a43"), cloth = new THREE.MeshStandardMaterial({ color: "#efe2c0", side: THREE.DoubleSide });
    const fus = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.3, 6), wood); fus.rotation.x = Math.PI / 2; orni.add(fus);
    const wings = [-1, 1].map((s) => {
      const piv = new THREE.Group(); orni.add(piv);
      const w = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.14), cloth); w.rotation.x = -Math.PI / 2; w.position.x = 0.16 * s; piv.add(w);
      return { piv, s };
    });
    // sổ tay: vẽ dần xoắn ốc vàng + vòng tròn/hình vuông
    const nb = openBook(root, "#6b4a2a");
    let prog = 0, acc = 1;
    const drawPage = () => {
      const g = nb.ctx; g.fillStyle = "#ead9ae"; g.fillRect(0, 0, 256, 160);
      g.strokeStyle = "#7a5a3a"; g.lineWidth = 1; g.beginPath(); g.moveTo(128, 0); g.lineTo(128, 160); g.stroke();
      g.strokeStyle = "#5a3b1e"; g.lineWidth = 2; g.beginPath();
      const maxT = 4 * Math.PI * Math.min(1, prog * 2);
      for (let th = 0; th <= maxT; th += 0.08) { const r = 2 * Math.exp(0.306 * th); g.lineTo(64 + Math.cos(th) * r, 80 - Math.sin(th) * r); }
      g.stroke();
      const p2 = Math.max(0, prog * 2 - 1);
      if (p2 > 0) {
        g.beginPath(); g.arc(192, 80, 46, -Math.PI / 2, -Math.PI / 2 + p2 * Math.PI * 2); g.stroke();
        g.strokeRect(192 - 38 * p2, 80 - 38 * p2, 76 * p2, 76 * p2);
      }
      nb.tex.needsUpdate = true;
    };
    x.extras = (t, st, dt) => {
      const working = st === "working";
      g1.rotation.z += dt * (working ? 2 : 0.3); g2.rotation.z = -g1.rotation.z * (16 / 11);
      const a = t * (working ? 1.2 : 0.5);
      orni.position.set(Math.cos(a) * 0.95, 1.25 + Math.sin(t * 1.7) * 0.1, Math.sin(a) * 0.6); orni.rotation.y = -a;
      wings.forEach(({ piv, s }) => (piv.rotation.z = Math.sin(t * (working ? 18 : 6)) * 0.6 * s));
      acc += dt;
      if (working && acc > 0.1) { acc = 0; prog += 0.012; if (prog > 1.15) prog = 0; drawPage(); }
      else if (acc > 5) { acc = 0; drawPage(); }
    };
  }

  if (key === "idea-picasso") {
    // mảnh hình khối dính trên thân, tách ra khi làm việc (lập thể "vỡ" ra)
    const pal = ["#e9a23b", "#3a6ea5", "#d9735b", "#6b8f71", "#f2e3c6", "#24315e"];
    const shards = Array.from({ length: 7 }, (_, i) => {
      const face = i % 3; // 0 trước, 1 trái, 2 phải
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.22 + rnd() * 0.12, 0.16 + rnd() * 0.1, 0.02), mat(pal[i % pal.length], { flatShading: true }));
      const n = face === 0 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(face === 1 ? -1 : 1, 0, 0);
      const base = face === 0 ? new THREE.Vector3((rnd() - 0.5) * 0.6, 0.22 + rnd() * 0.2, 0.29) : new THREE.Vector3(0.46 * n.x, 0.3 + rnd() * 0.25, (rnd() - 0.5) * 0.35);
      if (face) m.rotation.y = Math.PI / 2;
      m.rotation.z = (rnd() - 0.5) * 1.2; m.position.copy(base); m.castShadow = true; body.add(m);
      return { m, n, base, ph: rnd() * 6 };
    });
    // mũi tam giác lệch sang một bên
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.22, 3), mat("#d9735b", { flatShading: true }));
    nose.position.set(0.02, 0.47, 0.33); nose.rotation.set(Math.PI / 2, 0, 0.5); body.add(nose);
    // khối hình học bay quanh
    const geos = [new THREE.TetrahedronGeometry(0.12), new THREE.BoxGeometry(0.15, 0.15, 0.15), new THREE.ConeGeometry(0.09, 0.2, 4), new THREE.OctahedronGeometry(0.11), new THREE.CylinderGeometry(0.07, 0.07, 0.16, 3)];
    const solids = geos.map((g, i) => { const m = new THREE.Mesh(g, mat(pal[(i + 2) % pal.length], { flatShading: true })); m.castShadow = true; root.add(m); return m; });
    x.extras = (t, st, dt) => {
      const working = st === "working";
      shards.forEach((s) => s.m.position.copy(s.base).addScaledVector(s.n, working ? 0.06 + Math.abs(Math.sin(t * 3 + s.ph)) * 0.14 : 0.01));
      solids.forEach((m, i) => {
        const a = t * (working ? 1.6 : 0.4) + (i / solids.length) * Math.PI * 2;
        m.position.set(Math.cos(a) * 0.9, 0.85 + Math.sin(t * 1.3 + i * 2) * 0.18, Math.sin(a) * 0.55);
        m.rotation.x += dt * (working ? 3 : 0.6); m.rotation.y += dt * (working ? 2 : 0.4);
      });
    };
  }

  // mặt trước có màn hình nhỏ (canvas) — dùng cho các dev
  const frontPanel = (w, h, cw = 256, ch = 112) => {
    const tex = canvasTex(cw, ch, () => {});
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
    m.position.set(0, 0.25, 0.282); body.add(m);
    return { tex, g: tex.userData.ctx };
  };
  const rrect = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); g.fill(); };

  if (key === "luau-logic") {
    // bảng sơ đồ server ⇄ client trên bụng
    const fp = frontPanel(0.62, 0.26);
    const drawFlow = (t, working) => {
      const g = fp.g; g.fillStyle = "#0b1226"; g.fillRect(0, 0, 256, 112);
      g.strokeStyle = "#5cc8ff"; g.lineWidth = 3; g.font = "bold 15px monospace"; g.fillStyle = "#5cc8ff";
      g.strokeRect(10, 30, 80, 50); g.fillText("Server", 18, 60);
      g.strokeRect(166, 30, 80, 50); g.fillText("Client", 176, 60);
      g.beginPath(); g.moveTo(92, 48); g.lineTo(164, 48); g.moveTo(164, 64); g.lineTo(92, 64); g.stroke();
      if (working) { const k = (t * 1.2) % 1; g.fillStyle = "#ffffff"; g.beginPath(); g.arc(92 + 72 * k, 48, 5, 0, 7); g.arc(164 - 72 * k, 64, 5, 0, 7); g.fill(); }
      g.font = "11px monospace"; g.fillStyle = "#7f9cc9"; g.fillText("--!strict  RemoteEvent", 46, 102);
      fp.tex.needsUpdate = true;
    };
    drawFlow(0, false);
    // bánh răng logic trên đầu
    const steel = mat("#9fb3d1", { metalness: 0.7, roughness: 0.35 });
    const cog = gear(0.14, 9, steel); cog.position.set(0, 0.92, 0); body.add(cog);
    // tủ server nhỏ bên trái, đèn nhấp nháy + gói tin bay qua lại (RemoteEvent)
    const rack = new THREE.Group(); rack.position.set(-0.95, 0, -0.05); root.add(rack);
    box(0.32, 0.62, 0.3, "#1b2338", 0, 0.31, 0, rack);
    const leds = [0.15, 0.3, 0.45].map((y, i) => box(0.2, 0.05, 0.01, new THREE.MeshBasicMaterial({ color: "#3dff8a" }), 0, y, 0.155, rack));
    const packet = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshBasicMaterial({ color: "#5cc8ff" })); root.add(packet);
    const orb = orbiters(root, ["local", "end", ":Connect", "task.wait"], "#5cc8ff");
    screenMat = makeLaptop(root, cfg.color);
    let acc = 0;
    x.extras = (t, st, dt) => {
      const working = st === "working";
      cog.rotation.z += dt * (working ? 3 : 0.4);
      leds.forEach((l, i) => l.material.color.setHex(working && Math.sin(t * 12 + i * 2) > 0 ? 0xffffff : 0x3dff8a));
      packet.visible = working;
      if (working) { const k = (Math.sin(t * 2.4) + 1) / 2; packet.position.set(-0.95 + k * 0.95, 0.75 + Math.sin(k * Math.PI) * 0.35, 0); }
      acc += dt; if (acc > 0.08) { acc = 0; drawFlow(t, working); }
      orb(t, working, dt);
    };
  }

  if (key === "luau-gui") {
    // bản mẫu giao diện game trên bụng: thanh máu tự đầy, nút bấm sáng lần lượt
    const fp = frontPanel(0.62, 0.3, 256, 124);
    const drawUI = (t, working) => {
      const g = fp.g; g.fillStyle = "#2b2140"; g.fillRect(0, 0, 256, 124);
      g.fillStyle = "#3b2d59"; rrect(g, 8, 8, 240, 108, 14);
      g.fillStyle = "#ffffff"; g.font = "bold 14px sans-serif"; g.fillText("SHOP", 20, 30);
      const hp = working ? (t * 0.4) % 1 : 0.7;
      g.fillStyle = "#1a1328"; rrect(g, 120, 18, 116, 14, 7); g.fillStyle = "#3ddc84"; rrect(g, 120, 18, Math.max(14, 116 * hp), 14, 7);
      const lit = working ? Math.floor(t * 3) % 3 : -1;
      [0, 1, 2].forEach((i) => { g.fillStyle = i === lit ? "#ffd166" : "#ff9f43"; rrect(g, 20 + i * 76, 52, 64, 50, 10); g.fillStyle = "#2b2140"; g.fillText(["⚔", "🛡", "💎"][i], 42 + i * 76, 84); });
      fp.tex.needsUpdate = true;
    };
    drawUI(0, false);
    // các khung UI nổi bay quanh (menu, thanh máu, kho đồ)
    const panels = [["#4c8dff", "MENU"], ["#3ddc84", "HP"], ["#ff5d8f", "BAG"]].map(([c, label]) => {
      const tex = canvasTex(96, 64, (g) => {
        g.fillStyle = "#ffffffee"; rrect(g, 2, 2, 92, 60, 10);
        g.fillStyle = c; rrect(g, 8, 8, 80, 14, 6); g.fillStyle = "#333"; g.font = "bold 11px sans-serif"; g.fillText(label, 12, 19);
        g.fillStyle = c + "99"; for (let i = 0; i < 3; i++) rrect(g, 8 + i * 27, 30, 22, 24, 5);
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide }));
      root.add(m); return m;
    });
    // bút cảm ứng ở càng phải
    const pen = new THREE.Group(); pen.position.set(0.22, 0.02, 0.05); pen.rotation.z = 0.8; arms[1].userData.claw.add(pen);
    const body2 = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.36, 8), mat("#f4f4f4")); body2.position.y = 0.14; pen.add(body2);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.06, 8), mat("#ff9f43")); tip.position.y = 0.35; pen.add(tip);
    let acc = 0;
    x.extras = (t, st, dt) => {
      const working = st === "working";
      panels.forEach((m, i) => {
        const a = t * (working ? 0.9 : 0.3) + (i / panels.length) * Math.PI * 2, r = working ? 0.95 : 0.85;
        m.position.set(Math.cos(a) * r, 0.85 + Math.sin(t * 1.4 + i) * 0.1, Math.sin(a) * r * 0.6);
        m.rotation.y = Math.atan2(m.position.x, m.position.z);
        m.scale.setScalar(working ? 1 + Math.sin(t * 4 + i) * 0.06 : 0.9);
      });
      acc += dt; if (acc > 0.1) { acc = 0; drawUI(t, working); }
    };
  }

  if (key === "web-dev") {
    // cửa sổ trình duyệt trên bụng, trang web "tải" dần khi làm việc
    const fp = frontPanel(0.62, 0.3, 256, 124);
    const drawPage = (p) => {
      const g = fp.g; g.fillStyle = "#e2e8f0"; g.fillRect(0, 0, 256, 124);
      g.fillStyle = "#cbd5e1"; g.fillRect(0, 0, 256, 22);
      ["#ff5f57", "#febc2e", "#28c840"].forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc(12 + i * 14, 11, 4.5, 0, 7); g.fill(); });
      g.fillStyle = "#ffffff"; rrect(g, 56, 5, 190, 12, 6);
      const blocks = [["#38bdf8", 10, 30, 236, 26], ["#94a3b8", 10, 64, 110, 8], ["#94a3b8", 10, 78, 90, 8], ["#0f172a", 136, 64, 110, 50], ["#38bdf8", 10, 96, 60, 18]];
      blocks.forEach(([c, bx, by, bw, bh], i) => { if (p * blocks.length > i) { g.fillStyle = c; rrect(g, bx, by, bw, bh, 4); } });
      fp.tex.needsUpdate = true;
    };
    drawPage(1);
    // quả địa cầu khung dây trên đầu (World Wide Web)
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8), new THREE.MeshBasicMaterial({ color: "#38bdf8", wireframe: true }));
    globe.position.set(0, 0.95, 0); body.add(globe);
    const orb = orbiters(root, ["<div>", "{ }", "css", "fetch()"], "#38bdf8");
    screenMat = makeLaptop(root, cfg.color);
    let prog = 1, acc = 0;
    x.extras = (t, st, dt) => {
      const working = st === "working";
      globe.rotation.y += dt * (working ? 2.5 : 0.5);
      acc += dt;
      if (working && acc > 0.15) { acc = 0; prog += 0.06; if (prog > 1.4) prog = 0; drawPage(Math.min(prog, 1)); }
      orb(t, working, dt);
    };
  }

  if (key === "debugger") {
    // vỏ bọ rùa tách đôi + cánh mỏng bên dưới
    const shellMat = new THREE.MeshStandardMaterial({ map: ladybugTex(), roughness: 0.4, side: THREE.DoubleSide });
    const halves = [-1, 1].map((s) => {
      const piv = new THREE.Group(); piv.position.set(0, 0.72, 0); body.add(piv);
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.44, 18, 8, s < 0 ? Math.PI * 1.5 : Math.PI / 2, Math.PI, 0, Math.PI / 2), shellMat);
      h.scale.set(1.05, 0.45, 0.68); h.castShadow = true; piv.add(h);
      return { piv, s };
    });
    const wingMat = new THREE.MeshStandardMaterial({ color: "#cfe6ff", transparent: true, opacity: 0.5, side: THREE.DoubleSide });
    const wings = [-1, 1].map((s) => {
      const piv = new THREE.Group(); piv.position.set(0.05 * s, 0.76, -0.05); body.add(piv);
      const w = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.3), wingMat); w.rotation.x = -Math.PI / 2; w.position.x = 0.27 * s; piv.add(w);
      piv.visible = false; return { piv, s };
    });
    // râu
    [-1, 1].forEach((s) => {
      const an = box(0.02, 0.3, 0.02, "#151515", 0.12 * s, 0.85, 0.22, body); an.rotation.set(0.5, 0, -0.35 * s);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), mat("#151515")); tip.position.set(0.17 * s, 0.97, 0.3); body.add(tip);
    });
    // kính lúp ở càng phải
    const mag = new THREE.Group(); mag.position.set(0.25, 0.02, 0.04); mag.rotation.z = 0.4; arms[1].userData.claw.add(mag);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 8), mat("#4a2f1b")); handle.position.y = 0.1; mag.add(handle);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.018, 8, 28), mat("#c0c5cf", { metalness: 0.8, roughness: 0.2 })); rim.position.y = 0.34; mag.add(rim);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.13, 24), new THREE.MeshStandardMaterial({ color: "#bfe3ff", transparent: true, opacity: 0.35, side: THREE.DoubleSide, metalness: 0.2, roughness: 0.05 }));
    lens.position.y = 0.34; mag.add(lens);
    // bọ lỗi bò quanh yên — bị bắt dần khi đang debug
    const bugMat = mat("#5b2a86");
    const bugs = Array.from({ length: 5 }, (_, i) => {
      const b = new THREE.Group(); root.add(b);
      const bd = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), bugMat); bd.scale.set(1.4, 0.6, 1); b.add(bd);
      for (const s of [-1, 1]) for (let k = -1; k <= 1; k++) { const l = box(0.012, 0.012, 0.08, "#222", k * 0.03, -0.01, 0.04 * s, b); l.rotation.y = k * 0.4; }
      return { b, a: (i / 5) * Math.PI * 2, sc: 1, dead: 0 };
    });
    const ok = textSprite("✓", "#3ddc84"); root.add(ok);
    let okT = 0, nextCatch = 2;
    screenMat = makeLaptop(root, cfg.color);
    x.extras = (t, st, dt) => {
      const working = st === "working";
      const open = working ? 0.75 : 0;
      halves.forEach(({ piv, s }) => (piv.rotation.z = damp(piv.rotation.z, open * s, dt, 5)));
      wings.forEach(({ piv, s }) => { piv.visible = working; piv.rotation.z = Math.sin(t * 40) * 0.35 * s - 0.2 * s; });
      bugs.forEach((q) => {
        q.b.visible = working || q.dead > 0;
        q.a += dt * (working ? 2.2 : 0.6);
        q.b.position.set(Math.cos(q.a) * 0.62, 0.04, Math.sin(q.a) * 0.42 + 0.05); q.b.rotation.y = -q.a;
        if (q.dead > 0) { q.dead -= dt; q.b.scale.setScalar(Math.max(0.01, q.dead)); if (q.dead <= 0) q.b.scale.setScalar(1); }
      });
      if (working) { nextCatch -= dt; if (nextCatch < 0) { nextCatch = 1.8; const q = bugs[(rnd() * bugs.length) | 0]; q.dead = 1; okT = 1; ok.position.copy(q.b.position).add(new THREE.Vector3(0, 0.3, 0)); } }
      okT = Math.max(0, okT - dt); ok.material.opacity = okT; ok.position.y += dt * 0.4;
    };
  }

  if (key === "researcher") {
    // chảo vệ tinh trên đầu, quét tìm tín hiệu
    const mast = new THREE.Group(); mast.position.set(0, 0.72, -0.05); body.add(mast);
    box(0.05, 0.2, 0.05, "#c9d6d4", 0, 0.1, 0, mast);
    const dishPiv = new THREE.Group(); dishPiv.position.y = 0.22; dishPiv.rotation.x = -0.6; mast.add(dishPiv);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 8, 0, Math.PI * 2, 0, 0.9), mat("#f0f4f4", { side: THREE.DoubleSide, metalness: 0.3 }));
    dish.rotation.x = -Math.PI / 2; dish.position.z = 0.25; dishPiv.add(dish);
    const feed = box(0.02, 0.02, 0.24, "#888", 0, 0, 0.12, dishPiv);
    const feedTip = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: "#6effe0" })); feedTip.position.z = 0.24; dishPiv.add(feedTip);
    // sóng tín hiệu
    const waves = Array.from({ length: 3 }, (_, i) => {
      const w = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.01, 6, 24), new THREE.MeshBasicMaterial({ color: "#6effe0", transparent: true, opacity: 0 }));
      w.position.z = 0.3; dishPiv.add(w); return { w, k: i / 3 };
    });
    // thẻ ảnh tham khảo bay vòng (gradient, hoa, sọc, tam giác...)
    const cards = Array.from({ length: 6 }, (_, i) => {
      const tex = canvasTex(96, 72, (g) => {
        const gr = g.createLinearGradient(0, 0, 96, 72); gr.addColorStop(0, `hsl(${i * 60},70%,60%)`); gr.addColorStop(1, `hsl(${i * 60 + 80},70%,35%)`);
        g.fillStyle = gr; g.fillRect(0, 0, 96, 72); g.fillStyle = "#ffffffcc";
        if (i % 3 === 0) { g.beginPath(); g.arc(48, 36, 18, 0, 7); g.fill(); }
        else if (i % 3 === 1) for (let k = 0; k < 4; k++) g.fillRect(0, k * 18, 96, 7);
        else { g.beginPath(); g.moveTo(48, 10); g.lineTo(80, 62); g.lineTo(16, 62); g.fill(); }
        g.strokeStyle = "#fff"; g.lineWidth = 6; g.strokeRect(0, 0, 96, 72);
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.22), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.25, side: THREE.DoubleSide }));
      root.add(m); return m;
    });
    screenMat = makeLaptop(root, cfg.color);
    x.extras = (t, st, dt) => {
      const working = st === "working";
      mast.rotation.y = working ? Math.sin(t * 2.2) * 1.2 : Math.sin(t * 0.4) * 0.4;
      waves.forEach((q) => { const k = (t * 0.9 + q.k) % 1; q.w.position.z = 0.3 + k * 0.5; q.w.scale.setScalar(1 + k * 2.5); q.w.material.opacity = working ? (1 - k) * 0.8 : 0; });
      cards.forEach((m, i) => {
        const a = t * (working ? 0.9 : 0.25) + (i / cards.length) * Math.PI * 2, r = working ? 1.0 : 0.85;
        m.position.set(Math.cos(a) * r, 0.75 + Math.sin(t * 1.5 + i) * 0.1, Math.sin(a) * r * 0.6);
        m.rotation.y = Math.atan2(m.position.x, m.position.z);
        m.material.opacity = damp(m.material.opacity, working ? 1 : 0.3, dt, 4);
      });
    };
  }

  return { root, body, eyes, arms, jaws: x.jaws, extras: x.extras, screenMat };
}

// ---------------- Đặt team lên lưng bò ----------------
const workers = {};
let selected = null;
let fly = null; // camera đang bay tới đâu
const pickables = [];
const workCows = [];

for (const [key, cfg] of Object.entries(TEAM)) {
  const cow = makeCow(cfg.cowScale, true);
  cow.root.position.set(cfg.cow[0], 0, cfg.cow[1]);
  cow.root.rotation.y = cfg.rot;
  scene.add(cow.root); workCows.push(cow);

  const seat = new THREE.Group(); seat.position.set(-0.05, cow.backY, 0);
  seat.rotation.y = -cow.root.rotation.y; seat.scale.setScalar(1 / cfg.cowScale * (key === "manager" ? 1.25 : 1.1));
  cow.root.add(seat);
  box(0.95, 0.06, 0.85, mat(cfg.color, { roughness: 1 }), 0, 0.03, 0.05, seat); // tấm lót yên
  const claw = makeClaw(key, cfg, seat);
  claw.root.position.y = 0.06;
  // điện thoại: bỏ đèn riêng từng con cho nhẹ
  const glow = MOBILE ? { intensity: 0 } : new THREE.PointLight(cfg.color, 0, 2.5);
  if (!MOBILE) { glow.position.set(0, 0.6, 0.35); seat.add(glow); }

  const labelEl = document.createElement("div");
  labelEl.className = "label";
  labelEl.innerHTML = `<div class="name"><span class="dot idle"></span>${cfg.name}</div><div class="role">${cfg.role}</div><div class="tool"></div>`;
  const label = new CSS2DObject(labelEl); label.position.set(0, 1.6, 0); seat.add(label);
  const bubbleWrap = document.createElement("div"); bubbleWrap.style.cssText = "width:0;height:0;position:relative";
  const bubble = document.createElement("div"); bubble.className = "bubble"; bubbleWrap.appendChild(bubble);
  const bubbleObj = new CSS2DObject(bubbleWrap); bubbleObj.position.set(0, 2.1, 0); seat.add(bubbleObj);

  const ring = new THREE.Mesh(new THREE.RingGeometry(1.45, 1.65, 56), new THREE.MeshBasicMaterial({ color: cfg.color, transparent: true, opacity: 0 }));
  ring.rotation.x = -Math.PI / 2; ring.position.set(cfg.cow[0], 0.05, cfg.cow[1]); scene.add(ring);

  cow.root.traverse((m) => { if (m.isMesh) { m.userData.agent = key; pickables.push(m); } });
  // vùng chạm vô hình to hơn con bò → dễ bấm trúng trên điện thoại
  const hit = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 3.6, 10), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.set(cfg.cow[0], 1.8, cfg.cow[1]); hit.userData.agent = key; scene.add(hit); pickables.push(hit);
  workers[key] = { key, cfg, cow, seat, ...claw, glow, ring, labelEl, bubble, state: "idle", phase: rnd() * 10, jump: 0, blink: 2 + rnd() * 3, bubbleUntil: 0 };
}

// ---------------- Hiệu ứng giao việc ----------------
const flying = [];
function handoffAnim(from, to) {
  const a = workers[from], b = workers[to];
  if (!a || !b) return;
  const paper = new THREE.Group();
  box(0.35, 0.02, 0.45, "#ffffff", 0, 0, 0, paper);
  box(0.22, 0.025, 0.04, a.cfg.color, 0, 0.01, -0.1, paper);
  box(0.22, 0.025, 0.03, "#bbb", 0, 0.01, 0.02, paper);
  scene.add(paper);
  const p0 = a.root.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.7, 0));
  const p1 = b.root.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.7, 0));
  flying.push({ obj: paper, p0, p1, t: 0, dur: 1.2, onEnd: () => { b.jump = 0.5; } });
}

function setState(key, state, tool) {
  const w = workers[key]; if (!w) return;
  w.state = state;
  w.labelEl.querySelector(".dot").className = "dot " + state;
  w.labelEl.querySelector(".tool").textContent = state === "working" ? tool || "" : state === "thinking" ? "💭 …" : "";
  w.since = performance.now();
  w.cow.forceGraze = state === "idle" ? false : undefined;
  renderTeam();
}

function say(key, text) {
  const w = workers[key]; if (!w) return;
  const short = text.length > 160 ? text.slice(0, 157) + "…" : text;
  w.bubble.textContent = short;
  w.bubble.classList.add("show");
  w.bubbleUntil = performance.now() + Math.min(9000, 3500 + short.length * 45);
}

// ---------------- Vòng lặp hoạt hình ----------------
const clock = new THREE.Clock();
const damp = (cur, target, dt, k = 10) => cur + (target - cur) * Math.min(1, dt * k);
const tmpV = new THREE.Vector3();

function animate() {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime, now = performance.now();
  uTime.value = t;

  for (const w of Object.values(workers)) {
    const s = w.state, working = s === "working", thinking = s === "thinking";
    animateCow(w.cow, t, dt);

    if (w.jump > 0) w.jump -= dt;
    const jumpY = w.jump > 0 ? Math.sin((w.jump / 0.5) * Math.PI) * 0.4 : 0;
    w.body.position.y = (working ? Math.abs(Math.sin(t * 10)) * 0.03 : Math.sin(t * 1.8 + w.phase) * 0.02) + jumpY;
    w.body.scale.set(1 + (working ? Math.sin(t * 10) * 0.02 : 0), 1, 1);

    const yaw = working ? Math.sin(t * 2 + w.phase) * 0.06 : thinking ? 0.3 : Math.sin(t * 0.45 + w.phase) * 0.4;
    const roll = thinking ? 0.12 + Math.sin(t * 1.3) * 0.04 : s === "waiting" ? Math.sin(t * 1.5) * 0.08 : 0;
    w.body.rotation.y = damp(w.body.rotation.y, yaw, dt, 4);
    w.body.rotation.z = damp(w.body.rotation.z, roll, dt, 5);
    w.body.rotation.x = damp(w.body.rotation.x, working ? 0.12 : 0, dt, 5);

    w.arms.forEach((arm, i) => {
      const side = i ? 1 : -1;
      let rz = -0.25 * side, rx = 0;
      if (working) { rz = Math.sin(t * 16 + i * Math.PI) * 0.25 * side; rx = -0.5; }
      else if (thinking && i === 1) rz = 1.1;
      else if (s === "waiting") rz = (0.2 + Math.sin(t * 3 + i) * 0.15) * side;
      arm.rotation.z = damp(arm.rotation.z, rz, dt, working ? 22 : 7);
      arm.rotation.x = damp(arm.rotation.x, rx, dt, 7);
    });
    const open = working ? 0.15 + Math.abs(Math.sin(t * 9)) * 0.45 : 0.12 + Math.sin(t * 0.8 + w.phase) * 0.06;
    w.jaws.forEach(({ up, lo, s: sd }) => { up.rotation.z = sd * open; lo.rotation.z = -sd * open; });

    w.blink -= dt;
    const closed = w.blink < 0.12;
    if (w.blink < 0) w.blink = 2 + rnd() * 4;
    w.eyes.forEach((e) => (e.scale.y = closed ? 0.15 : 1));

    if (w.screenMat) w.screenMat.emissiveIntensity = damp(w.screenMat.emissiveIntensity, working ? 1.1 + Math.sin(t * 9) * 0.25 : thinking ? 0.45 : 0.08, dt, 5);
    w.glow.intensity = damp(w.glow.intensity, working ? 1.2 : thinking ? 0.4 : 0, dt, 5);
    w.extras(t, s, dt);
    w.ring.material.opacity = damp(w.ring.material.opacity, selected === w.key ? 0.6 + Math.sin(t * 4) * 0.25 : working ? 0.3 : 0, dt, 6);
    if (w.bubbleUntil && now > w.bubbleUntil) { w.bubble.classList.remove("show"); w.bubbleUntil = 0; }
  }

  for (const h of herd) {
    const c = h.cow, pos = c.root.position;
    h.timer -= dt;
    if (h.mode === "walk") {
      tmpV.subVectors(h.target, pos); tmpV.y = 0;
      const d = tmpV.length();
      if (d < 0.8 || h.timer < -20) { h.mode = "graze"; h.timer = 4 + rnd() * 8; }
      else {
        tmpV.normalize();
        const want = Math.atan2(-tmpV.z, tmpV.x);
        let diff = want - c.root.rotation.y; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        c.root.rotation.y += diff * Math.min(1, dt * 1.5);
        const fx = Math.cos(c.root.rotation.y), fz = -Math.sin(c.root.rotation.y);
        pos.x += fx * dt * 0.9; pos.z += fz * dt * 0.9;
        pos.y = terrainH(pos.x, pos.z);
      }
    } else if (h.timer < 0) { h.mode = "walk"; h.target = randomSpot(); h.timer = 0; }
    c.forceGraze = h.mode === "graze";
    animateCow(c, t, dt, h.mode === "walk");
  }

  for (const c of clouds) { c.position.x += c.userData.speed * dt; if (c.position.x > 180) c.position.x = -180; }

  for (let i = flying.length - 1; i >= 0; i--) {
    const f = flying[i];
    f.t += dt / f.dur;
    const k = Math.min(f.t, 1);
    f.obj.position.lerpVectors(f.p0, f.p1, k);
    f.obj.position.y += Math.sin(k * Math.PI) * 2.6;
    f.obj.rotation.y += dt * 8; f.obj.rotation.z = Math.sin(k * Math.PI * 2) * 0.4;
    if (k >= 1) { scene.remove(f.obj); flying.splice(i, 1); f.onEnd(); }
  }

  if (fly) { // bay camera tới con claw được chọn
    fly.t += dt;
    const k = Math.min(1, dt * 3);
    camera.position.lerp(fly.pos, k); controls.target.lerp(fly.tgt, k);
    if (fly.t > 1.8) fly = null;
  }
  controls.update();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
  requestAnimationFrame(animate);
}

function resize() {
  const { clientWidth: w, clientHeight: h } = stage;
  renderer.setSize(w, h); labelRenderer.setSize(w, h);
  camera.aspect = w / h; camera.fov = w / h < 1.4 ? 58 : 45; camera.updateProjectionMatrix(); // màn hình dọc: nhìn rộng hơn
}
new ResizeObserver(resize).observe(stage);
resize();
animate();
window.__office = { camera, controls, workers }; // tiện để debug / chỉnh góc máy từ console

// ---------------- Camera bay tới con được chọn ----------------
const HOME = { pos: camera.position.clone(), tgt: controls.target.clone() };
controls.addEventListener("start", () => (fly = null)); // người dùng tự xoay thì thôi bay
function focusOn(key) {
  if (!key) { fly = { pos: HOME.pos.clone(), tgt: HOME.tgt.clone(), t: 0 }; return; }
  const tgt = workers[key].seat.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.9, 0));
  const pos = tgt.clone().add(new THREE.Vector3(0, MOBILE ? 3.4 : 3, MOBILE ? 7.5 : 6.5));
  fly = { pos, tgt, t: 0 };
}

// ---------------- Bấm chọn nhân viên ----------------
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
let downAt = null;
function pick(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  mouse.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  return ray.intersectObjects(pickables, false)[0]?.object.userData.agent ?? null;
}
renderer.domElement.addEventListener("pointerdown", (e) => (downAt = [e.clientX, e.clientY]));
renderer.domElement.addEventListener("pointerup", (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
  const key = pick(e);
  setFilter(key && key !== selected ? key : null);
});
renderer.domElement.addEventListener("pointermove", (e) => { renderer.domElement.style.cursor = pick(e) ? "pointer" : "grab"; });

// ---------------- Panel trò chuyện ----------------
const chatEl = document.getElementById("chat"), filesEl = document.getElementById("files");
const log = [];
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function addLog(entry) { log.push(entry); if (!selected || entry.agents?.includes(selected)) appendMsg(entry); }
function appendMsg(e) {
  const div = document.createElement("div");
  const cfg = TEAM[e.agent];
  div.className = "msg " + (e.kind || "");
  if (cfg) div.style.setProperty("--c", cfg.color);
  div.innerHTML = e.kind === "sys" || e.kind === "err" ? esc(e.text)
    : `<div class="who">${e.kind === "user" ? `🧑 Bạn${e.to ? " → " + TEAM[e.to].name : " → cả team"}` : `${cfg.name} · ${cfg.role}`}</div><div class="body">${esc(e.text)}</div>`;
  chatEl.appendChild(div);
  e.el = div;
  chatEl.scrollTop = chatEl.scrollHeight;
}
// chạm vào con nào → nói chuyện riêng với con đó (An = cả team)
const HI = ["{n} nghe đây! Sếp cần gì?", "Có {n}! Sếp nói đi 👂", "{n} sẵn sàng ✋", "Gọi {n} hả sếp? 😄"];
function setFilter(key) {
  selected = key;
  const direct = key && key !== "manager";
  document.getElementById("filter").hidden = !key;
  if (key) document.getElementById("filter-name").innerHTML = direct
    ? `💬 Đang nói riêng với <b style="color:${TEAM[key].color}">${TEAM[key].name}</b> · ${TEAM[key].role}`
    : `Đang xem <b>${TEAM[key].name}</b> · tin nhắn vẫn gửi cho cả team`;
  input.placeholder = direct ? `Nói với ${TEAM[key].name}… (chỉ ${TEAM[key].name} trả lời)` : "Giao việc cho cả team… (Enter để gửi, Shift+Enter xuống dòng)";
  document.getElementById("composer").style.setProperty("--c", direct ? TEAM[key].color : "#7b6cff");
  document.getElementById("composer").classList.toggle("direct", !!direct);
  chatEl.innerHTML = "";
  log.filter((e) => !key || e.agents?.includes(key)).forEach(appendMsg);
  showTab("chat");
  focusOn(key);
  renderTeam();
  if (direct && !busy) { say(key, HI[(rnd() * HI.length) | 0].replace("{n}", TEAM[key].name)); workers[key].jump = 0.5; }
}
document.getElementById("filter-clear").onclick = () => setFilter(null);

function renderTeam() {
  document.getElementById("team").innerHTML = Object.entries(TEAM).map(([k, c]) =>
    `<div class="chip${k === selected ? " sel" : ""}" style="--c:${c.color}" data-k="${k}"><span class="dot ${workers[k]?.state || "idle"}"></span><b style="color:${c.color}">${c.name}</b><span class="st">${STATE_TEXT[workers[k]?.state || "idle"]}</span></div>`).join("");
  document.querySelectorAll(".chip").forEach((el) => (el.onclick = () => setFilter(el.dataset.k === selected ? null : el.dataset.k)));
}
renderTeam();

function showTab(name) {
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  chatEl.hidden = name !== "chat"; filesEl.hidden = name !== "files";
}
document.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));

const CODE_EXTS = ["luau", "lua", "py", "js", "ts", "tsx", "jsx", "html", "css", "md", "json", "txt", "toml", "yaml", "yml", "sh", "xml", "svg"];
function renderFiles(files) {
  document.getElementById("file-count").textContent = files.length ? `(${files.length})` : "";
  if (!files.length) { filesEl.innerHTML = `<div class="msg sys">Chưa có sản phẩm nào. Giao việc cho team đi!</div>`; return; }
  filesEl.innerHTML = files.map((f) => {
    const url = "/files/" + f.path.split("/").map(encodeURIComponent).join("/") + keyQ;
    const ext = f.path.split(".").pop().toLowerCase();
    const thumb = ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext) ? `<img src="${url}${keyQ ? "&" : "?"}t=${Date.now()}" />`
      : ["mp4", "webm", "mov"].includes(ext) ? `<video src="${url}" muted></video>`
      : `<div class="ic">${{ luau: "🎮", lua: "🎮", py: "🐍", js: "📜", html: "🌐", md: "📝", mp3: "🎵", wav: "🎵", json: "🧾" }[ext] || "📄"}</div>`;
    const canHD = ["png", "jpg", "jpeg", "webp", "gif", "bmp"].includes(ext) && !/_hd\.png$/.test(f.path);
    const canCode = CODE_EXTS.includes(ext);
    return `<div class="file"><a class="fl" href="${url}" target="_blank">${thumb}<div class="fn">${esc(f.path)}<small>${(f.size / 1024).toFixed(1)} KB</small></div></a>`
      + `<div class="fa">${canHD ? `<button class="hd" data-p="${esc(f.path)}" title="Nâng cấp chất lượng ảnh (x2, làm nét)">✨ HD</button>` : ""}`
      + `${canCode ? `<button class="vc" data-p="${esc(f.path)}" title="Xem code và copy">📋</button>` : ""}`
      + `<button class="use" data-p="${esc(f.path)}" title="Đính kèm file này vào tin nhắn">📎</button></div></div>`;
  }).join("");
  filesEl.querySelectorAll(".hd").forEach((b) => (b.onclick = () => enhance(b.dataset.p, b)));
  filesEl.querySelectorAll(".vc").forEach((b) => (b.onclick = () => openCodeViewer(b.dataset.p)));
  filesEl.querySelectorAll(".use").forEach((b) => (b.onclick = () => {
    if (!attachments.some((a) => a.path === b.dataset.p)) attachments.push({ name: b.dataset.p, path: b.dataset.p });
    renderAttachments(); showTab("chat"); input.focus();
  }));
}

// ---------------- Code Viewer ----------------
const codeModal = document.getElementById("codeModal");
const cmTitle = document.getElementById("cm-title");
const cmInfo = document.getElementById("cm-info");
const cmCode = document.getElementById("cm-code");
const cmStatus = document.getElementById("cm-status");
document.getElementById("cm-close").onclick = () => (codeModal.hidden = true);
document.querySelector(".cm-backdrop").onclick = () => (codeModal.hidden = true);
document.getElementById("cm-copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(cmCode.textContent);
    cmStatus.textContent = "✅ Đã copy!";
    setTimeout(() => (cmStatus.textContent = ""), 2000);
  } catch {
    cmCode.focus(); document.execCommand("selectAll");
    cmStatus.textContent = "Bấm giữ để copy (điện thoại)";
  }
};
async function openCodeViewer(path) {
  cmTitle.textContent = path.split("/").pop();
  cmInfo.textContent = "";
  cmCode.textContent = "Đang tải…";
  cmStatus.textContent = "";
  codeModal.hidden = false;
  try {
    const r = await fetch(api(`/api/code?path=${encodeURIComponent(path)}`));
    if (!r.ok) throw new Error(await r.text());
    const text = await r.text();
    cmCode.textContent = text;
    const lines = text.split("\n");
    const info = [];
    for (const ln of lines.slice(0, 6)) {
      const m = ln.match(/^--\s*\[(.+?)\]\s*(.+)/);
      if (m) info.push(`${m[1]}: ${m[2]}`);
      else if (/^--\s*(Đặt vào|Tạo thêm|Mô tả):/.test(ln)) info.push(ln.replace(/^--\s*/, ""));
    }
    cmInfo.textContent = info.join("\n");
  } catch (err) {
    cmCode.textContent = "Lỗi: " + err.message;
  }
}

// ---------------- Gửi file + nâng cấp ảnh ----------------
const api = (path) => path + keyQ;
const attachEl = document.getElementById("attachments"), fileInput = document.getElementById("file");
let attachments = [];
document.getElementById("attach").onclick = () => fileInput.click();
fileInput.onchange = () => { [...fileInput.files].forEach(upload); fileInput.value = ""; };
const panelEl = document.getElementById("panel");
panelEl.addEventListener("dragover", (e) => { e.preventDefault(); panelEl.classList.add("drop"); });
panelEl.addEventListener("dragleave", () => panelEl.classList.remove("drop"));
panelEl.addEventListener("drop", (e) => { e.preventDefault(); panelEl.classList.remove("drop"); [...e.dataTransfer.files].forEach(upload); });

async function upload(file) {
  const a = { name: file.name, uploading: true, path: null };
  attachments.push(a); renderAttachments();
  const fd = new FormData(); fd.append("file", file);
  try {
    const r = await fetch(api("/api/upload"), { method: "POST", body: fd });
    const j = await r.json().catch(() => ({ error: r.statusText }));
    if (!r.ok) throw new Error(j.error || r.status);
    a.path = j.path; a.uploading = false;
    refreshFiles();
  } catch (err) {
    attachments = attachments.filter((q) => q !== a);
    addLog({ kind: "err", text: `Không gửi được ${file.name}: ${err.message}` });
  }
  renderAttachments();
}
function renderAttachments() {
  attachEl.hidden = !attachments.length;
  attachEl.innerHTML = attachments.map((a, i) => `<span class="att">${a.uploading ? "⏳" : "📎"} ${esc(a.name)}<button type="button" data-i="${i}">✕</button></span>`).join("");
  attachEl.querySelectorAll("button").forEach((b) => (b.onclick = () => { attachments.splice(+b.dataset.i, 1); renderAttachments(); }));
}
async function refreshFiles() {
  try { renderFiles((await (await fetch(api("/api/files"))).json()).files); } catch {}
}
async function enhance(path, btn) {
  btn.disabled = true; btn.textContent = "⏳";
  setState("image-maker", "working", "✨ Nâng cấp ảnh");
  try {
    const r = await fetch(api("/api/enhance"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path, scale: 2 }) });
    const j = await r.json().catch(() => ({ error: r.statusText }));
    if (!r.ok) throw new Error(j.error || r.status);
    addLog({ kind: "sys", text: `✨ Đã nâng cấp ảnh → ${j.path}` });
    say("image-maker", "Ảnh nét căng rồi nè sếp ✨"); workers["image-maker"].jump = 0.5;
    renderFiles(j.files);
  } catch (err) {
    addLog({ kind: "err", text: "Nâng cấp ảnh lỗi: " + err.message });
    btn.disabled = false; btn.textContent = "✨ HD";
  }
  setState("image-maker", "idle");
}

// ---------------- Kết nối server ----------------
const input = document.getElementById("input"), sendBtn = document.getElementById("send");
let ws, busy = false;
const live = {}; // tin nhắn đang được gõ dở của từng con
function setBusy(b) { busy = b; sendBtn.disabled = b; sendBtn.textContent = b ? "…" : "Gửi"; }

function connect() {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws${keyQ}`);
  ws.onclose = (ev) => {
    setBusy(false);
    if (ev.code === 4403) { addLog({ kind: "err", text: "🔒 Sai hoặc thiếu mã truy cập. Mở lại đúng link có ?key=... mà server in ra." }); return; }
    setTimeout(connect, 2000);
  };
  ws.onmessage = (ev) => handle(JSON.parse(ev.data));
}
function handle(m) {
  switch (m.type) {
    case "hello":
      document.getElementById("mode").textContent = m.demo ? "DEMO" : "";
      renderFiles(m.files);
      if (!log.length) addLog({ kind: "sys", text: "👋 Team đã có mặt đầy đủ. Hãy giao việc ở ô bên dưới!" });
      break;
    case "status": setState(m.agent, m.state, m.tool); break;
    case "stream": { // chữ đang gõ ra dần
      if (!TEAM[m.agent]) break;
      let e = live[m.agent];
      if (!e) { e = live[m.agent] = { agent: m.agent, text: "", agents: [m.agent] }; addLog(e); setState(m.agent, "working", "✍️ Đang viết…"); }
      e.text += m.text;
      if (e.el) { e.el.querySelector(".body").textContent = e.text; chatEl.scrollTop = chatEl.scrollHeight; }
      say(m.agent, e.text.length > 150 ? "…" + e.text.slice(-150) : e.text);
      break;
    }
    case "say": {
      say(m.agent, m.text);
      const e = live[m.agent];
      if (e) { e.text = m.text; if (e.el) e.el.querySelector(".body").textContent = m.text; delete live[m.agent]; }
      else addLog({ agent: m.agent, text: m.text, agents: [m.agent] });
      break;
    }
    case "handoff": {
      handoffAnim(m.from, m.to);
      const a = TEAM[m.from]?.name, b = TEAM[m.to]?.name;
      addLog({ kind: "sys", text: `📄 ${a} → ${b}: ${m.task}`, agents: [m.from, m.to] });
      break;
    }
    case "files": renderFiles(m.files); break;
    case "done":
      Object.keys(live).forEach((k) => delete live[k]);
      Object.keys(workers).forEach((k) => { setState(k, "idle"); workers[k].jump = 0.5; });
      addLog({ kind: m.ok ? "sys" : "err", text: m.ok ? `✅ Hoàn thành${m.cost ? ` · $${m.cost.toFixed(3)}` : ""}` : `⚠️ Có lỗi, việc chưa xong (${m.detail})` });
      setBusy(false);
      break;
    case "error":
      Object.keys(live).forEach((k) => delete live[k]);
      Object.keys(workers).forEach((k) => setState(k, "idle"));
      addLog({ kind: "err", text: "Lỗi: " + m.text });
      setBusy(false);
      break;
  }
}
connect();

function submit(text) {
  text = text.trim();
  if (busy || ws?.readyState !== 1 || attachments.some((a) => a.uploading)) return;
  const files = attachments.map((a) => a.path);
  if (!text && !files.length) return;
  if (!text) text = "Xem file mình gửi nhé.";
  if (files.length) text += "\n" + files.map((f) => `[File đính kèm: ${f}]`).join("\n");
  const to = selected && selected !== "manager" ? selected : null; // đang chọn con nào → gửi riêng con đó
  addLog({ kind: "user", text, to, agents: to ? [to] : Object.keys(TEAM) });
  ws.send(JSON.stringify({ text, to }));
  input.value = ""; attachments = []; renderAttachments(); setBusy(true);
}
document.getElementById("composer").onsubmit = (e) => { e.preventDefault(); submit(input.value); };
input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(input.value); } });
document.querySelectorAll("#suggest button").forEach((b) => (b.onclick = () => submit(b.textContent)));

// đếm giây khi đang nghĩ / đang làm, để biết con nào đang bận bao lâu
setInterval(() => {
  for (const w of Object.values(workers)) {
    if (w.state !== "thinking" && w.state !== "working") continue;
    const sec = Math.round((performance.now() - (w.since || 0)) / 1000);
    const el = w.labelEl.querySelector(".tool");
    const base = (el.dataset.base = w.state === "thinking" ? "💭 Đang nghĩ" : el.textContent.replace(/ · \d+s$/, ""));
    if (sec >= 3) el.textContent = `${base} · ${sec}s`;
  }
}, 1000);

// ---------------- Gõ @ để cho con đang chat đọc tin của con khác ----------------
const mentionEl = document.getElementById("mention");
const plain = (t) => t.toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function updateMention() {
  const before = input.value.slice(0, input.selectionStart);
  const m = before.match(/@([^\s@]*)$/);
  if (!m) { mentionEl.hidden = true; return; }
  const q = plain(m[1]);
  const opts = [["team", "Cả team", "#9aa"], ...Object.entries(TEAM).filter(([k]) => k !== selected).map(([k, c]) => [c.name, c.name, c.color])]
    .filter(([, n]) => plain(n).startsWith(q) || plain(n).includes(q));
  if (!opts.length) { mentionEl.hidden = true; return; }
  mentionEl.innerHTML = `<span class="mh">📨 Cho đọc tin của:</span>` + opts.map(([v, n, c]) => `<button type="button" data-v="${v}" style="color:${c}">@${n}</button>`).join("");
  mentionEl.hidden = false;
  mentionEl.querySelectorAll("button").forEach((b) => (b.onmousedown = (e) => {
    e.preventDefault();
    const pos = input.selectionStart, start = before.length - m[0].length;
    input.value = input.value.slice(0, start) + "@" + b.dataset.v + " " + input.value.slice(pos);
    const caret = start + b.dataset.v.length + 2; input.setSelectionRange(caret, caret);
    mentionEl.hidden = true; input.focus();
  }));
}
input.addEventListener("input", updateMention);
input.addEventListener("click", updateMention);
input.addEventListener("blur", () => setTimeout(() => (mentionEl.hidden = true), 150));
