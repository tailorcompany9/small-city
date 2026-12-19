import * as THREE from 'three';

/* ============================================================ constants */
const GOODS_AR = { wheat:'قمح', vegetables:'خضار', fruit:'فاكهة', milk:'لبن', eggs:'بيض', cattle:'مواشي', wool:'صوف',
  flour:'طحين', bread:'خبز', meat:'لحم', fertilizer:'سماد', feed:'علف', clothes:'ملابس', tools:'أدوات' };
const TICKER_GOODS = ['bread','wheat','flour','vegetables','milk','meat','fertilizer','clothes'];

const BUILDING_SPOTS = {
  farm_wheat: { x:-36, z:-20, rot: 0.2 },
  farm_veg:   { x:-50, z: 16, rot: -0.3 },
  farm_fruit: { x: 36, z:-22, rot: -0.2 },
  livestock:  { x: 50, z: 18, rot: 0.25 },
  mill:       { x:-16, z:-16, rot: 0.0 },
  bakery:     { x: 16, z:-16, rot: 0.0 },
  butcher:    { x: 30, z: 12, rot: 0.0 },
  shop:       { x: -8, z: 14, rot: 0.0 },
  palace:     { x: 0,  z:-34, rot: 0.0 }
};
const ENTERABLE = new Set(['farm_wheat','mill','bakery','shop']);
const HOUSE_SPOTS = [];
for (const side of [-1, 1]) {
  for (let i = 0; i < 5; i++) {
    const x = -56 + i * 13;
    HOUSE_SPOTS.push({ x, z: side * (12 + (i % 2) * 2), rot: side > 0 ? Math.PI : 0 });
  }
  for (let i = 0; i < 5; i++) {
    const x = 22 + i * 11;
    HOUSE_SPOTS.push({ x, z: side * (26 + (i % 2) * 3), rot: side > 0 ? Math.PI : 0 });
  }
}

/* ============================================================ renderer */
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.1, 900);

/* ============================================================ textures */
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const grassTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#5c7a3f'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 5200; i++) {
    const x = Math.random() * w, y = Math.random() * h, s = 1 + Math.random() * 2.4;
    g.fillStyle = `rgba(${60 + Math.random() * 60},${90 + Math.random() * 70},${40 + Math.random() * 40},${0.25 + Math.random() * 0.5})`;
    g.fillRect(x, y, s, s * 1.6);
  }
}, [26, 26]);
const stoneTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#8d8577'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const px = x * 32 + (y % 2 ? 16 : 0), py = y * 32;
    const v = 118 + Math.random() * 44;
    g.fillStyle = `rgb(${v},${v - 8},${v - 20})`;
    g.beginPath(); g.roundRect(px + 1.5, py + 1.5, 29, 29, 6); g.fill();
  }
}, [10, 2]);
const woodTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#6b4a2c'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 60; i++) {
    g.strokeStyle = `rgba(${40 + Math.random() * 40},${25 + Math.random() * 25},${10 + Math.random() * 20},.55)`;
    g.lineWidth = 1 + Math.random() * 2;
    g.beginPath(); const y = Math.random() * h; g.moveTo(0, y); g.bezierCurveTo(w * .3, y + 6, w * .6, y - 6, w, y + 2); g.stroke();
  }
}, [2, 2]);
const roofTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#8c3f30'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const px = x * 16 + (y % 2 ? 8 : 0), py = y * 16;
    g.fillStyle = `rgb(${150 + Math.random() * 30},${70 + Math.random() * 20},${52 + Math.random() * 16})`;
    g.beginPath(); g.roundRect(px + 1, py + 1, 15, 15, 4); g.fill();
  }
}, [4, 3]);

/* ============================================================ world scene */
const world = new THREE.Scene();
world.fog = new THREE.Fog(0xbfd4e6, 130, 330);

const skyMat = new THREE.ShaderMaterial({
  uniforms: { top: { value: new THREE.Color(0x4a7fc1) }, bottom: { value: new THREE.Color(0xdfe9f2) }, offset: { value: 30 }, exponent: { value: 0.75 } },
  vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: 'uniform vec3 top; uniform vec3 bottom; uniform float offset; uniform float exponent; varying vec3 vP; void main(){ float h = normalize(vP + vec3(0.0,offset,0.0)).y; gl_FragColor = vec4(mix(bottom, top, pow(max(h,0.0), exponent)), 1.0); }',
  side: THREE.BackSide, depthWrite: false
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), skyMat);
world.add(sky);

const hemi = new THREE.HemisphereLight(0xdfeaff, 0x4a5a34, 0.9);
world.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d0, 2.1);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
const sc = sun.shadow.camera;
sc.left = -62; sc.right = 62; sc.top = 62; sc.bottom = -62; sc.near = 1; sc.far = 240;
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
world.add(sun, sun.target);
const moon = new THREE.DirectionalLight(0x9fb6ff, 0.0);
world.add(moon);

/* ground */
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
world.add(ground);

const plazaTex = stoneTex.clone(); plazaTex.needsUpdate = true; plazaTex.repeat.set(6, 6);
const plaza = new THREE.Mesh(new THREE.CircleGeometry(19, 48), new THREE.MeshStandardMaterial({ map: plazaTex, roughness: .95 }));
plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.02; plaza.receiveShadow = true;
world.add(plaza);

const streetTex = stoneTex.clone(); streetTex.needsUpdate = true; streetTex.repeat.set(30, 2.2);
const street = new THREE.Mesh(new THREE.PlaneGeometry(150, 11), new THREE.MeshStandardMaterial({ map: streetTex, roughness: .95, color: 0xb9b2a4 }));
street.rotation.x = -Math.PI / 2; street.position.set(0, 0.03, 0); street.receiveShadow = true;
world.add(street);
const crossTex = stoneTex.clone(); crossTex.needsUpdate = true; crossTex.repeat.set(2, 18);
const crossStreet = new THREE.Mesh(new THREE.PlaneGeometry(9, 96), new THREE.MeshStandardMaterial({ map: crossTex, roughness: .95, color: 0xb0a99b }));
crossStreet.rotation.x = -Math.PI / 2; crossStreet.position.set(0, 0.03, -12); crossStreet.receiveShadow = true;
world.add(crossStreet);

const colliders = [];
function addCollider(x, z, w, d, h) { colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, h: h || 6 }); }

/* ============================================================ helpers */
const windowPanes = [];
function signTexture(text, bg = '#2b2118', fg = '#f0dfae') {
  return canvasTex(512, 128, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(240,223,174,.55)'; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = fg; g.font = 'bold 62px "Segoe UI", Tahoma, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 4);
  });
}
function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m;
}
const plaster = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: .92 });
const woodMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: .8 });
const roofMat = (c) => new THREE.MeshStandardMaterial({ map: roofTex, color: c, roughness: .85 });

