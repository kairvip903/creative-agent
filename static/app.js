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
  manager: { name: "An", role: "Trưởng nhóm", color: "#d97757", cow: [0, -6.5], face: 1, cowScale: 1.25 },
  coder: { name: "Bảo", role: "Lập trình viên", color: "#3ddc84", cow: [-7, 0.8], face: 1, cowScale: 1 },
  "video-editor": { name: "Vy", role: "Editor video", color: "#ff5d8f", cow: [0, 2.8], face: -1, cowScale: 1 },
  "image-maker": { name: "Hoa", role: "Designer", color: "#f4c542", cow: [7, 0.8], face: -1, cowScale: 1 },
};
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
camera.position.set(0, 10.5, 17.5);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.4, -1.6);
if (MOBILE) { camera.position.set(0, 8, 13.5); controls.target.set(0, 2.8, -2); } // điện thoại: đứng gần hơn
controls.enableDamping = true;
controls.minDistance = 5; controls.maxDistance = 45;
controls.maxPolarAngle = Math.PI * 0.48;

scene.add(new THREE.HemisphereLight("#fff8e7", "#5d7a3a", 1.2));
const sun = new THREE.DirectionalLight("#fff1d6", 2.0);
sun.position.set(-14, 20, 10);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(MOBILE ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 14, bottom: -14, far: 60 });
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
  const r = 15 + rnd() * 50, a = rnd() * Math.PI * 2;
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

