import * as THREE from "three";
import type { Mission, SpecialistId } from "./data";

export interface Obstacle {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface SoldierRig {
  group: THREE.Group;
  ring: THREE.Mesh;
  marker: THREE.Group;
  legs: THREE.Group[];
  arms: THREE.Group[];
}

export interface World {
  objective: THREE.Group;
  extraction: THREE.Group;
  obstacles: Obstacle[];
  targetPosition: THREE.Vector3;
  extractionPosition: THREE.Vector3;
  animate: (time: number, objectiveDone: boolean) => void;
}

const material = (color: THREE.ColorRepresentation, roughness = 0.9, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

const pineDark = ["#283c31", "#344a37", "#3b503b", "#405442", "#2e4539"];
const rockColors = ["#6d756e", "#7b8179", "#59655e", "#888b7e"];

function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function box(
  parent: THREE.Object3D,
  width: number,
  height: number,
  depth: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  cast = true,
) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function cylinder(
  parent: THREE.Object3D,
  radiusTop: number,
  radiusBottom: number,
  height: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  sides = 10,
) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radiusTop, radiusBottom, height, sides),
    mat,
  );
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function beam(
  parent: THREE.Object3D,
  start: THREE.Vector3,
  end: THREE.Vector3,
  radius: number,
  mat: THREE.Material,
) {
  const direction = end.clone().sub(start);
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, direction.length(), 6),
    mat,
  );
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

function texture(url: string, repeatX: number, repeatY: number, renderer: THREE.WebGLRenderer) {
  const result = new THREE.TextureLoader().load(url);
  result.colorSpace = THREE.SRGBColorSpace;
  result.wrapS = result.wrapT = THREE.RepeatWrapping;
  result.repeat.set(repeatX, repeatY);
  result.anisotropy = Math.min(12, renderer.capabilities.getMaxAnisotropy());
  return result;
}

function addRock(parent: THREE.Object3D, x: number, z: number, scale: number, rng: () => number) {
  const mesh = new THREE.Mesh(
    new THREE.DodecahedronGeometry(scale, 0),
    material(rockColors[Math.floor(rng() * rockColors.length)], 1),
  );
  mesh.position.set(x, scale * 0.34, z);
  mesh.scale.set(1.2 + rng() * 0.5, 0.5 + rng() * 0.35, 0.9 + rng() * 0.6);
  mesh.rotation.set(rng() * 0.45, rng() * 6.28, rng() * 0.35);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
}

function addPine(parent: THREE.Object3D, x: number, z: number, size: number, rng: () => number) {
  const tree = new THREE.Group();
  tree.position.set(x, 0, z);
  const trunk = material("#514b3d");
  const greens = pineDark.map((color) => material(color, 1));
  cylinder(tree, 0.09 * size, 0.17 * size, 2.2 * size, trunk, 0, 1.05 * size, 0, 7);
  for (let level = 0; level < 4; level++) {
    const height = (1.18 + level * 0.62) * size;
    const radius = (1.07 - level * 0.18) * size;
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(radius, 1.7 * size, 8),
      greens[Math.floor(rng() * greens.length)],
    );
    cone.position.y = height;
    cone.rotation.y = rng() * Math.PI;
    cone.castShadow = level < 2;
    cone.receiveShadow = true;
    tree.add(cone);
  }
  tree.rotation.y = rng() * Math.PI * 2;
  parent.add(tree);
}

function addPhotoPine(
  parent: THREE.Object3D,
  x: number,
  z: number,
  size: number,
  sparse: boolean,
  foliage: THREE.Material,
) {
  const height = (sparse ? 5.1 : 4.25) * size;
  const width = (sparse ? 2.55 : 2.7) * size;
  const tree = new THREE.Mesh(new THREE.PlaneGeometry(width, height), foliage);
  tree.position.set(x, height / 2 + 0.03, z);
  tree.rotation.y = Math.atan2(28, 32);
  parent.add(tree);
}

function addBush(parent: THREE.Object3D, x: number, z: number, size: number, rng: () => number) {
  const bushMaterial = material(rng() > 0.5 ? "#526246" : "#465a42", 1);
  for (let i = 0; i < 3; i++) {
    const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(size * (0.42 + rng() * 0.2), 1), bushMaterial);
    mesh.position.set(x + (rng() - 0.5) * size, size * 0.26, z + (rng() - 0.5) * size);
    mesh.scale.y = 0.58;
    mesh.castShadow = true;
    parent.add(mesh);
  }
}