function roofPrism(w, d, h, mat) {
  const g = new THREE.BufferGeometry();
  const hw = w / 2, hd = d / 2;
  const v = new Float32Array([
    -hw, 0, -hd, hw, 0, -hd, hw, 0, hd, -hw, 0, hd, 0, h, -hd, 0, h, hd
  ]);
  const idx = [0, 1, 4, 1, 2, 5, 1, 5, 4, 2, 3, 5, 3, 0, 4, 3, 4, 5, 0, 3, 2, 0, 2, 1];
  g.setAttribute('position', new THREE.BufferAttribute(v, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; return m;
}

function makeWindow(w = 1.1, h = 1.3) {
  const g = new THREE.Group();
  const frame = box(w + .16, h + .16, .12, new THREE.MeshStandardMaterial({ color: 0x3a2c20, roughness: .8 }));
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({ color: 0x9dc0d6, emissive: 0xffc46b, emissiveIntensity: 0, roughness: .18, metalness: .45 }));
  pane.position.z = 0.07;
  g.add(frame, pane); windowPanes.push(pane);
  return g;
}

/* ============================================================ buildings */
const buildingMeshes = {};
function makeBuilding(key) {
  const spot = BUILDING_SPOTS[key];
  const g = new THREE.Group();
  g.position.set(spot.x, 0, spot.z); g.rotation.y = spot.rot;
  const kind = key.startsWith('farm') ? 'farm' : key === 'livestock' ? 'farm' : key === 'palace' ? 'palace' : key;
  const palette = {
    farm: [0xd8c9a3, 0xc8b48b], mill: [0xd9cdb4, 0x9c7b4e], bakery: [0xe2c9a8, 0xb3703f],
    butcher: [0xd6c3b0, 0x8f4a3a], shop: [0xe0d3b8, 0x4a6b52], palace: [0xe8e0cf, 0xc9a227]
  }[kind] || [0xd8c9a3, 0x8a6b46];

  const w = kind === 'palace' ? 20 : key === 'shop' ? 11 : 12;
  const d = kind === 'palace' ? 14 : 10;
  const h = kind === 'palace' ? 8 : key === 'mill' ? 7 : 5.4;

  const body = box(w, h, d, plaster(palette[0]), 0, h / 2, 0);
  g.add(body);
  const roof = roofPrism(w + 1.2, d + 1.2, kind === 'palace' ? 3.4 : 3.0, roofMat(palette[1]));
  roof.position.y = h; g.add(roof);

  // door
  const door = box(1.7, 2.7, .22, woodMat, 0, 1.35, d / 2 + .06);
  g.add(door);
  const lintel = box(2.2, .3, .3, new THREE.MeshStandardMaterial({ color: 0x5b4632, roughness: .8 }), 0, 2.85, d / 2 + .06);
  g.add(lintel);
  // step
  g.add(box(2.6, .18, 1.1, new THREE.MeshStandardMaterial({ color: 0x9a9384, roughness: 1 }), 0, .09, d / 2 + .6));

  // windows
  for (const sx of [-1, 1]) {
    const win = makeWindow(); win.position.set(sx * (w * .3), h * .62, d / 2 + .07); g.add(win);
  }
  const sideWin = makeWindow(1, 1.2); sideWin.position.set(w / 2 + .07, h * .6, 0); sideWin.rotation.y = Math.PI / 2; g.add(sideWin);

  // sign
  const name = { farm_wheat: 'مزرعة القمح', farm_veg: 'مزرعة الخضار', farm_fruit: 'بستان الفاكهة', livestock: 'مزرعة المواشي',
    mill: 'الطاحونة', bakery: 'المخبز', butcher: 'الجزارة', shop: 'الدكان', palace: 'قصر الاستيراد' }[key];
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.1),
    new THREE.MeshStandardMaterial({ map: signTexture(name), roughness: .7, emissive: 0x2a2418, emissiveIntensity: .35 }));
  sign.position.set(0, h + .35, d / 2 + .14); g.add(sign);

  // per-kind props
  if (kind === 'farm') {
    for (let i = 0; i < 6; i++) {
      const sack = new THREE.Mesh(new THREE.CylinderGeometry(.38, .45, 1.0, 10), new THREE.MeshStandardMaterial({ color: 0xb79a6a, roughness: 1 }));
      sack.position.set(-w / 2 + 1 + i * .9, .5, -d / 2 - 1.1 - (i % 2) * .9); sack.castShadow = true; g.add(sack);
    }
    for (let i = 0; i < 4; i++) {
      const crate = box(1.1, .8, 1.1, woodMat, w / 2 + .8, .4, -1.6 + i * 1.2); g.add(crate);
    }
  }
  if (key === 'mill') {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(2.1, .22, 8, 24), woodMat);
    wheel.position.set(-w / 2 - .6, 4.4, 0); wheel.rotation.y = Math.PI / 2; wheel.castShadow = true; g.add(wheel);
    for (let i = 0; i < 6; i++) {
      const spoke = box(4.0, .16, .16, woodMat, -w / 2 - .6, 4.4, 0); spoke.rotation.x = i * Math.PI / 6; g.add(spoke);
    }
  }
  if (key === 'bakery') {
    const chimney = box(1.2, 3.2, 1.2, plaster(0xb08a6a), w * .3, h + 1.6, -d * .2); g.add(chimney);
  }
  if (key === 'palace') {
    for (const sx of [-1, 1]) {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 12, 12), plaster(0xe8e0cf));
      tower.position.set(sx * (w / 2 + .4), 6, d / 2 - .5); tower.castShadow = true; g.add(tower);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(1.9, 2.4, 12), roofMat(0xc9a227));
      cap.position.set(sx * (w / 2 + .4), 13.2, d / 2 - .5); g.add(cap);
    }
    const flagPole = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, 4, 6), new THREE.MeshStandardMaterial({ color: 0x8b8b8b }));
    flagPole.position.set(0, h + 5, 0); g.add(flagPole);
    const flag = box(2.2, 1.2, .06, new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: .7 }), 1.1, h + 6.2, 0); g.add(flag);
  }
  if (key === 'shop') {
    // awning
    const awn = box(w + .6, .2, 2.2, new THREE.MeshStandardMaterial({ color: 0x8c3f30, roughness: .9 }), 0, 3.5, d / 2 + 1.1);
    awn.rotation.x = -0.18; g.add(awn);
  }

  world.add(g);
  addCollider(spot.x, spot.z, w + .6, d + .6, h + 3.6);
  buildingMeshes[key] = { group: g, door: new THREE.Vector3(spot.x + Math.sin(spot.rot) * (d / 2 + 2.2), 0, spot.z + Math.cos(spot.rot) * (d / 2 + 2.2)), name };
  return g;
}
Object.keys(BUILDING_SPOTS).forEach(makeBuilding);