function makeClaw(key, cfg, parent) {
  const root = new THREE.Group(); parent.add(root);
  const body = new THREE.Group(); root.add(body);
  const x = { extras: () => {}, jaws: [] };

  const bodyMat = key === "coder" ? mat("#2a3140") : key === "video-editor" ? mat("#e0457b")
    : key === "image-maker" ? starryMat() : mat("#d97757");
  box(0.9, 0.6, 0.56, bodyMat, 0, 0.42, 0, body);
  for (const [lx, lz] of [[-0.3, 0.16], [-0.1, 0.16], [0.1, 0.16], [0.3, 0.16], [-0.3, -0.16], [0.3, -0.16]])
    box(0.1, 0.13, 0.1, key === "image-maker" ? "#1d3b78" : bodyMat, lx, 0.065, lz, body);

  // mắt
  const eyeMat = key === "coder" ? new THREE.MeshBasicMaterial({ color: "#3dff8a" }) : eyeBlack;
  const eyes = [-1, 1].map((s) => {
    if (key === "video-editor") { // mắt ống kính máy quay
      const g = new THREE.Group(); g.position.set(0.18 * s, 0.52, 0.29); body.add(g);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 16), mat("#222")); barrel.rotation.x = Math.PI / 2; g.add(barrel);
      const glass = new THREE.Mesh(new THREE.CircleGeometry(0.065, 16), new THREE.MeshStandardMaterial({ color: "#1a2a55", emissive: "#4a7bff", emissiveIntensity: 0.6, metalness: 0.8, roughness: 0.15 }));
      glass.position.z = 0.041; g.add(glass);
      return g;
    }
    return box(0.09, 0.17, 0.02, eyeMat, 0.17 * s, 0.52, 0.285, body);
  });

  // tay + càng
  const arms = [-1, 1].map((s) => {
    const pivot = new THREE.Group(); pivot.position.set(0.45 * s, 0.42, 0); body.add(pivot);
    box(0.2, 0.12, 0.12, key === "image-maker" ? "#1d3b78" : bodyMat, 0.1 * s, 0, 0, pivot);
    const claw = new THREE.Group(); claw.position.set(0.22 * s, 0, 0); pivot.add(claw);
    if (key === "coder") { // càng hình < >
      const cm = new THREE.MeshBasicMaterial({ color: "#3dff8a" });
      for (const d of [1, -1]) {
        const b = box(0.16, 0.045, 0.08, cm, 0.06 * s, 0.045 * d, 0, claw);
        b.rotation.z = -0.75 * d * s;
      }
    } else {
      const jm = key === "image-maker" ? mat("#f4c542") : bodyMat;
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

  if (key === "coder") {
    const term = canvasTex(256, 96, (g) => { g.fillStyle = "#06120a"; g.fillRect(0, 0, 256, 96); });
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.21), new THREE.MeshBasicMaterial({ map: term }));
    panel.position.set(0, 0.27, 0.282); body.add(panel);
    const antennas = [-1, 1].map((s) => {
      box(0.03, 0.22, 0.03, "#555c6e", 0.2 * s, 0.82, 0, body);
      return box(0.07, 0.07, 0.07, new THREE.MeshBasicMaterial({ color: "#3dff8a" }), 0.2 * s, 0.95, 0, body);
    });
    const glyphs = ["</>", "{ }", "01", "=>"].map((g) => { const sp = textSprite(g, "#3dff8a"); root.add(sp); return sp; });
    const TOK = ["const", "fn", "if", "=>", "return", "await", "import", "class", "let", "for", "()", "{}", "[]", "==="];
    const lines = ["$ claude --agent", "> ready_"];
    let acc = 0;
    screenMat = makeLaptop(root, cfg.color);
    x.extras = (t, st, dt) => {
      const working = st === "working";
      acc += dt;
      if (acc > (working ? 0.12 : 1.2)) {
        acc = 0;
        if (working) {
          let l = "  ".repeat((rnd() * 3) | 0);
          for (let i = 0; i < 3 + rnd() * 3; i++) l += TOK[(rnd() * TOK.length) | 0] + " ";
          lines.push(l); if (lines.length > 30) lines.shift();
        }
        const g = term.userData.ctx;
        g.fillStyle = "#06120a"; g.fillRect(0, 0, 256, 96);
        g.font = "15px monospace"; g.fillStyle = "#3dff8a";
        lines.slice(-4).forEach((l, i) => g.fillText(l, 6, 20 + i * 22));
        if (Math.floor(t * 2) % 2) g.fillRect(6 + g.measureText(lines.at(-1)).width + 2, 70, 9, 16);
        term.needsUpdate = true;
      }
      antennas.forEach((a, i) => a.material.color.setHex(working && Math.sin(t * 10 + i * 3) > 0 ? 0xffffff : 0x3dff8a));
      glyphs.forEach((sp, i) => {
        const a = t * 1.3 + (i / glyphs.length) * Math.PI * 2;
        sp.position.set(Math.cos(a) * 0.75, 0.75 + Math.sin(t * 2 + i) * 0.12, Math.sin(a) * 0.45);
        sp.material.opacity += ((working ? 1 : 0) - sp.material.opacity) * Math.min(1, dt * 4);
      });
    };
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

  return { root, body, eyes, arms, jaws: x.jaws, extras: x.extras, screenMat };
}

// ---------------- Đặt team lên lưng bò ----------------
const workers = {};
let selected = null;
const pickables = [];
const workCows = [];

for (const [key, cfg] of Object.entries(TEAM)) {
  const cow = makeCow(cfg.cowScale, true);
  cow.root.position.set(cfg.cow[0], 0, cfg.cow[1]);
  cow.root.rotation.y = cfg.face > 0 ? 0 : Math.PI;
  scene.add(cow.root); workCows.push(cow);

  const seat = new THREE.Group(); seat.position.set(-0.05, cow.backY, 0);
  seat.rotation.y = -cow.root.rotation.y; seat.scale.setScalar(1 / cfg.cowScale * (key === "manager" ? 1.25 : 1.1));
  cow.root.add(seat);
  box(0.95, 0.06, 0.85, mat(cfg.color, { roughness: 1 }), 0, 0.03, 0.05, seat); // tấm lót yên
  const claw = makeClaw(key, cfg, seat);
  claw.root.position.y = 0.06;
  const glow = new THREE.PointLight(cfg.color, 0, 2.5); glow.position.set(0, 0.6, 0.35); seat.add(glow);

  const labelEl = document.createElement("div");
  labelEl.className = "label";
  labelEl.innerHTML = `<div class="name"><span class="dot idle"></span>${cfg.name}</div><div class="role">${cfg.role}</div><div class="tool"></div>`;
  const label = new CSS2DObject(labelEl); label.position.set(0, 1.45, 0); seat.add(label);
  const bubbleWrap = document.createElement("div"); bubbleWrap.style.cssText = "width:0;height:0;position:relative";
  const bubble = document.createElement("div"); bubble.className = "bubble"; bubbleWrap.appendChild(bubble);
  const bubbleObj = new CSS2DObject(bubbleWrap); bubbleObj.position.set(0, 1.95, 0); seat.add(bubbleObj);

  const ring = new THREE.Mesh(new THREE.RingGeometry(1.9, 2.1, 56), new THREE.MeshBasicMaterial({ color: cfg.color, transparent: true, opacity: 0 }));
  ring.rotation.x = -Math.PI / 2; ring.position.set(cfg.cow[0], 0.05, cfg.cow[1]); scene.add(ring);

  cow.root.traverse((m) => { if (m.isMesh) { m.userData.agent = key; pickables.push(m); } });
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
  w.cow.forceGraze = state === "idle" ? false : undefined;
  renderTeam();
}

function say(key, text) {
  const w = workers[key]; if (!w) return;
  const short = text.length > 160 ? text.slice(0, 157) + "…" : text;
  w.bubble.textContent = short;
  w.bubble.classList.add("show");
  w.bubbleUntil = performance.now() + Math.min(9000, 2500 + short.length * 45);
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
window.__office = { camera, controls }; // tiện để debug / chỉnh góc máy từ console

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
    : `<div class="who">${e.kind === "user" ? "🧑 Bạn" : `${cfg.name} · ${cfg.role}`}</div><div class="body">${esc(e.text)}</div>`;
  chatEl.appendChild(div);
  chatEl.scrollTop = chatEl.scrollHeight;
}
function setFilter(key) {
  selected = key;
  document.getElementById("filter").hidden = !key;
  if (key) document.getElementById("filter-name").textContent = `${TEAM[key].name} (${TEAM[key].role})`;
  chatEl.innerHTML = "";
  log.filter((e) => !key || e.agents?.includes(key)).forEach(appendMsg);
  showTab("chat");
}
document.getElementById("filter-clear").onclick = () => setFilter(null);

function renderTeam() {
  document.getElementById("team").innerHTML = Object.entries(TEAM).map(([k, c]) =>
    `<div class="chip" data-k="${k}"><span class="dot ${workers[k]?.state || "idle"}"></span><b style="color:${c.color}">${c.name}</b><span class="st">${STATE_TEXT[workers[k]?.state || "idle"]}</span></div>`).join("");
  document.querySelectorAll(".chip").forEach((el) => (el.onclick = () => setFilter(el.dataset.k === selected ? null : el.dataset.k)));
}
renderTeam();

function showTab(name) {
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  chatEl.hidden = name !== "chat"; filesEl.hidden = name !== "files";
}
document.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));