function makeRoad(parent: THREE.Object3D, points: THREE.Vector3[], width: number, roadTexture: THREE.Texture) {
  const curve = new THREE.CatmullRomCurve3(points);
  const vertices: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  const count = 90;
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const point = curve.getPoint(t);
    const tangent = curve.getTangent(t).normalize();
    const side = new THREE.Vector3(-tangent.z, 0, tangent.x).multiplyScalar(width / 2);
    vertices.push(point.x - side.x, 0.035, point.z - side.z);
    vertices.push(point.x + side.x, 0.035, point.z + side.z);
    uv.push(0, t * 9, 1, t * 9);
    if (i < count) {
      const n = i * 2;
      indices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ map: roadTexture, color: "#d1c8ac", roughness: 1, side: THREE.DoubleSide }),
  );
  mesh.receiveShadow = true;
  parent.add(mesh);
}

function createBuilding(
  parent: THREE.Object3D,
  x: number,
  z: number,
  width: number,
  depth: number,
  height: number,
  wood: THREE.Material,
  roof: THREE.Material,
  angle = 0,
) {
  const building = new THREE.Group();
  building.position.set(x, 0, z);
  building.rotation.y = angle;
  const foundation = material("#77796d", 1);
  const darkWood = material("#393f37");
  const metal = material("#343d3a", 0.72, 0.25);
  const glass = material("#293838", 0.35, 0.15);
  box(building, width + 0.35, 0.25, depth + 0.35, foundation, 0, 0.08, 0);
  box(building, width, height, depth, wood, 0, height / 2 + 0.17, 0);
  for (let y = 0.55; y < height + 0.1; y += 0.38) {
    box(building, width + 0.025, 0.035, 0.035, darkWood, 0, y, depth / 2 + 0.017, false);
    box(building, width + 0.025, 0.035, 0.035, darkWood, 0, y, -depth / 2 - 0.017, false);
  }
  const rise = Math.min(1.18, depth * 0.32);
  const slope = Math.atan2(rise, depth / 2);
  const panelLength = Math.sqrt((depth / 2) ** 2 + rise ** 2) + 0.3;
  for (const side of [-1, 1]) {
    const panel = box(
      building,
      width + 0.68,
      0.14,
      panelLength,
      roof,
      0,
      height + 0.18 + rise / 2,
      side * depth / 4,
    );
    panel.rotation.x = side * slope;
    for (let i = -Math.floor(width / 2); i <= Math.floor(width / 2); i++) {
      const seam = box(
        building,
        0.025,
        0.02,
        panelLength,
        metal,
        i * 0.8,
        height + 0.26 + rise / 2,
        side * depth / 4,
        false,
      );
      seam.rotation.x = side * slope;
    }
  }
  for (const side of [-1, 1]) {
    for (const offset of [-width * 0.27, width * 0.28]) {
      box(building, 0.71, 0.67, 0.055, darkWood, offset, 1.35, side * (depth / 2 + 0.055));
      box(building, 0.52, 0.48, 0.065, glass, offset, 1.35, side * (depth / 2 + 0.09), false);
      box(building, 0.045, 0.55, 0.09, wood, offset, 1.35, side * (depth / 2 + 0.13), false);
      box(building, 0.6, 0.04, 0.09, wood, offset, 1.35, side * (depth / 2 + 0.13), false);
    }
  }
  box(building, 0.9, 1.65, 0.08, darkWood, 0, 1.02, depth / 2 + 0.085);
  box(building, 0.05, 0.05, 0.05, material("#bbad80", 0.4, 0.6), 0.32, 1.05, depth / 2 + 0.15, false);
  box(building, 0.49, 1.2, 0.49, material("#666b64"), width * 0.3, height + rise + 0.27, 0);
  parent.add(building);
  return building;
}