/* ============================================================ houses */
const houseColors = [0xe6d8bd, 0xdfc7a8, 0xd8cfb6, 0xe9ddc6, 0xd2bda0];
HOUSE_SPOTS.forEach((s, i) => {
  const g = new THREE.Group(); g.position.set(s.x, 0, s.z); g.rotation.y = s.rot;
  const w = 7 + (i % 3), d = 6.5 + (i % 2), h = 4.2 + (i % 3) * .7;
  g.add(box(w, h, d, plaster(houseColors[i % houseColors.length]), 0, h / 2, 0));
  const roof = roofPrism(w + 1, d + 1, 2.4 + (i % 2) * .5, roofMat([0x8c3f30, 0x7a4a3a, 0x6b5b4a][i % 3]));
  roof.position.y = h; g.add(roof);
  g.add(box(1.4, 2.3, .2, woodMat, 0, 1.15, d / 2 + .05));
  for (const sx of [-1, 1]) { const win = makeWindow(.95, 1.1); win.position.set(sx * (w * .27), h * .6, d / 2 + .06); g.add(win); }
  const chim = box(.8, 1.8, .8, plaster(0xa08a72), w * .3, h + 1.2, -d * .25); g.add(chim);
  world.add(g);
  addCollider(s.x, s.z, w + .4, d + .4, h + 3);
});

/* ============================================================ trees, lamps, wall, fountain */
const treePositions = [];
for (let i = 0; i < 70; i++) {
  const x = (Math.random() - .5) * 150, z = (Math.random() - .5) * 150;
  if (Math.abs(z) < 9) continue;
  if (Math.hypot(x, z) < 24) continue;
  if (HOUSE_SPOTS.some(h => Math.abs(h.x - x) < 7 && Math.abs(h.z - z) < 7)) continue;
  if (Object.values(BUILDING_SPOTS).some(b => Math.abs(b.x - x) < 11 && Math.abs(b.z - z) < 11)) continue;
  treePositions.push({ x, z, s: .8 + Math.random() * .8, r: Math.random() * Math.PI });
}
const trunkGeo = new THREE.CylinderGeometry(.22, .34, 2.6, 6);
const trunkMesh = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 1 }), treePositions.length);
trunkMesh.castShadow = true;
const leafGeo = new THREE.IcosahedronGeometry(1.5, 0);
const leafMesh = new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ color: 0x3f6b34, roughness: .95, flatShading: true }), treePositions.length * 3);
leafMesh.castShadow = true;
const dummy = new THREE.Object3D();
treePositions.forEach((t, i) => {
  dummy.position.set(t.x, 1.3 * t.s, t.z); dummy.scale.set(t.s, t.s, t.s); dummy.rotation.set(0, t.r, 0); dummy.updateMatrix();
  trunkMesh.setMatrixAt(i, dummy.matrix);
  for (let k = 0; k < 3; k++) {
    const s = t.s * (1.0 - k * .18);
    dummy.position.set(t.x + Math.cos(k * 2.1) * .5 * t.s, 2.6 * t.s + k * .75 * t.s, t.z + Math.sin(k * 2.1) * .5 * t.s);
    dummy.scale.set(s * 1.15, s * .95, s * 1.15); dummy.rotation.set(t.r + k, t.r * 2 + k, 0); dummy.updateMatrix();
    leafMesh.setMatrixAt(i * 3 + k, dummy.matrix);
    leafMesh.setColorAt(i * 3 + k, new THREE.Color().setHSL(.28 + Math.random() * .05, .35, .28 + Math.random() * .1));
  }
});
world.add(trunkMesh, leafMesh);

const lampBulbs = [];
for (const z of [-4.6, 4.6]) {
  for (let x = -52; x <= 52; x += 17) {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(.09, .12, 4.4, 8), new THREE.MeshStandardMaterial({ color: 0x2e2e33, metalness: .6, roughness: .5 })));
    const arm = new THREE.Mesh(new THREE.SphereGeometry(.24, 10, 8), new THREE.MeshStandardMaterial({ color: 0xfff2cf, emissive: 0xffcf7a, emissiveIntensity: 0 }));
    arm.position.y = 4.5; g.add(arm); lampBulbs.push(arm.material);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(.42, .38, 8), new THREE.MeshStandardMaterial({ color: 0x2e2e33, metalness: .6, roughness: .5 }));
    cap.position.y = 4.82; g.add(cap);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(.3, .38, .5, 8), new THREE.MeshStandardMaterial({ color: 0x2e2e33, metalness: .6, roughness: .5 }));
    base.position.y = .25; g.add(base);
    world.add(g);
  }
}
const lampLight = new THREE.PointLight(0xffd9a0, 0, 34, 2); lampLight.position.set(0, 5, 0); world.add(lampLight);

const fountain = new THREE.Group();
fountain.add(new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.4, .7, 24), new THREE.MeshStandardMaterial({ map: stoneTex, roughness: .95 })));
const water = new THREE.Mesh(new THREE.CircleGeometry(3.8, 24), new THREE.MeshStandardMaterial({ color: 0x3f7fa8, roughness: .15, metalness: .3, transparent: true, opacity: .85 }));
water.rotation.x = -Math.PI / 2; water.position.y = .38; fountain.add(water);
const pillar = new THREE.Mesh(new THREE.CylinderGeometry(.5, .7, 2.6, 12), new THREE.MeshStandardMaterial({ map: stoneTex, roughness: .95 }));
pillar.position.y = 1.5; fountain.add(pillar);
const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.1, .4, 16), new THREE.MeshStandardMaterial({ map: stoneTex, roughness: .95 }));
bowl.position.y = 2.8; fountain.add(bowl);
fountain.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
world.add(fountain);
addCollider(0, 0, 8, 8, 3.4);

// wall with south gate
const wallMat = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: .95, color: 0xbfb7a6 });
function wallSeg(x, z, w, d) {
  const m = box(w, 5, d, wallMat, x, 2.5, z); world.add(m); addCollider(x, z, w, d, 5.5);
  const cap = box(w + .4, .5, d + .4, new THREE.MeshStandardMaterial({ color: 0x9d9483, roughness: 1 }), x, 5.2, z); world.add(cap);
}
wallSeg(0, -74, 152, 2); wallSeg(-74, 0, 2, 152); wallSeg(74, 0, 2, 152);
wallSeg(-46, 74, 60, 2); wallSeg(46, 74, 60, 2);
for (const sx of [-1, 1]) {
  const t = box(7, 9, 7, wallMat, sx * 18, 4.5, 74); world.add(t);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(5.2, 3, 4), roofMat(0x8c3f30)); cap.position.set(sx * 18, 10.5, 74); cap.rotation.y = Math.PI / 4; cap.castShadow = true; world.add(cap);
  addCollider(sx * 18, 74, 7, 7, 12);
}