function renderFiles(files) {
  document.getElementById("file-count").textContent = files.length ? `(${files.length})` : "";
  if (!files.length) { filesEl.innerHTML = `<div class="msg sys">Chưa có sản phẩm nào. Giao việc cho team đi!</div>`; return; }
  filesEl.innerHTML = files.map((f) => {
    const url = "/files/" + f.path.split("/").map(encodeURIComponent).join("/") + keyQ;
    const ext = f.path.split(".").pop().toLowerCase();
    const thumb = ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext) ? `<img src="${url}${keyQ ? "&" : "?"}t=${Date.now()}" />`
      : ["mp4", "webm", "mov"].includes(ext) ? `<video src="${url}" muted></video>`
      : `<div class="ic">${{ py: "🐍", js: "📜", html: "🌐", md: "📝", mp3: "🎵", wav: "🎵", json: "🧾" }[ext] || "📄"}</div>`;
    return `<a class="file" href="${url}" target="_blank">${thumb}<div>${esc(f.path)}<small>${(f.size / 1024).toFixed(1)} KB</small></div></a>`;
  }).join("");
}

// ---------------- Kết nối server ----------------
const input = document.getElementById("input"), sendBtn = document.getElementById("send");
let ws, busy = false;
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
    case "say":
      say(m.agent, m.text);
      addLog({ agent: m.agent, text: m.text, agents: [m.agent] });
      break;
    case "handoff": {
      handoffAnim(m.from, m.to);
      const a = TEAM[m.from]?.name, b = TEAM[m.to]?.name;
      addLog({ kind: "sys", text: `📄 ${a} → ${b}: ${m.task}`, agents: [m.from, m.to] });
      break;
    }
    case "files": renderFiles(m.files); break;
    case "done":
      Object.keys(workers).forEach((k) => { setState(k, "idle"); workers[k].jump = 0.5; });
      addLog({ kind: m.ok ? "sys" : "err", text: m.ok ? `✅ Hoàn thành${m.cost ? ` · $${m.cost.toFixed(3)}` : ""}` : `⚠️ Có lỗi, việc chưa xong (${m.detail})` });
      setBusy(false);
      break;
    case "error":
      Object.keys(workers).forEach((k) => setState(k, "idle"));
      addLog({ kind: "err", text: "Lỗi: " + m.text });
      setBusy(false);
      break;
  }
}
connect();

function submit(text) {
  text = text.trim();
  if (!text || busy || ws?.readyState !== 1) return;
  addLog({ kind: "user", text, agents: Object.keys(TEAM) });
  ws.send(JSON.stringify({ text }));
  input.value = ""; setBusy(true);
}
document.getElementById("composer").onsubmit = (e) => { e.preventDefault(); submit(input.value); };
input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(input.value); } });
document.querySelectorAll("#suggest button").forEach((b) => (b.onclick = () => submit(b.textContent)));