function makeFence(parent: THREE.Object3D, start: THREE.Vector2, end: THREE.Vector2) {
  const length = start.distanceTo(end);
  const postCount = Math.max(2, Math.ceil(length / 1.6));
  const postMaterial = material("#4d5147", 1);
  const wireMaterial = material("#727b72", 0.6, 0.55);
  for (let i = 0; i <= postCount; i++) {
    const t = i / postCount;
    const x = THREE.MathUtils.lerp(start.x, end.x, t);
    const z = THREE.MathUtils.lerp(start.y, end.y, t);
    cylinder(parent, 0.055, 0.07, 1.7, postMaterial, x, 0.85, z, 6);
    if (i > 0) {
      const previous = new THREE.Vector3(
        THREE.MathUtils.lerp(start.x, end.x, (i - 1) / postCount),
        0,
        THREE.MathUtils.lerp(start.y, end.y, (i - 1) / postCount),
      );
      for (const height of [0.57, 1.1, 1.48]) {
        beam(parent, previous.clone().setY(height), new THREE.Vector3(x, height, z), 0.014, wireMaterial);
      }
    }
  }
}

function addCrate(parent: THREE.Object3D, x: number, z: number, scale = 1) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  const wood = material("#776c50");
  const trim = material("#4b4838");
  box(group, scale, scale, scale, wood, 0, scale / 2, 0);
  for (const side of [-1, 1]) {
    box(group, scale + 0.025, 0.08, 0.08, trim, 0, 0.14 * scale, side * scale / 2);
    box(group, scale + 0.025, 0.08, 0.08, trim, 0, 0.84 * scale, side * scale / 2);
    const cross = box(group, 0.075, scale * 1.15, 0.075, trim, 0, scale / 2, side * scale / 2);
    cross.rotation.z = side * Math.PI / 4;
  }
  parent.add(group);
}

function addBarrel(parent: THREE.Object3D, x: number, z: number, color = "#5d675a") {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  const body = material(color, 0.62, 0.34);
  const rim = material("#303935", 0.57, 0.6);
  cylinder(group, 0.32, 0.32, 0.86, body, 0, 0.44, 0, 12);
  for (const y of [0.14, 0.76]) {
    cylinder(group, 0.335, 0.335, 0.055, rim, 0, y, 0, 12);
  }
  parent.add(group);
}

function addSandbags(parent: THREE.Object3D, x: number, z: number, rotation = 0) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = rotation;
  const sand = material("#8d8970", 1);
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < (row === 0 ? 4 : 3); i++) {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.39, 8, 5), sand);
      mesh.scale.set(1, 0.38, 0.55);
      mesh.position.set((i - (row === 0 ? 1.5 : 1)) * 0.7, row * 0.23 + 0.14, 0);
      mesh.castShadow = true;
      group.add(mesh);
    }
  }
  parent.add(group);
}

function addTruck(parent: THREE.Object3D, x: number, z: number) {
  const truck = new THREE.Group();
  truck.position.set(x, 0, z);
  truck.rotation.y = -0.24;
  const body = material("#4b5a43", 0.8, 0.15);
  const canvas = material("#737862", 1);
  const black = material("#252d2b", 0.92);
  const glass = material("#293d3a", 0.28, 0.25);
  box(truck, 2.8, 0.35, 1.28, body, 0, 0.67, 0);
  box(truck, 1.65, 1.08, 1.24, canvas, -0.51, 1.28, 0);
  box(truck, 0.96, 0.91, 1.2, body, 1.02, 1.03, 0);
  box(truck, 0.055, 0.38, 0.82, glass, 1.52, 1.28, 0, false);
  for (const px of [-0.86, 1.02]) {
    for (const pz of [-0.65, 0.65]) {
      const wheel = cylinder(truck, 0.37, 0.37, 0.18, black, px, 0.38, pz, 14);
      wheel.rotation.x = Math.PI / 2;
      const hub = cylinder(truck, 0.15, 0.15, 0.2, material("#66706a", 0.6, 0.45), px, 0.38, pz, 12);
      hub.rotation.x = Math.PI / 2;
    }
  }
  parent.add(truck);
}