/* ============================================================ characters */
function makePerson(colors) {
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: colors.skin, roughness: .8 });
  const cloth = new THREE.MeshStandardMaterial({ color: colors.cloth, roughness: .9 });
  const dark = new THREE.MeshStandardMaterial({ color: colors.dark, roughness: .9 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(.32, .72, 4, 10), cloth);
  torso.position.y = 1.16; torso.castShadow = true; g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(.26, 14, 12), skin);
  head.position.y = 1.83; head.castShadow = true; g.add(head);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(.265, 14, 10, 0, Math.PI * 2, 0, Math.PI * .55), dark);
  hair.position.y = 1.86; g.add(hair);
  const limbs = [];
  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(.09, .5, 3, 8), cloth);
    arm.position.set(sx * .38, 1.2, 0); arm.castShadow = true; g.add(arm); limbs.push({ mesh: arm, side: sx, kind: 'arm' });
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(.11, .52, 3, 8), dark);
    leg.position.set(sx * .16, .5, 0); leg.castShadow = true; g.add(leg); limbs.push({ mesh: leg, side: sx, kind: 'leg' });
  }
  g.userData.limbs = limbs;
  return g;
}
const SKINS = [0xd8ab86, 0xb97d55, 0x8d5a3b, 0xe8c2a0];
const CLOTHS = [0x3f5f8a, 0x8a3f3f, 0x3f8a5f, 0x6a5f8a, 0x8a7a3f, 0x555b66];

/* villagers */
const villagers = [];
const WAYPOINTS = [
  { x: 0, z: 6 }, { x: -8, z: 9 }, { x: 16, z: -10 }, { x: -16, z: -10 }, { x: 30, z: 8 },
  { x: 0, z: -28 }, { x: -40, z: -14 }, { x: 40, z: -16 }, { x: -22, z: 12 }, { x: 22, z: 12 }
];
for (let i = 0; i < 26; i++) {
  const p = makePerson({ skin: SKINS[i % SKINS.length], cloth: CLOTHS[i % CLOTHS.length], dark: 0x2f3440 });
  const home = HOUSE_SPOTS[i % HOUSE_SPOTS.length];
  p.userData = Object.assign(p.userData, { home: { x: home.x, z: home.z }, target: null, wait: Math.random() * 4, speed: 1.2 + Math.random() * .8, phase: Math.random() * 6 });
  p.position.set(home.x + (Math.random() - .5) * 4, 0, home.z + (Math.random() - .5) * 4);
  world.add(p); villagers.push(p);
}
function stepVillagers(dt, hour) {
  const night = hour < 6 || hour >= 20;
  for (const v of villagers) {
    const u = v.userData;
    if (!u.target) {
      u.wait -= dt;
      if (u.wait <= 0) {
        if (night) u.target = u.home;
        else if (Math.random() < .35) u.target = { x: -8 + (Math.random() - .5) * 3, z: 10 }; // shop queue
        else u.target = WAYPOINTS[(Math.random() * WAYPOINTS.length) | 0];
        u.wait = 2 + Math.random() * 5;
      }
      v.rotation.y += Math.sin(performance.now() * .0008 + u.phase) * .0006;
      continue;
    }
    const dx = u.target.x - v.position.x, dz = u.target.z - v.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.2) { u.target = null; u.wait = 2 + Math.random() * 6; continue; }
    const sp = u.speed * (night ? 1.25 : 1);
    v.position.x += dx / dist * sp * dt; v.position.z += dz / dist * sp * dt;
    v.rotation.y = Math.atan2(dx, dz);
    const swing = Math.sin(performance.now() * .008 * sp) * .5;
    for (const l of u.limbs) l.mesh.rotation.x = l.side > 0 ? swing : -swing;
  }
}

/* caravan truck */
const truck = new THREE.Group();
{
  const cab = box(2.4, 2.2, 2.6, new THREE.MeshStandardMaterial({ color: 0x2f4a6b, roughness: .6, metalness: .25 }), 0, 1.5, 2.6);
  const bed = box(2.6, 2.6, 5.4, new THREE.MeshStandardMaterial({ map: woodTex, roughness: .85 }), 0, 1.7, -1.2);
  const canopy = box(2.7, .25, 5.6, new THREE.MeshStandardMaterial({ color: 0x8c6b4a, roughness: .9 }), 0, 3.05, -1.2);
  truck.add(cab, bed, canopy);
  for (const [x, z] of [[-1.2, 2.4], [1.2, 2.4], [-1.2, -1.6], [1.2, -1.6], [-1.2, -3.2], [1.2, -3.2]]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(.55, .55, .4, 12), new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: .9 }));
    w.rotation.z = Math.PI / 2; w.position.set(x, .55, z); w.castShadow = true; truck.add(w);
  }
  truck.traverse(o => { if (o.isMesh) o.castShadow = true; });
  truck.visible = false; truck.position.set(0, 0, 78);
  world.add(truck);
}

/* ============================================================ player */
const player = makePerson({ skin: 0xd8ab86, cloth: 0x2f5f8f, dark: 0x24303c });
player.position.set(12, 0, 2);
world.add(player);
const playerState = { vy: 0, yaw: Math.PI, walk: 0, moving: false };