function addWatchtower(parent: THREE.Object3D, x: number, z: number) {
  const tower = new THREE.Group();
  tower.position.set(x, 0, z);
  const wood = material("#595847");
  const roof = material("#424c43", 0.75, 0.15);
  for (const px of [-0.8, 0.8]) {
    for (const pz of [-0.8, 0.8]) {
      beam(tower, new THREE.Vector3(px * 1.2, 0, pz * 1.2), new THREE.Vector3(px, 3.7, pz), 0.1, wood);
    }
  }
  box(tower, 2.05, 0.16, 2.05, wood, 0, 3.55, 0);
  box(tower, 2.4, 0.19, 2.4, roof, 0, 4.7, 0);
  for (const side of [-1, 1]) {
    box(tower, 2.05, 0.08, 0.07, wood, 0, 4.13, side * 0.97);
    box(tower, 0.07, 0.08, 2.05, wood, side * 0.97, 4.13, 0);
  }
  for (let i = 0; i < 9; i++) {
    box(tower, 0.86, 0.045, 0.045, wood, -1.02, 0.43 + i * 0.39, 0.03, false);
  }
  parent.add(tower);
}

function makeRelay(parent: THREE.Object3D) {
  const group = new THREE.Group();
  const steel = material("#64716b", 0.56, 0.64);
  const dark = material("#343f3b", 0.68, 0.45);
  box(group, 3.5, 0.22, 3.5, material("#747b70"), 0, 0.1, 0);
  const height = 8.8;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      beam(group, new THREE.Vector3(sx * 1.05, 0.25, sz * 1.05), new THREE.Vector3(sx * 0.08, height, sz * 0.08), 0.07, steel);
    }
  }
  for (let y = 1.2; y < height; y += 1.2) {
    const radius = 1.06 * (1 - y / height) + 0.08;
    for (const side of [-1, 1]) {
      beam(group, new THREE.Vector3(-radius, y, side * radius), new THREE.Vector3(radius, y, side * radius), 0.035, steel);
      beam(group, new THREE.Vector3(side * radius, y, -radius), new THREE.Vector3(side * radius, y, radius), 0.035, steel);
    }
    if (y < height - 1.5) {
      const nextRadius = 1.06 * (1 - (y + 1.2) / height) + 0.08;
      for (const side of [-1, 1]) {
        beam(group, new THREE.Vector3(side * radius, y, radius), new THREE.Vector3(side * nextRadius, y + 1.2, -nextRadius), 0.029, dark);
      }
    }
  }
  cylinder(group, 0.055, 0.055, 3.3, steel, 0, height + 1.45, 0, 8);
  beam(group, new THREE.Vector3(-1.8, height + 1.8, 0), new THREE.Vector3(1.8, height + 1.8, 0), 0.065, steel);
  for (const x of [-1.2, 0, 1.2]) {
    cylinder(group, 0.025, 0.025, 1.2, steel, x, height + 2.35, 0, 6);
  }
  box(group, 0.75, 0.78, 0.6, dark, 1.1, 0.51, -1.03);
  parent.add(group);
  return group;
}

function makeFuelDepot(parent: THREE.Object3D) {
  const group = new THREE.Group();
  const tank = material("#697067", 0.55, 0.5);
  const hoops = material("#343c39", 0.45, 0.6);
  box(group, 5.7, 0.2, 4.2, material("#77796f"), 0, 0.07, 0);
  for (const z of [-1.25, 0, 1.25]) {
    const body = cylinder(group, 0.72, 0.72, 3.9, tank, 0, 1.05, z, 18);
    body.rotation.z = Math.PI / 2;
    for (const x of [-1.45, 1.45]) {
      const ring = cylinder(group, 0.745, 0.745, 0.09, hoops, x, 1.05, z, 18);
      ring.rotation.z = Math.PI / 2;
    }
    cylinder(group, 0.12, 0.12, 0.38, hoops, 0.5, 1.85, z, 10);
  }
  parent.add(group);
  return group;
}

function makeRadar(parent: THREE.Object3D) {
  const group = new THREE.Group();
  const metal = material("#67736e", 0.55, 0.55);
  box(group, 3.6, 0.2, 3.6, material("#798176"), 0, 0.08, 0);
  for (const x of [-0.8, 0.8]) {
    for (const z of [-0.8, 0.8]) {
      beam(group, new THREE.Vector3(x, 0.2, z), new THREE.Vector3(x * 0.55, 3.65, z * 0.55), 0.08, metal);
    }
  }
  box(group, 1.9, 0.13, 1.9, metal, 0, 3.58, 0);
  const dishPivot = new THREE.Group();
  dishPivot.position.y = 4.05;
  dishPivot.rotation.z = -0.48;
  const dish = new THREE.Mesh(
    new THREE.SphereGeometry(1.72, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2.3),
    new THREE.MeshStandardMaterial({ color: "#909e96", metalness: 0.62, roughness: 0.42, side: THREE.DoubleSide }),
  );
  dish.rotation.x = Math.PI;
  dish.castShadow = true;
  dishPivot.add(dish);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.68, 0.045, 6, 24), metal);
  rim.rotation.x = Math.PI / 2;
  dishPivot.add(rim);
  cylinder(dishPivot, 0.03, 0.03, 1.15, metal, 0, 0.56, 0, 7);
  group.add(dishPivot);
  group.userData.dishPivot = dishPivot;
  parent.add(group);
  return group;
}

function markerRing(color: string, radius: number) {
  const group = new THREE.Group();
  const ringMaterial = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.82, depthWrite: false, side: THREE.DoubleSide });
  const outer = new THREE.Mesh(new THREE.RingGeometry(radius - 0.055, radius, 64), ringMaterial);
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = 0.11;
  group.add(outer);
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2;
    const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.055), ringMaterial);
    tick.rotation.x = -Math.PI / 2;
    tick.rotation.z = angle;
    tick.position.set(Math.cos(angle) * (radius + 0.28), 0.12, Math.sin(angle) * (radius + 0.28));
    group.add(tick);
  }
  return group;
}