/* ============================================================ interiors */
const interiors = {};
function makeInterior(key) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d0f12);
  scene.fog = new THREE.Fog(0x0d0f12, 18, 40);
  const W = 16, D = 12, H = 4.6;
  const floorMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: .9, color: 0xcfc0a8 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const wallMat2 = new THREE.MeshStandardMaterial({ color: key === 'bakery' ? 0xd8c3a6 : 0xcbbfae, roughness: .95 });
  const mk = (w, h, d, x, y, z) => { const m = box(w, h, d, wallMat2, x, y, z); scene.add(m); return m; };
  mk(W, H, .3, 0, H / 2, -D / 2); mk(W, H, .3, 0, H / 2, D / 2); mk(.3, H, D, -W / 2, H / 2, 0); mk(.3, H, D, W / 2, H / 2, 0);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ color: 0x6b5a44, roughness: 1 }));
  ceil.rotation.x = Math.PI / 2; ceil.position.y = H; scene.add(ceil);
  // lights
  scene.add(new THREE.HemisphereLight(0xffe9c9, 0x4a3f30, 1.15));
  const lamp = new THREE.PointLight(0xffd39a, 55, 26, 2); lamp.position.set(0, 3.6, 0); lamp.castShadow = true;
  lamp.shadow.mapSize.set(1024, 1024); scene.add(lamp);
  const exitDoor = box(1.8, 2.8, .18, new THREE.MeshStandardMaterial({ color: 0x2a5a3a, emissive: 0x1c3f28, emissiveIntensity: .6 }), 0, 1.4, D / 2 - .2);
  scene.add(exitDoor);
  const exitGlow = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 3.2), new THREE.MeshBasicMaterial({ color: 0x7fe0a0, transparent: true, opacity: .18 }));
  exitGlow.position.set(0, 1.7, D / 2 - .32); scene.add(exitGlow);

  const props = new THREE.Group(); scene.add(props);
  if (key === 'shop') {
    props.add(box(7, 1.1, 1.4, woodMat, 0, .55, .2));
    for (let i = 0; i < 3; i++) {
      const shelf = box(6.4, .16, .9, woodMat, 0, 1.4 + i * 1.05, -3.4); props.add(shelf);
      for (let k = 0; k < 7; k++) {
        const jar = new THREE.Mesh(new THREE.CylinderGeometry(.18, .2, .38, 8), new THREE.MeshStandardMaterial({ color: [0xc9a227, 0x8a3f3f, 0x3f8a5f][(i + k) % 3], roughness: .6 }));
        jar.position.set(-2.7 + k * .9, 1.6 + i * 1.05, -3.4); props.add(jar);
      }
    }
  } else if (key === 'bakery') {
    const oven = box(4.2, 3, 2.6, new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: .95 }), -3.6, 1.5, -3.2); props.add(oven);
    const fire = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.1), new THREE.MeshBasicMaterial({ color: 0xff9a3c }));
    fire.position.set(-3.6, 1.1, -1.88); props.add(fire);
    const ovenLight = new THREE.PointLight(0xff7a2a, 14, 12, 2); ovenLight.position.set(-3.6, 1.2, -2.4); props.add(ovenLight);
    props.add(box(5, 1.1, 2.2, woodMat, 2.4, .55, -.4));
    for (let i = 0; i < 8; i++) {
      const loaf = new THREE.Mesh(new THREE.CapsuleGeometry(.22, .34, 3, 8), new THREE.MeshStandardMaterial({ color: 0xc98a4a, roughness: .85 }));
      loaf.rotation.z = Math.PI / 2; loaf.position.set(.6 + (i % 4) * 1.1, 1.24, -1 + Math.floor(i / 4) * .9); props.add(loaf);
    }
  } else if (key === 'mill') {
    const stone1 = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, .55, 24), new THREE.MeshStandardMaterial({ color: 0x9a9384, roughness: 1 }));
    stone1.position.set(-3.4, 1.2, -2.6); stone1.rotation.x = Math.PI / 2; props.add(stone1);
    const stone2 = stone1.clone(); stone2.position.set(-3.4, 1.2, -3.3); props.add(stone2);
    for (let i = 0; i < 5; i++) {
      const sack = new THREE.Mesh(new THREE.CylinderGeometry(.4, .48, 1.1, 10), new THREE.MeshStandardMaterial({ color: 0xd8cbb0, roughness: 1 }));
      sack.position.set(1.5 + i * .8, .55, -3.4); props.add(sack);
    }
    const gear = new THREE.Mesh(new THREE.TorusGeometry(1.5, .18, 8, 20), woodMat);
    gear.position.set(3.6, 2.4, -3.9); props.add(gear);
  } else {
    for (let i = 0; i < 7; i++) {
      const sack = new THREE.Mesh(new THREE.CylinderGeometry(.42, .5, 1.1, 10), new THREE.MeshStandardMaterial({ color: 0xc2a878, roughness: 1 }));
      sack.position.set(-4.4 + i * 1.2, .55, -3.3 + (i % 2) * .9); props.add(sack);
    }
    for (let i = 0; i < 6; i++) {
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, 1.9, 5), new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: .9 }));
      stalk.position.set(2 + (i % 3) * .5, .95, -2 + Math.floor(i / 3) * .5); stalk.rotation.z = .12 * (i - 2); props.add(stalk);
    }
    props.add(box(3.4, 1.0, 1.6, woodMat, 3.4, .5, 1.4));
  }
  // station marker
  const station = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, .06, 24), new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: .35 }));
  station.position.set(0, .05, 2.6); scene.add(station);
  props.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { scene, exit: { x: 0, z: D / 2 - 1.2 }, station: { x: 0, z: 2.6 }, W, D };
}
ENTERABLE.forEach(k => { interiors[k] = makeInterior(k); });

let activeScene = world;
let inside = null;

/* ============================================================ input */
const keys = new Set();
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  keys.add(k);
  if (k === 'e') { e.preventDefault(); interact(); }
  if (k === 'escape') closePanel();
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
let dragging = false, lastX = 0, lastY = 0, camYaw = Math.PI / 2, camPitch = .40;
canvas.addEventListener('pointerdown', e => { dragging = true; lastX = e.clientX; lastY = e.clientY; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointerup', e => { dragging = false; });
canvas.addEventListener('pointermove', e => {
  if (!dragging) return;
  camYaw -= (e.clientX - lastX) * .005;
  camPitch = Math.max(.05, Math.min(.95, camPitch + (e.clientY - lastY) * .003));
  lastX = e.clientX; lastY = e.clientY;
});
canvas.addEventListener('wheel', e => { camDist = Math.max(3.5, Math.min(14, camDist + e.deltaY * .01)); }, { passive: true });
let camDist = 10.5;

document.querySelectorAll('#touchpad button[data-k]').forEach(b => {
  const k = b.dataset.k;
  b.addEventListener('pointerdown', () => keys.add(k));
  b.addEventListener('pointerup', () => keys.delete(k));
  b.addEventListener('pointerleave', () => keys.delete(k));
});
document.getElementById('touchE').addEventListener('click', interact);
if (matchMedia('(pointer:coarse)').matches) { document.getElementById('touchpad').classList.remove('hidden'); }

/* ============================================================ collision */
function blocked(x, z, r = .55, y = 0) {
  for (const c of colliders) {
    if (y !== null && y > c.h) continue;
    if (x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r) return true;
  }
  return false;
}
function moveWithCollision(pos, dx, dz) {
  if (!blocked(pos.x + dx, pos.z)) pos.x += dx;
  if (!blocked(pos.x, pos.z + dz)) pos.z += dz;
  pos.x = Math.max(-70, Math.min(70, pos.x));
  pos.z = Math.max(-70, Math.min(70, pos.z));
}

/* ============================================================ camera + loop */
const clock = new THREE.Clock();
let lastState = 0;
function updateCamera(dt) {
  if (inside) {                     // fixed room view for interiors
    camera.position.lerp(new THREE.Vector3(0, 4.6, 5.6), 1 - Math.pow(0.002, dt));
    camera.lookAt(0, 1.0, -1.2);
    return;
  }
  const target = new THREE.Vector3(player.position.x, player.position.y + 1.6, player.position.z);
  const dirX = Math.sin(camYaw), dirZ = Math.cos(camYaw);
  let dist = camDist;
  for (let i = 1; i <= 8; i++) {           // keep the camera out of walls
    const t = (i / 8) * camDist;
    const cy = target.y + Math.sin(camPitch) * t + 1.2;
    if (blocked(target.x + dirX * t, target.z + dirZ * t, .45, cy)) { dist = Math.max(2.6, t - .7); break; }
  }
  const off = new THREE.Vector3(
    dirX * Math.cos(camPitch) * dist,
    Math.sin(camPitch) * dist + 1.2,
    dirZ * Math.cos(camPitch) * dist
  );
  const desired = target.clone().add(off);
  camera.position.lerp(desired, 1 - Math.pow(0.001, dt));
  if (inside) {
    const s = interiors[inside];
    camera.position.x = Math.max(-s.W / 2 + .8, Math.min(s.W / 2 - .8, camera.position.x));
    camera.position.z = Math.max(-s.D / 2 + .8, Math.min(s.D / 2 - .8, camera.position.z));
    camera.position.y = Math.min(camera.position.y, 3.7);
  }
  camera.lookAt(target);
}

function updatePlayer(dt) {
  let ix = 0, iz = 0;
  if (keys.has('w') || keys.has('arrowup')) iz -= 1;
  if (keys.has('s') || keys.has('arrowdown')) iz += 1;
  if (keys.has('a') || keys.has('arrowleft')) ix -= 1;
  if (keys.has('d') || keys.has('arrowright')) ix += 1;
  const len = Math.hypot(ix, iz);
  playerState.moving = len > 0;
  const speed = (keys.has('shift') ? 7 : 4.2) * (inside ? .8 : 1);
  if (len > 0) {
    ix /= len; iz /= len;
    const sin = Math.sin(camYaw), cos = Math.cos(camYaw);
    const dx = (ix * cos + iz * sin) * speed * dt;
    const dz = (-ix * sin + iz * cos) * speed * dt;
    if (inside) {
      const s = interiors[inside];
      player.position.x = Math.max(-s.W / 2 + 1, Math.min(s.W / 2 - 1, player.position.x + dx));
      player.position.z = Math.max(-s.D / 2 + 1, Math.min(s.D / 2 - 1, player.position.z + dz));
    } else {
      moveWithCollision(player.position, dx, dz);
    }
    player.rotation.y = Math.atan2(dx, dz);
    playerState.walk += dt * speed * 2.2;
  } else {
    playerState.walk += dt * 1.2;
  }
  const swing = playerState.moving ? Math.sin(playerState.walk) * .62 : Math.sin(playerState.walk * .4) * .05;
  for (const l of player.userData.limbs) l.mesh.rotation.x = l.side > 0 ? swing : -swing;
  player.position.y = Math.abs(Math.sin(playerState.walk)) * (playerState.moving ? .045 : 0);
}

window.__dbg = { renderer, camera, world, player, sky, sun, hemi, colliders, get inside(){return inside;} };
function animate() {
  const dt = Math.min(clock.getDelta(), .1);
  updatePlayer(dt);
  updateCamera(dt);
  updateWorldLight();
  updateNpcsAndTruck(dt);
  renderer.render(activeScene, camera);
  window.__frames = (window.__frames||0)+1;
}

/* ============================================================ daylight */
let worldState = null;
function clockMinutes() {
  if (!worldState) return 8 * 60;
  const base = worldState.clock.day * 1440 + worldState.clock.minute;
  const elapsed = (Date.now() - worldState.now) / 1000 * 2; // 2 game minutes per real second
  return (base + elapsed) % 1440;
}
const skyTop = new THREE.Color(), skyBot = new THREE.Color(), fogC = new THREE.Color();
const DAY = { top: new THREE.Color(0x4a86cf), bot: new THREE.Color(0xdcebf7), sun: 3.4, hemi: 1.25, fog: new THREE.Color(0xc9dcee) };
const DUSK = { top: new THREE.Color(0x2b3a6b), bot: new THREE.Color(0xf0a06a), sun: 1.1, hemi: .5, fog: new THREE.Color(0xe0a98a) };
const NIGHT = { top: new THREE.Color(0x070b18), bot: new THREE.Color(0x18243c), sun: .06, hemi: .22, fog: new THREE.Color(0x101a2b) };
function mixPal(a, b, t) {
  return { top: a.top.clone().lerp(b.top, t), bot: a.bot.clone().lerp(b.bot, t), sun: a.sun + (b.sun - a.sun) * t, hemi: a.hemi + (b.hemi - a.hemi) * t, fog: a.fog.clone().lerp(b.fog, t) };
}
function updateWorldLight() {
  const m = clockMinutes();
  const hour = m / 60;
  let pal;
  if (hour >= 6 && hour <= 17) pal = DAY;
  else if (hour > 17 && hour < 20) pal = mixPal(DAY, DUSK, Math.min(1, (hour - 17) / 2));
  else if (hour >= 20 && hour < 22) pal = mixPal(DUSK, NIGHT, (hour - 20) / 2);
  else if (hour >= 22 || hour < 4) pal = NIGHT;
  else pal = mixPal(NIGHT, DAY, (hour - 4) / 2);
  skyMat.uniforms.top.value.copy(pal.top);
  skyMat.uniforms.bottom.value.copy(pal.bot);
  world.fog.color.copy(pal.fog);
  world.background = null;
  const angle = ((m / 1440) * Math.PI * 2) - Math.PI / 2;
  sun.position.set(Math.cos(angle) * 120, Math.max(-40, Math.sin(angle) * 120), 60);
  sun.target.position.set(0, 0, 0);
  sun.intensity = Math.max(0, pal.sun);
  hemi.intensity = pal.hemi;
  const night = hour < 6.2 || hour > 19.4;
  const lit = night ? 1.5 : 0;
  for (const p of windowPanes) p.material.emissiveIntensity += (lit - p.material.emissiveIntensity) * .08;
  for (const b of lampBulbs) b.emissiveIntensity += (night ? 2.2 : 0 - b.emissiveIntensity) * .08;
  lampLight.intensity += ((night ? 26 : 0) - lampLight.intensity) * .08;
  if (activeScene !== world) { /* interiors keep their own light */ }
}

function updateNpcsAndTruck(dt) {
  const hour = clockMinutes() / 60;
  stepVillagers(dt, hour);
  const ships = worldState ? worldState.shipments : [];
  if (!ships || !ships.length) { truck.visible = false; return; }
  const next = ships[0];
  const total = 90000; // 90s lead
  const remain = Math.max(0, new Date(next.arrives_at).getTime() - Date.now());
  const p = 1 - remain / total;
  truck.visible = true;
  const path = [{ x: 0, z: 78 }, { x: 0, z: 40 }, { x: 0, z: -18 }];
  const t = Math.min(1, Math.max(0, p)) * (path.length - 1);
  const i = Math.min(path.length - 2, Math.floor(t)), f = t - i;
  truck.position.x = path[i].x + (path[i + 1].x - path[i].x) * f;
  truck.position.z = path[i].z + (path[i + 1].z - path[i].z) * f;
  truck.rotation.y = Math.atan2(path[i + 1].x - path[i].x, path[i + 1].z - path[i].z);
}

/* ============================================================ interaction */
let near = null;
function nearestTarget() {
  if (inside) {
    const s = interiors[inside];
    if (Math.hypot(player.position.x - s.station.x, player.position.z - s.station.z) < 2.2) return { type: 'station', key: inside };
    if (Math.hypot(player.position.x - s.exit.x, player.position.z - s.exit.z) < 2.4) return { type: 'exit' };
    return null;
  }
  let best = null, bestD = 4.2;
  for (const [key, m] of Object.entries(buildingMeshes)) {
    const d = Math.hypot(player.position.x - m.door.x, player.position.z - m.door.z);
    if (d < bestD) { bestD = d; best = { type: 'building', key }; }
  }
  return best;
}
function promptFor(t) {
  if (!t) return '';
  if (t.type === 'exit') return 'اخرج من المكان';
  if (t.type === 'station') return 'افتح ' + buildingMeshes[t.key].name;
  const name = buildingMeshes[t.key].name;
  return ENTERABLE.has(t.key) ? 'ادخل ' + name : name;
}
function interact() {
  const t = nearestTarget();
  if (!t) return;
  if (t.type === 'exit') { exitInterior(); return; }
  if (t.type === 'building' && ENTERABLE.has(t.key)) { enterInterior(t.key); return; }
  if (t.type === 'station') { openBuildingPanel(t.key); return; }
  if (t.type === 'building') { openBuildingPanel(t.key); }
}
let camDistSaved = 10.5;
function enterInterior(key) {
  inside = key; activeScene = interiors[key].scene; interiors[key].scene.add(player);
  player.position.set(0, 0, interiors[key].D / 2 - 1.6);
  camDistSaved = camDist;
  camYaw = Math.PI; camPitch = .28;
}
function exitInterior() {
  const key = inside;
  inside = null; activeScene = world; world.add(player);
  camDist = camDistSaved; camPitch = .40;
  const m = buildingMeshes[key];
  player.position.set(m.door.x, 0, m.door.z + 1.6);
  camYaw = Math.PI;
}

/* ============================================================ ui + net */
let TOKEN = localStorage.getItem('sc_token') || '';
let ME = null;
const $ = (id) => document.getElementById(id);
function toast(msg, bad) {
  const t = $('toast'); t.textContent = msg; t.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(t._h); t._h = setTimeout(() => { t.className = 'toast'; }, 2600);
}
async function api(path, body) {
  const res = await fetch(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.assign({ token: TOKEN }, body || {}))
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { toast(data.error || 'حصلت مشكلة', true); throw new Error(data.error || 'err'); }
  return data;
}
async function login(name) {
  const res = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
  const data = await res.json();
  if (!res.ok) { $('loginErr').textContent = data.error || 'مشكلة في الدخول'; return; }
  TOKEN = data.token; localStorage.setItem('sc_token', TOKEN);
  $('login').classList.add('hidden'); $('hud').classList.remove('hidden');
  await refresh(true);
}
$('loginBtn').addEventListener('click', () => login($('nameInput').value));
$('nameInput').addEventListener('keydown', e => { if (e.key === 'Enter') login($('nameInput').value); });

async function refresh(first) {
  try {
    const res = await fetch('/api/state?token=' + encodeURIComponent(TOKEN));
    if (res.status === 401) { localStorage.removeItem('sc_token'); location.reload(); return; }
    const data = await res.json();
    data.now = Date.now();
    worldState = data; ME = data.player;
    $('login').classList.add('hidden'); $('hud').classList.remove('hidden');
    renderHud(data);
    if (openPanelKey) renderPanel(openPanelKey);
    if (first) { player.position.set(12, 0, 2); }
  } catch (e) { /* offline */ }
}
setInterval(() => { if (TOKEN) refresh(false); }, 4000);
setInterval(() => { if (TOKEN && !inside) api('/api/pos', { x: player.position.x, z: player.position.z }).catch(() => {}); }, 9000);

const fmt = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');
function renderHud(s) {
  $('coins').textContent = fmt(s.player.coins);
  const m = Math.floor(s.clock.minute);
  const hh = String(Math.floor(m / 60)).padStart(2, '0'), mm = String(m % 60).padStart(2, '0');
  $('dayLabel').textContent = 'يوم ' + s.clock.day;
  $('timeLabel').textContent = hh + ':' + mm;
  const h = m / 60;
  $('phaseLabel').textContent = h < 6 ? 'ليل' : h < 11 ? 'صباح' : h < 15 ? 'ظهر' : h < 19 ? 'عصر' : 'ليل';
  if (!renderHud.prev) renderHud.prev = {};
  const parts = [];
  for (const g of TICKER_GOODS) {
    const p = s.market[g] ? s.market[g].price : 0;
    const prev = renderHud.prev[g];
    const arrow = prev == null ? '' : p > prev + .01 ? '<span class="up">▲</span>' : p < prev - .01 ? '<span class="down">▼</span>' : '';
    renderHud.prev[g] = p;
    parts.push(`<div class="tick"><span class="g">${GOODS_AR[g]}</span><span class="p">${fmt(p)}</span>${arrow}</div>`);
  }
  $('ticker').innerHTML = parts.join('');
}

/* ============================================================ panels */
let openPanelKey = null;
function closePanel() { openPanelKey = null; $('panel').classList.add('hidden'); }
$('pClose').addEventListener('click', closePanel);
$('panel').addEventListener('click', e => { if (e.target.id === 'panel') closePanel(); });

const TRADE_GOODS = {
  farm_wheat: { buy: ['wheat'], sell: ['fertilizer'] },
  farm_veg: { buy: ['vegetables'], sell: ['fertilizer'] },
  farm_fruit: { buy: ['fruit'], sell: ['fertilizer'] },
  livestock: { buy: ['milk', 'eggs', 'cattle', 'wool'], sell: ['feed'] },
  mill: { buy: ['flour'], sell: ['wheat'] },
  bakery: { buy: ['bread'], sell: ['flour'] },
  butcher: { buy: ['meat'], sell: ['cattle'] },
  shop: { buy: ['bread', 'vegetables', 'fruit', 'milk', 'eggs', 'meat', 'clothes', 'tools'], sell: ['bread', 'vegetables', 'fruit', 'milk', 'eggs', 'meat'] },
  palace: { buy: [], sell: [] }
};

function openBuildingPanel(key) { openPanelKey = key; $('panel').classList.remove('hidden'); renderPanel(key); }

function renderPanel(key) {
  if (!worldState) return;
  const s = worldState, b = s.buildings[key], def = s.buildingDefs[key];
  const name = buildingMeshes[key].name;
  $('pTitle').textContent = name;
  const owner = b.ownerId ? (b.ownerId === ME.id ? 'المكان بتاعك' : 'ملك: ' + (s.player.id === b.ownerId ? s.player.name : 'تاجر آخر')) : 'ملك المدينة';
  $('pSub').textContent = owner + ' · ' + (def.cycle ? (b.active ? 'الإنتاج شغال' : 'الإنتاج واقف') : 'بيع وشراء');
  const rows = [];
  rows.push(`<div class="box"><h3>المخزون والأسعار</h3><div class="goods">`);
  const trade = TRADE_GOODS[key] || { buy: [], sell: [] };
  for (const g of trade.buy) {
    const stock = Math.floor(b.stock[g] || 0), p = +(s.market[g].price * 1.18).toFixed(1);
    rows.push(`<div class="n">${GOODS_AR[g]} <span class="tag local">محلي</span></div><div class="mono">${p} د.ك</div>
      <div class="qty"><button data-act="buy" data-g="${g}" data-q="1" ${stock < 1 ? 'disabled' : ''}>شراء 1</button>
      <button data-act="buy" data-g="${g}" data-q="5" ${stock < 5 ? 'disabled' : ''}>٥</button>
      <span class="muted">${stock}</span></div>`);
  }
  for (const g of trade.sell) {
    const mine = Math.floor((s.inventory[g] || 0)), p = +(s.market[g].price * .86).toFixed(1);
    rows.push(`<div class="n">بيع ${GOODS_AR[g]} ${mine ? '' : '<span class="muted">(مش معاك)</span>'}</div><div class="mono">${p} د.ك</div>
      <div class="qty"><button data-act="sell" data-g="${g}" data-q="1" ${mine < 1 ? 'disabled' : ''}>بيع 1</button>
      <button data-act="sell" data-g="${g}" data-q="5" ${mine < 5 ? 'disabled' : ''}>٥</button>
      <span class="muted">${mine}</span></div>`);
  }
  rows.push(`</div></div>`);

  if (def.cycle) {
    const inputs = Object.entries(def.in).map(([g, q]) => `${GOODS_AR[g]} ${q}`).join(' + ') || 'مفيش';
    const outputs = Object.entries(def.out).map(([g, q]) => `${GOODS_AR[g]} ${q}`).join(' + ');
    const prog = Math.min(100, Math.round((b.progress / def.cycle) * 100));
    rows.push(`<div class="box"><h3>خط الإنتاج</h3>
      <div class="line"><span>المدخلات</span><span>${inputs}</span></div>
      <div class="line"><span>المخرجات</span><span>${outputs}</span></div>
      <div class="line"><span>تكلفة الدورة</span><span>${def.cost} د.ك</span></div>
      <div class="line"><span>مدة الدورة</span><span>${def.cycle} ثانية</span></div>
      <div class="line"><span>التقدم</span><span>${prog}%</span></div>
      ${b.ownerId === ME.id ? `<button class="btn ${b.active ? 'stop' : 'own'}" data-act="toggle">${b.active ? 'وقّف الإنتاج' : 'شغّل الإنتاج'}</button>` : ''}
      </div>`);
  }
  if (!b.ownerId) {
    rows.push(`<div class="box"><h3>الملكية</h3><div class="line"><span>سعر المكان</span><span>${def.price} د.ك</span></div>
      <button class="btn own" data-act="own" ${ME.coins < def.price ? 'disabled' : ''}>اشتري المكان</button>
      <div class="muted">لو اشتريته، الإنتاج بيشتغل ويجيبلك دخل من طلبات السكان، وتقدر توقفه في أي وقت.</div></div>`);
  }
  const inv = Object.entries(s.inventory || {}).filter(([, q]) => q > 0);
  rows.push(`<div class="box"><h3>معاك</h3><div class="muted">${inv.length ? inv.map(([g, q]) => `${GOODS_AR[g]} ${Math.floor(q)}`).join(' · ') : 'مفيش بضاعة'}</div></div>`);
  if (key === 'palace') rows.push(importBox(s));
  $('pBody').innerHTML = rows.join('');
}

function importBox(s) {
  const list = ['fertilizer', 'feed', 'clothes', 'tools'];
  let h = `<div class="box"><h3>طلبات الاستيراد من القصر</h3><div class="muted" style="margin-bottom:8px">السماد والعلف والملابس والأدوات مش بتتصنع هنا. القافلة بتوصل بعد دقيقة ونص.</div><div class="goods">`;
  for (const g of list) {
    const unit = +(s.market[g].price * 1.45).toFixed(1);
    const customs = +(unit * 1 * .08).toFixed(1);
    h += `<div class="n">${GOODS_AR[g]} <span class="tag imp">مستورد</span></div><div class="mono">${unit} + ${customs}</div>
      <div class="qty"><button data-act="import" data-g="${g}" data-q="1">١</button><button data-act="import" data-g="${g}" data-q="5">٥</button></div>`;
  }
  h += `</div></div>`;
  if (s.shipments && s.shipments.length) {
    h += `<div class="box"><h3>الشحنات</h3>`;
    for (const sh of s.shipments) {
      const remain = Math.max(0, Math.round((new Date(sh.arrives_at).getTime() - Date.now()) / 1000));
      h += `<div class="line"><span>${GOODS_AR[sh.good]} × ${Math.floor(sh.qty)}</span><span>${remain ? 'القافلة في الطريق · ' + remain + ' ث' : 'وصلت'}</span></div>`;
    }
    h += `</div>`;
  }
  return h;
}

$('pBody').addEventListener('click', async e => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const act = btn.dataset.act, g = btn.dataset.g, q = +btn.dataset.q || 1, key = openPanelKey;
  btn.disabled = true;
  try {
    if (act === 'buy') { const r = await api('/api/buy', { building: key, good: g, qty: q }); toast('اشتريت ' + q + ' ' + GOODS_AR[g]); }
    else if (act === 'sell') { await api('/api/sell', { building: key, good: g, qty: q }); toast('بعت ' + q + ' ' + GOODS_AR[g]); }
    else if (act === 'own') { await api('/api/own', { building: key }); toast('بقى المكان بتاعك'); }
    else if (act === 'toggle') { await api('/api/toggle', { building: key }); toast('تم'); }
    else if (act === 'import') { const r = await api('/api/import', { good: g, qty: q }); toast('طلبك اتبعت للقصر · ' + fmt(r.total) + ' د.ك'); }
    await refresh(false);
  } catch (err) { btn.disabled = false; }
});

/* ============================================================ boot */
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
function boot() {
  if (TOKEN) refresh(true);
  else { $('login').classList.remove('hidden'); }
  renderer.setAnimationLoop(animate);
}
boot();
setInterval(() => {
  const t = nearestTarget();
  near = t;
  const p = $('prompt');
  if (t) { $('promptText').textContent = promptFor(t); p.classList.remove('hidden'); }
  else p.classList.add('hidden');
}, 200);