export function buildWorld(scene: THREE.Scene, renderer: THREE.WebGLRenderer, mission: Mission): World {
  const rng = random(mission.id === "baptism" ? 87 : mission.id === "quiet" ? 221 : 491);
  scene.background = new THREE.Color("#85948f");
  scene.fog = new THREE.FogExp2("#85948f", 0.009);

  const ambient = new THREE.HemisphereLight("#dce5dc", "#515c4a", 2.15);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight("#f3e9d3", 3.1);
  sun.position.set(-18, 30, 18);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.camera.left = -36;
  sun.shadow.camera.right = 36;
  sun.shadow.camera.top = 36;
  sun.shadow.camera.bottom = -36;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 95;
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.02;
  sun.target.position.set(1, 0, 0);
  scene.add(sun, sun.target);

  const grassTexture = texture("/images/terrain-grass.jpg", 12, 10, renderer);
  const roadTexture = texture("/images/terrain-dirt.jpg", 1, 1, renderer);
  const campTexture = texture("/images/terrain-dirt.jpg", 2.5, 2.2, renderer);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(115, 95),
    new THREE.MeshStandardMaterial({ map: grassTexture, color: "#b6c0ac", roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.06;
  ground.receiveShadow = true;
  scene.add(ground);

  const coastX = (z: number) => -19.5 + Math.sin(z * 0.27) * 1.2 + Math.sin(z * 0.67) * 0.45;
  const waterVertices: number[] = [];
  const waterIndices: number[] = [];
  for (let i = 0; i <= 100; i++) {
    const z = -48 + i * 0.96;
    waterVertices.push(-58, 0.015, z, coastX(z), 0.015, z);
    if (i < 100) {
      const n = i * 2;
      waterIndices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
    }
  }
  const waterGeometry = new THREE.BufferGeometry();
  waterGeometry.setAttribute("position", new THREE.Float32BufferAttribute(waterVertices, 3));
  waterGeometry.setIndex(waterIndices);
  waterGeometry.computeVertexNormals();
  const water = new THREE.Mesh(
    waterGeometry,
    new THREE.MeshPhysicalMaterial({ color: "#667f80", metalness: 0.28, roughness: 0.34, transparent: true, opacity: 0.92, side: THREE.DoubleSide, clearcoat: 0.55 }),
  );
  scene.add(water);

  for (let i = 0; i < 48; i++) {
    const z = -22 + rng() * 44;
    addRock(scene, coastX(z) + (rng() - 0.5) * 2.6, z, 0.32 + rng() * 0.78, rng);
  }
  const rippleMaterial = new THREE.MeshBasicMaterial({ color: "#b2c5bf", transparent: true, opacity: 0.13, depthWrite: false });
  for (let i = 0; i < 46; i++) {
    const streak = new THREE.Mesh(new THREE.PlaneGeometry(0.4 + rng() * 2.2, 0.025), rippleMaterial);
    streak.rotation.x = -Math.PI / 2;
    streak.rotation.z = rng() * 0.4;
    streak.position.set(-29 + rng() * 8, 0.025, -20 + rng() * 40);
    scene.add(streak);
  }

  const camp = new THREE.Mesh(
    new THREE.PlaneGeometry(23.3, 21.2),
    new THREE.MeshStandardMaterial({ map: campTexture, color: "#aaab96", roughness: 1, transparent: true, opacity: 0.91 }),
  );
  camp.rotation.x = -Math.PI / 2;
  camp.position.set(7, 0.012, -1.5);
  camp.receiveShadow = true;
  scene.add(camp);

  makeRoad(
    scene,
    [
      new THREE.Vector3(-19, 0, 15),
      new THREE.Vector3(-14, 0, 10),
      new THREE.Vector3(-9, 0, 7),
      new THREE.Vector3(-5, 0, 3),
      new THREE.Vector3(-1, 0, 2.4),
      new THREE.Vector3(5, 0, 0.8),
      new THREE.Vector3(13, 0, -1.4),
      new THREE.Vector3(23, 0, -3.5),
    ],
    2.35,
    roadTexture,
  );

  const wood = new THREE.MeshStandardMaterial({ map: texture("/images/wood-siding.jpg", 1, 1, renderer), color: "#c6c9bb", roughness: 1 });
  const roof = new THREE.MeshStandardMaterial({ map: texture("/images/roof-metal.jpg", 1, 1, renderer), color: "#b7c0b7", roughness: 0.72, metalness: 0.27 });
  const spruceA = texture("/images/spruce-a-cutout.png", 1, 1, renderer);
  const spruceB = texture("/images/spruce-b-cutout.png", 1, 1, renderer);
  const foliageA = new THREE.MeshBasicMaterial({ map: spruceA, color: "#718565", transparent: true, alphaTest: 0.48, side: THREE.DoubleSide, depthWrite: true });
  const foliageB = new THREE.MeshBasicMaterial({ map: spruceB, color: "#65765e", transparent: true, alphaTest: 0.48, side: THREE.DoubleSide, depthWrite: true });
  createBuilding(scene, 0.2, -5.1, 4.5, 3.4, 2.75, wood, roof, 0.07);
  createBuilding(scene, 11.7, 3.6, 5.3, 3.7, 2.7, wood, roof, -0.12);
  createBuilding(scene, 4.7, 5.9, 3.2, 2.7, 2.25, wood, roof, 0.11);
  createBuilding(scene, 4.1, -8.9, 4.2, 2.8, 2.55, wood, roof, -0.07);

  const obstacles: Obstacle[] = [
    { minX: -2.45, maxX: 2.8, minZ: -7.05, maxZ: -3.15 },
    { minX: 8.65, maxX: 14.75, minZ: 1.4, maxZ: 5.8 },
    { minX: 2.7, maxX: 6.65, minZ: 4.15, maxZ: 7.65 },
    { minX: 1.65, maxX: 6.6, minZ: -10.65, maxZ: -7.15 },
    { minX: 0.25, maxX: 3.6, minZ: -1.2, maxZ: 1.3 },
  ];

  const fenceSegments: [THREE.Vector2, THREE.Vector2][] = [
    [new THREE.Vector2(-4, -12), new THREE.Vector2(18, -12)],
    [new THREE.Vector2(18, -12), new THREE.Vector2(18, 9)],
    [new THREE.Vector2(18, 9), new THREE.Vector2(-4, 9)],
    [new THREE.Vector2(-4, 9), new THREE.Vector2(-4, 4)],
    [new THREE.Vector2(-4, 1), new THREE.Vector2(-4, -12)],
  ];
  for (const [start, end] of fenceSegments) {
    makeFence(scene, start, end);
    obstacles.push({
      minX: Math.min(start.x, end.x) - 0.2,
      maxX: Math.max(start.x, end.x) + 0.2,
      minZ: Math.min(start.y, end.y) - 0.2,
      maxZ: Math.max(start.y, end.y) + 0.2,
    });
  }
  addWatchtower(scene, -2.6, -10.4);
  addWatchtower(scene, 16.2, 7.5);
  addTruck(scene, 2, 0.1);
  addSandbags(scene, -4.8, 0.45, Math.PI / 2);
  addSandbags(scene, 6.8, -3.1, -0.35);
  addSandbags(scene, 15.7, -5.7, Math.PI / 2);
  for (const [x, z, scale] of [[-1.4, 5.5, 0.78], [0, 6.3, 1], [6.7, 2, 0.9], [7.6, 2.2, 0.65], [15.3, -1.5, 0.82]] as const) {
    addCrate(scene, x, z, scale);
  }
  for (const [x, z] of [[-1.5, -1.4], [-0.8, -1.4], [6.8, -6.8], [7.6, -6.8], [15.6, 1.1], [16.3, 1.1]] as const) {
    addBarrel(scene, x, z);
  }

  for (let i = 0; i < 165; i++) {
    const x = -23 + rng() * 48;
    const z = -19 + rng() * 38;
    if (x < coastX(z) + 1 || (x > -7.8 && x < 20.5 && z > -15 && z < 11.5)) continue;
    if (Math.hypot(x + 14, z - 10.5) < 5.3) continue;
    if (Math.hypot(x + 10, z - 7.5) < 2.8) continue;
    if (rng() < 0.73) {
      const size = 0.72 + rng() * 0.65;
      const variety = rng();
      if (variety < 0.83) addPhotoPine(scene, x, z, size, variety > 0.68, variety > 0.68 ? foliageB : foliageA);
      else addPine(scene, x, z, size, rng);
    } else addBush(scene, x, z, 0.65 + rng() * 0.55, rng);
  }
  for (let i = 0; i < 48; i++) {
    const x = -16 + rng() * 39;
    const z = -16 + rng() * 33;
    if (x > -5 && x < 19 && z > -13 && z < 10) continue;
    if (Math.hypot(x + 14, z - 10.5) < 3.5) continue;
    if (rng() > 0.42) addBush(scene, x, z, 0.3 + rng() * 0.55, rng);
    else addRock(scene, x, z, 0.25 + rng() * 0.55, rng);
  }

  const targetPosition = new THREE.Vector3(10.5, 0, -5);
  const objective = new THREE.Group();
  objective.position.copy(targetPosition);
  objective.userData = { kind: "objective" };
  if (mission.target === "relay") makeRelay(objective);
  if (mission.target === "fuel") makeFuelDepot(objective);
  if (mission.target === "radar") makeRadar(objective);
  const objectiveRing = markerRing("#e8b974", 2.22);
  objective.add(objectiveRing);
  const pickTarget = new THREE.Mesh(
    new THREE.CylinderGeometry(2.25, 2.25, 10, 12),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  );
  pickTarget.position.y = 4.3;
  objective.add(pickTarget);
  scene.add(objective);

  const extractionPosition = new THREE.Vector3(-14.5, 0, 10.2);
  const extraction = new THREE.Group();
  extraction.position.copy(extractionPosition);
  extraction.userData = { kind: "extract" };
  const extractionRing = markerRing("#a6c7b7", 2.2);
  extraction.add(extractionRing);
  const inner = new THREE.Mesh(
    new THREE.RingGeometry(1.45, 1.48, 64),
    new THREE.MeshBasicMaterial({ color: "#b9d2c2", transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false }),
  );
  inner.rotation.x = -Math.PI / 2;
  inner.position.y = 0.12;
  extraction.add(inner);
  const pickExtract = new THREE.Mesh(
    new THREE.CylinderGeometry(2.2, 2.2, 0.2, 16),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  );
  pickExtract.position.y = 0.1;
  extraction.add(pickExtract);
  scene.add(extraction);

  return {
    objective,
    extraction,
    obstacles,
    targetPosition,
    extractionPosition,
    animate: (time, objectiveDone) => {
      objectiveRing.scale.setScalar(1 + Math.sin(time * 2.3) * 0.035);
      extractionRing.scale.setScalar(1 + Math.sin(time * 1.6) * (objectiveDone ? 0.06 : 0.025));
      const ring = objectiveRing.children[0] as THREE.Mesh;
      (ring.material as THREE.MeshBasicMaterial).opacity = objectiveDone ? 0.24 : 0.7 + Math.sin(time * 2.3) * 0.16;
      const radar = objective.children[0] as THREE.Group;
      const dishPivot = radar?.userData.dishPivot as THREE.Group | undefined;
      if (dishPivot && !objectiveDone) dishPivot.rotation.y = time * 0.35;
    },
  };
}

export function createSoldier(id: SpecialistId | "guard", enemy = false): SoldierRig {
  const group = new THREE.Group();
  const color = enemy
    ? "#586452"
    : id === "fins"
      ? "#546d6b"
      : id === "spooky"
        ? "#5c685a"
        : id === "duke"
          ? "#6b705b"
          : id === "inferno"
            ? "#77765c"
            : id === "tread"
              ? "#676d57"
              : "#65794f";
  const uniform = material(color);
  const uniformDark = material(enemy ? "#3d4940" : "#404d3d");
  const leather = material("#4a4035");
  const skin = material(enemy ? "#b49b81" : "#bc9f81", 0.95);
  const boots = material("#282c29", 0.72);
  const metal = material("#303936", 0.48, 0.36);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.59, 0.69, 32),
    new THREE.MeshBasicMaterial({ color: enemy ? "#d1a16c" : "#d5dfb7", transparent: true, opacity: enemy ? 0 : 0.9, side: THREE.DoubleSide, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.09;
  ring.visible = false;
  group.add(ring);

  const legs: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.18, 0.86, 0);
    cylinder(leg, 0.135, 0.115, 0.64, uniformDark, 0, -0.34, 0, 8);
    box(leg, 0.26, 0.2, 0.4, boots, 0, -0.75, 0.07);
    group.add(leg);
    legs.push(leg);
  }

  box(group, 0.73, 0.8, 0.43, uniform, 0, 1.21, 0);
  box(group, 0.62, 0.18, 0.48, leather, 0, 0.9, 0);
  box(group, 0.52, 0.58, 0.19, uniformDark, 0, 1.24, -0.32);
  box(group, 0.09, 0.9, 0.05, leather, -0.18, 1.23, 0.25, false).rotation.z = -0.25;
  box(group, 0.09, 0.9, 0.05, leather, 0.18, 1.23, 0.25, false).rotation.z = 0.25;

  const arms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.43, 1.53, 0);
    cylinder(arm, 0.135, 0.115, 0.57, uniform, side * 0.04, -0.28, 0, 8).rotation.z = side * 0.14;
    cylinder(arm, 0.10, 0.10, 0.17, skin, side * 0.08, -0.61, 0, 8);
    group.add(arm);
    arms.push(arm);
  }

  cylinder(group, 0.14, 0.14, 0.17, skin, 0, 1.69, 0, 8);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.255, 12, 9), skin);
  head.position.set(0, 1.91, 0.03);
  head.scale.set(0.88, 1.08, 0.94);
  head.castShadow = true;
  group.add(head);
  const capColor = enemy ? "#5c6558" : id === "fins" ? "#304b50" : id === "tiny" ? "#40543b" : "#535b48";
  const cap = material(capColor, 1);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.29, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.57), cap);
  helmet.position.y = 2.025;
  helmet.scale.y = id === "tiny" || id === "duke" ? 0.62 : 0.82;
  helmet.castShadow = true;
  group.add(helmet);
  const brim = cylinder(group, 0.32, 0.3, 0.055, cap, 0, 2.02, 0.025, 12);
  brim.scale.z = id === "tiny" || id === "duke" ? 0.8 : 1;

  if (enemy || id === "duke" || id === "tread") {
    const rifle = cylinder(group, 0.035, 0.045, 1.15, metal, 0.52, 0.93, 0.18, 7);
    rifle.rotation.x = -0.65;
    cylinder(group, 0.07, 0.08, 0.42, leather, 0.52, 0.58, 0.02, 7).rotation.x = -0.65;
  }

  const marker = new THREE.Group();
  const diamond = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.18, 0),
    new THREE.MeshBasicMaterial({ color: "#e2d2a8", transparent: true, opacity: 0.95, depthTest: false }),
  );
  diamond.rotation.z = Math.PI / 4;
  marker.add(diamond);
  marker.position.y = 2.6;
  marker.visible = false;
  group.add(marker);
  return { group, ring, marker, legs, arms };
}