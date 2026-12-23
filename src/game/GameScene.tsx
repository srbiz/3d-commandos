import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import * as THREE from "three";
import type { Mission, SpecialistId, ToolId } from "./data";
import { audio } from "../audio";
import { buildWorld, createSoldier, type Obstacle, type SoldierRig } from "./world";

export interface UnitSnapshot {
  id: SpecialistId;
  health: number;
  alive: boolean;
  crouched: boolean;
  disguised: boolean;
  diving: boolean;
  ammo: number;
  carrying: boolean;
}

export interface GameSnapshot {
  units: UnitSnapshot[];
  enemiesRemaining: number;
  alarm: boolean;
  objectiveDone: boolean;
  elapsed: number;
  sabotageProgress: number;
}

export interface GameSceneHandle {
  command: (action: ToolId | "interact" | "extract" | "focus" | "zoom-in" | "zoom-out" | "resupply") => void;
}

interface GameSceneProps {
  mission: Mission;
  restartKey: number;
  selectedId: SpecialistId;
  activeTool: ToolId | null;
  playing: boolean;
  showVision: boolean;
  onSelect: (id: SpecialistId) => void;
  onSnapshot: (snapshot: GameSnapshot) => void;
  onNotify: (message: string, tone?: "normal" | "warning" | "success") => void;
  onOutcome: (result: "success" | "failure") => void;
}

type PendingAction =
  | { type: "attack"; guardId: number; tool: ToolId; retries: number }
  | { type: "pickup"; guardId: number; retries: number }
  | { type: "drop" }
  | { type: "objective" }
  | { type: "decoy"; position: THREE.Vector3 }
  | { type: "charge"; position: THREE.Vector3 };

interface Unit {
  id: SpecialistId;
  rig: SoldierRig;
  path: THREE.Vector3[];
  pending: PendingAction | null;
  health: number;
  alive: boolean;
  crouched: boolean;
  disguised: boolean;
  diving: boolean;
  ammo: number;
  stride: number;
  carrying: Guard | null;
}

interface Guard {
  id: number;
  rig: SoldierRig;
  route: THREE.Vector3[];
  waypoint: number;
  facing: THREE.Vector2;
  cone: THREE.Group;
  suspicion: number;
  alive: boolean;
  carriedBy: Unit | null;
  bodySuspicion: number;
}

interface Effect {
  mesh: THREE.Mesh;
  life: number;
  total: number;
  kind: "blast" | "smoke";
}

interface Runtime {
  command: GameSceneHandle["command"];
}

const GRID = 0.8;
const MIN_X = -19;
const MAX_X = 20;
const MIN_Z = -15;
const MAX_Z = 16;

function vec(x: number, z: number) {
  return new THREE.Vector3(x, 0, z);
}

function distance(a: THREE.Vector3, b: THREE.Vector3) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function blocked(x: number, z: number, obstacles: Obstacle[], padding = 0.28) {
  if (x < MIN_X || x > MAX_X || z < MIN_Z || z > MAX_Z) return true;
  if (x < -18.4 + Math.sin(z * 0.27) * 1.2 + Math.sin(z * 0.67) * 0.45) return true;
  return obstacles.some(
    (item) =>
      x > item.minX - padding &&
      x < item.maxX + padding &&
      z > item.minZ - padding &&
      z < item.maxZ + padding,
  );
}

function lineClear(start: THREE.Vector3, end: THREE.Vector3, obstacles: Obstacle[], padding = 0.25) {
  const steps = Math.ceil(distance(start, end) / 0.3);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (blocked(THREE.MathUtils.lerp(start.x, end.x, t), THREE.MathUtils.lerp(start.z, end.z, t), obstacles, padding)) {
      return false;
    }
  }
  return true;
}

function findPath(start: THREE.Vector3, desired: THREE.Vector3, obstacles: Obstacle[]) {
  const width = Math.round((MAX_X - MIN_X) / GRID) + 1;
  const height = Math.round((MAX_Z - MIN_Z) / GRID) + 1;
  const at = (x: number, z: number) => vec(MIN_X + x * GRID, MIN_Z + z * GRID);
  const index = (x: number, z: number) => z * width + x;
  const cell = (point: THREE.Vector3) => ({
    x: THREE.MathUtils.clamp(Math.round((point.x - MIN_X) / GRID), 0, width - 1),
    z: THREE.MathUtils.clamp(Math.round((point.z - MIN_Z) / GRID), 0, height - 1),
  });
  const origin = cell(start);
  let goal = cell(desired);

  if (blocked(at(goal.x, goal.z).x, at(goal.x, goal.z).z, obstacles)) {
    let found = false;
    for (let radius = 1; radius < 12 && !found; radius++) {
      const options: { x: number; z: number; score: number }[] = [];
      for (let x = goal.x - radius; x <= goal.x + radius; x++) {
        for (let z = goal.z - radius; z <= goal.z + radius; z++) {
          if (x < 0 || x >= width || z < 0 || z >= height) continue;
          if (Math.max(Math.abs(x - goal.x), Math.abs(z - goal.z)) !== radius) continue;
          const point = at(x, z);
          if (!blocked(point.x, point.z, obstacles)) {
            options.push({ x, z, score: distance(point, desired) });
          }
        }
      }
      if (options.length) {
        options.sort((a, b) => a.score - b.score);
        goal = { x: options[0].x, z: options[0].z };
        found = true;
      }
    }
    if (!found) return [];
  }

  const startKey = index(origin.x, origin.z);
  const goalKey = index(goal.x, goal.z);
  const open = [startKey];
  const openSet = new Set(open);
  const cameFrom = new Map<number, number>();
  const gScore = new Map<number, number>([[startKey, 0]]);
  const fScore = new Map<number, number>([[startKey, Math.hypot(origin.x - goal.x, origin.z - goal.z)]]);
  const closed = new Set<number>();
  const directions = [
    [1, 0], [-1, 0], [0, 1], [0, -1],
    [1, 1], [1, -1], [-1, 1], [-1, -1],
  ];

  while (open.length) {
    let bestIndex = 0;
    for (let i = 1; i < open.length; i++) {
      if ((fScore.get(open[i]) ?? Infinity) < (fScore.get(open[bestIndex]) ?? Infinity)) bestIndex = i;
    }
    const current = open.splice(bestIndex, 1)[0];
    openSet.delete(current);
    if (current === goalKey) {
      const cells: THREE.Vector3[] = [];
      let node = current;
      while (node !== startKey) {
        cells.push(at(node % width, Math.floor(node / width)));
        node = cameFrom.get(node)!;
      }
      cells.reverse();
      const target = blocked(desired.x, desired.z, obstacles) ? at(goal.x, goal.z) : desired.clone();
      cells.push(target);
      const smoothed: THREE.Vector3[] = [];
      let anchor = start.clone();
      let i = 0;
      while (i < cells.length) {
        let furthest = i;
        for (let j = cells.length - 1; j >= i; j--) {
          if (lineClear(anchor, cells[j], obstacles)) {
            furthest = j;
            break;
          }
        }
        smoothed.push(cells[furthest]);
        anchor = cells[furthest];
        i = furthest + 1;
      }
      return smoothed;
    }
    closed.add(current);
    const cx = current % width;
    const cz = Math.floor(current / width);
    for (const [dx, dz] of directions) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nx >= width || nz < 0 || nz >= height) continue;
      const next = index(nx, nz);
      if (closed.has(next)) continue;
      const point = at(nx, nz);
      if (blocked(point.x, point.z, obstacles)) continue;
      if (dx && dz && (blocked(at(cx + dx, cz).x, at(cx + dx, cz).z, obstacles) || blocked(at(cx, cz + dz).x, at(cx, cz + dz).z, obstacles))) continue;
      const tentative = (gScore.get(current) ?? Infinity) + Math.hypot(dx, dz);
      if (tentative >= (gScore.get(next) ?? Infinity)) continue;
      cameFrom.set(next, current);
      gScore.set(next, tentative);
      fScore.set(next, tentative + Math.hypot(nx - goal.x, nz - goal.z));
      if (!openSet.has(next)) {
        open.push(next);
        openSet.add(next);
      }
    }
  }
  return [];
}

function makeVisionCone() {
  const group = new THREE.Group();
  const vertices = [0, 0.105, 0];
  const radius = 6.1;
  const halfAngle = Math.PI / 6;
  const segments = 28;
  for (let i = 0; i <= segments; i++) {
    const angle = -halfAngle + (i / segments) * halfAngle * 2;
    vertices.push(Math.sin(angle) * radius, 0.105, Math.cos(angle) * radius);
  }
  const indices: number[] = [];
  for (let i = 1; i <= segments; i++) indices.push(0, i, i + 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const fill = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ color: "#d3a476", transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false }),
  );
  fill.renderOrder = 2;
  group.add(fill);
  const edgePoints = [new THREE.Vector3(0, 0.12, 0)];
  for (let i = 0; i <= segments; i++) {
    const angle = -halfAngle + (i / segments) * halfAngle * 2;
    edgePoints.push(new THREE.Vector3(Math.sin(angle) * radius, 0.12, Math.cos(angle) * radius));
  }
  edgePoints.push(new THREE.Vector3(0, 0.12, 0));
  const outline = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(edgePoints),
    new THREE.LineBasicMaterial({ color: "#e3b988", transparent: true, opacity: 0.37, depthWrite: false }),
  );
  outline.renderOrder = 3;
  group.add(outline);
  return group;
}

function findInteractive(object: THREE.Object3D) {
  let current: THREE.Object3D | null = object;
  while (current) {
    if (current.userData.kind) return current;
    current = current.parent;
  }
  return null;
}

const guardRoutes = [
  [[-7.1, 3.3], [-5.3, 1.9], [-7.6, 5.1]],
  [[-1.3, 2], [2.4, 2.1], [-1.3, 2]],
  [[5.9, -0.7], [10.3, -0.8], [5.9, -0.7]],
  [[9.1, -4], [13.8, -4.1], [9.1, -4]],
  [[12.7, -9.2], [8, -9.1], [12.7, -9.2]],
  [[15.7, 5.2], [15.1, 0.5], [15.7, 5.2]],
  [[6.9, 6.9], [7.5, 2.8], [6.9, 6.9]],
  [[-0.7, -9.2], [-2.2, -7.8], [-0.7, -9.2]],
] as const;

const GameScene = forwardRef<GameSceneHandle, GameSceneProps>(function GameScene(props, ref) {
  const containerRef = useRef<HTMLDivElement>(null);
  const runtimeRef = useRef<Runtime | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useImperativeHandle(ref, () => ({
    command: (action) => runtimeRef.current?.command(action),
  }), []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.7));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.22;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = "block";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const aspect = container.clientWidth / Math.max(container.clientHeight, 1);
    let viewHeight = aspect < 0.8 ? 48 : 39;
    const camera = new THREE.OrthographicCamera(
      (-viewHeight * aspect) / 2,
      (viewHeight * aspect) / 2,
      viewHeight / 2,
      -viewHeight / 2,
      0.1,
      170,
    );
    const cameraOffset = new THREE.Vector3(28, 39, 32);
    const cameraTarget = new THREE.Vector3(aspect < 0.8 ? 5 : 0, 0, aspect < 0.8 ? -2 : 0);
    camera.position.copy(cameraTarget).add(cameraOffset);
    camera.lookAt(cameraTarget);
    camera.updateProjectionMatrix();

    const world = buildWorld(scene, renderer, props.mission);
    const units: Unit[] = props.mission.squad.map((id, index) => {
      const rig = createSoldier(id);
      const positions = [vec(-13.5, 10.4), vec(-15.1, 9.9), vec(-12.8, 11.9), vec(-15.5, 11.9), vec(-11.5, 10.9)];
      rig.group.position.copy(positions[index]);
      rig.group.rotation.y = -0.65;
      rig.group.userData = { kind: "unit", id };
      scene.add(rig.group);
      return {
        id, rig, path: [], pending: null, health: 100, alive: true,
        crouched: false, disguised: false, diving: false,
        ammo: id === "duke" ? 4 : id === "tread" ? 6 : 5,
        stride: index * 1.7, carrying: null,
      };
    });

    const guards: Guard[] = guardRoutes.slice(0, props.mission.guardCount).map((route, index) => {
      const rig = createSoldier("guard", true);
      const routePoints = route.map(([x, z]) => vec(x, z));
      rig.group.position.copy(routePoints[0]);
      rig.group.userData = { kind: "guard", id: index };
      scene.add(rig.group);
      const cone = makeVisionCone();
      cone.position.copy(routePoints[0]);
      scene.add(cone);
      return { id: index, rig, route: routePoints, waypoint: 1, facing: new THREE.Vector2(0, 1), cone, suspicion: 0, alive: true, carriedBy: null, bodySuspicion: 0 };
    });

    // Dev-only hook so automated probes can project guard positions to screen
    // coordinates (stripped from production builds by the env check).
    if ((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV === true) {
      (window as unknown as { __game?: unknown }).__game = { guards, units, camera };
    }

    let alarm = false;
    let objectiveDone = false;
    let extractionOrdered = false;
    let elapsed = 0;
    let snapshotClock = 0;
    let sabotage: { unit: Unit; remaining: number } | null = null;
    let lure: { position: THREE.Vector3; mesh: THREE.Group; remaining: number } | null = null;
    const charges: { position: THREE.Vector3; mesh: THREE.Group; remaining: number }[] = [];
    const effects: Effect[] = [];
    let finished = false;
    let lastTime = performance.now();
    let frame = 0;
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const keys = new Set<string>();
    let touchStart: { id: number; x: number; y: number; target: THREE.Vector3; dragged: boolean } | null = null;
    const activeTouches = new Map<number, { x: number; y: number }>();
    let pinchStart: { dist: number; zoom: number } | null = null;
    const pinchDistance = () => {
      const [a, b] = [...activeTouches.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };

    const selected = () => units.find((unit) => unit.id === latest.current.selectedId && unit.alive) ?? units.find((unit) => unit.alive);
    const notify = (message: string, tone: "normal" | "warning" | "success" = "normal") => latest.current.onNotify(message, tone);

    function snapshot(): GameSnapshot {
      return {
        units: units.map((unit) => ({
          id: unit.id, health: Math.max(0, Math.round(unit.health)), alive: unit.alive,
          crouched: unit.crouched, disguised: unit.disguised, diving: unit.diving, ammo: unit.ammo,
          carrying: !!unit.carrying,
        })),
        enemiesRemaining: guards.filter((guard) => guard.alive).length,
        alarm,
        objectiveDone,
        elapsed,
        sabotageProgress: sabotage ? 1 - sabotage.remaining / 2.35 : 0,
      };
    }

    function sendSnapshot() {
      latest.current.onSnapshot(snapshot());
    }

    function move(unit: Unit, point: THREE.Vector3, pending: PendingAction | null = null) {
      if (!unit.alive) return;
      const route = findPath(unit.rig.group.position, point, world.obstacles);
      if (!route.length && distance(unit.rig.group.position, point) > 0.5) {
        notify("No clear route to that position.", "warning");
        return;
      }
      unit.path = route;
      unit.pending = pending;
      if (!route.length && pending) completePending(unit);
    }

    function killGuard(guard: Guard, silent: boolean) {
      if (!guard.alive) return;
      guard.alive = false;
      guard.cone.visible = false;
      guard.rig.group.rotation.z = Math.PI / 2;
      guard.rig.group.position.y = 0.22;
      guard.rig.group.scale.setScalar(0.88);
      if (silent) audio.play("knife");
      if (!silent) triggerAlarm();
      notify(silent ? "Sentry neutralized. Remain unseen." : "Target down. The garrison is alerted.", silent ? "success" : "warning");
      sendSnapshot();
    }

    function triggerAlarm() {
      if (alarm) return;
      alarm = true;
      audio.play("alarm");
      notify("ALARM RAISED  |  Enemy patrols are closing in.", "warning");
      sendSnapshot();
    }

    function addBlast(position: THREE.Vector3, large = false) {
      audio.play("explosion");
      const blast = new THREE.Mesh(
        new THREE.SphereGeometry(1, 16, 12),
        new THREE.MeshBasicMaterial({ color: "#f5b76b", transparent: true, opacity: 0.77, depthWrite: false }),
      );
      blast.position.set(position.x, large ? 2.2 : 0.8, position.z);
      blast.scale.setScalar(0.2);
      scene.add(blast);
      effects.push({ mesh: blast, life: 0.65, total: 0.65, kind: "blast" });
      for (let i = 0; i < (large ? 5 : 3); i++) {
        const smoke = new THREE.Mesh(
          new THREE.IcosahedronGeometry(0.8 + Math.random() * 0.6, 1),
          new THREE.MeshStandardMaterial({ color: "#343a35", roughness: 1, transparent: true, opacity: 0.52, depthWrite: false }),
        );
        smoke.position.set(position.x + (Math.random() - 0.5) * 2, 1 + Math.random() * 1.2, position.z + (Math.random() - 0.5) * 2);
        scene.add(smoke);
        effects.push({ mesh: smoke, life: 2.5 + Math.random() * 1.2, total: 3.5, kind: "smoke" });
      }
    }

    function finishObjective() {
      if (objectiveDone) return;
      sabotage = null;
      objectiveDone = true;
      world.objective.children[0].visible = false;
      addBlast(world.targetPosition, true);
      triggerAlarm();
      audio.play("success");
      notify("Objective complete. Get every surviving commando to extraction.", "success");
      sendSnapshot();
    }

    function beginObjective(unit: Unit) {
      if (objectiveDone) {
        notify("Target already disabled. Move the squad to extraction.");
        return;
      }
      if (props.mission.required && unit.id !== props.mission.required) {
        notify("Only Inferno can set charges on this fuel depot.", "warning");
        return;
      }
      if (distance(unit.rig.group.position, world.targetPosition) > 3.2) {
        move(unit, vec(7.45, -5), { type: "objective" });
        notify(`${unit.id === "inferno" ? "Inferno" : "Operative"} moving to the target.`);
        return;
      }
      if (sabotage) return;
      sabotage = { unit, remaining: 2.35 };
      unit.path = [];
      notify("Setting demolition charge. Hold position.");
      sendSnapshot();
    }

    function createDevice(position: THREE.Vector3, color: string) {
      const group = new THREE.Group();
      group.position.copy(position);
      const device = new THREE.Mesh(
        new THREE.CylinderGeometry(0.2, 0.2, 0.14, 12),
        new THREE.MeshStandardMaterial({ color: "#3b4941", metalness: 0.35, roughness: 0.6 }),
      );
      device.position.y = 0.11;
      group.add(device);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.42, 0.47, 32),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.1;
      group.add(ring);
      scene.add(group);
      return group;
    }

    function completePending(unit: Unit) {
      const action = unit.pending;
      unit.pending = null;
      if (!action || !unit.alive) return;
      if (action.type === "objective") {
        beginObjective(unit);
      } else if (action.type === "attack") {
        const guard = guards.find((item) => item.id === action.guardId);
        if (!guard || !guard.alive) return;
        if (distance(unit.rig.group.position, guard.rig.group.position) > 1.75) {
          if (action.retries < 5) approachGuard(unit, guard, action.tool, action.retries + 1);
          else notify("Sentry moved out of reach.", "warning");
          return;
        }
        killGuard(guard, true);
      } else if (action.type === "pickup") {
        const corpse = guards.find((item) => item.id === action.guardId);
        if (!corpse || corpse.alive || corpse.carriedBy || !unit.alive) return;
        if (distance(unit.rig.group.position, corpse.rig.group.position) > 1.75) {
          if (action.retries < 5) approachCorpse(unit, corpse, action.retries + 1);
          else notify("Could not reach the body.", "warning");
          return;
        }
        unit.carrying = corpse;
        corpse.carriedBy = unit;
        corpse.rig.group.visible = false;
        audio.play("pickup");
        notify("Body shouldered. Move it out of the patrol routes.", "normal");
        sendSnapshot();
      } else if (action.type === "drop") {
        dropCarriedBody(unit, true);
      } else if (action.type === "decoy") {
        if (lure) scene.remove(lure.mesh);
        lure = { position: action.position, mesh: createDevice(action.position, "#a6cbbc"), remaining: 8 };
        audio.play("lure");
        notify("Decoy deployed. Nearby sentries are investigating.", "success");
      } else if (action.type === "charge") {
        charges.push({ position: action.position, mesh: createDevice(action.position, "#e9bd7b"), remaining: 2.8 });
        audio.play("beep");
        notify("Charge planted. Detonation in three seconds.", "warning");
      }
    }

    /** Lay a carried corpse on the ground (drop click, or when the bearer falls). */
    function dropCarriedBody(unit: Unit, audible: boolean) {
      const corpse = unit.carrying;
      if (!corpse) return;
      unit.carrying = null;
      corpse.carriedBy = null;
      corpse.rig.group.visible = true;
      corpse.rig.group.position.set(unit.rig.group.position.x + 0.45, 0.22, unit.rig.group.position.z + 0.3);
      corpse.rig.group.rotation.z = Math.PI / 2;
      if (audible) {
        audio.play("thud");
        notify("Body laid down.", "normal");
        sendSnapshot();
      }
    }

    function approachGuard(unit: Unit, guard: Guard, tool: ToolId, retries = 0) {
      const fromGuard = unit.rig.group.position.clone().sub(guard.rig.group.position).setY(0).normalize();
      const point = guard.rig.group.position.clone().addScaledVector(fromGuard, 1.12);
      move(unit, point, { type: "attack", guardId: guard.id, tool, retries });
    }

    function approachCorpse(unit: Unit, corpse: Guard, retries = 0) {
      let from = unit.rig.group.position.clone().sub(corpse.rig.group.position).setY(0);
      if (from.lengthSq() < 0.0001) from = new THREE.Vector3(1, 0, 0);
      from.normalize();
      const point = corpse.rig.group.position.clone().addScaledVector(from, 1.12);
      move(unit, point, { type: "pickup", guardId: corpse.id, retries });
    }

    function shoot(unit: Unit, guard: Guard, tool: "sniper" | "pistol") {
      if (!unit.alive || !guard.alive) return;
      if (unit.ammo <= 0) {
        notify("Out of ammunition.", "warning");
        return;
      }
      const range = tool === "sniper" ? 21 : 9.5;
      if (distance(unit.rig.group.position, guard.rig.group.position) > range) {
        notify("Target is outside effective range.", "warning");
        return;
      }
      if (!lineClear(unit.rig.group.position, guard.rig.group.position, world.obstacles.slice(0, 5), 0)) {
        notify("No clear line of sight.", "warning");
        return;
      }
      unit.ammo -= 1;
      audio.play("gunshot");
      const direction = guard.rig.group.position.clone().sub(unit.rig.group.position);
      unit.rig.group.rotation.y = Math.atan2(direction.x, direction.z);
      const points = [unit.rig.group.position.clone().setY(1.4), guard.rig.group.position.clone().setY(1.3)];
      const tracer = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.LineCurve3(points[0], points[1]), 2, 0.024, 4, false),
        new THREE.MeshBasicMaterial({ color: "#f4d29b", transparent: true, opacity: 0.85 }),
      );
      scene.add(tracer);
      effects.push({ mesh: tracer, life: 0.17, total: 0.17, kind: "blast" });
      killGuard(guard, false);
    }

    function extractSquad() {
      if (!objectiveDone) {
        notify("Disable the target before extraction.", "warning");
        return;
      }
      extractionOrdered = true;
      units.filter((unit) => unit.alive).forEach((unit, index) => {
        const angle = (index / Math.max(units.length, 1)) * Math.PI * 2;
        const goal = world.extractionPosition.clone().add(vec(Math.cos(angle) * 0.8, Math.sin(angle) * 0.8));
        move(unit, goal);
      });
      notify("All operatives moving to extraction.");
    }

    function command(action: ToolId | "interact" | "extract" | "focus" | "zoom-in" | "zoom-out" | "resupply") {
      const unit = selected();
      if (action === "zoom-in" || action === "zoom-out") {
        camera.zoom = THREE.MathUtils.clamp(camera.zoom + (action === "zoom-in" ? 0.17 : -0.17), 0.72, 1.72);
        camera.updateProjectionMatrix();
        return;
      }
      if (action === "focus") {
        const focus = unit?.rig.group.position ?? vec(0, 0);
        cameraTarget.set(focus.x, 0, focus.z);
        camera.position.copy(cameraTarget).add(cameraOffset);
        camera.lookAt(cameraTarget);
        return;
      }
      if (action === "resupply") {
        // Reward ad / consumable purchase: heal the squad and refill ammo.
        // Allowed while paused (the store and rewarded ad open from the pause menu).
        if (finished) return;
        let restored = false;
        for (const candidate of units) {
          if (!candidate.alive) continue;
          const capacity = candidate.id === "duke" ? 4 : candidate.id === "tread" ? 6 : 5;
          if (candidate.health < 100) {
            candidate.health = 100;
            restored = true;
          }
          if (candidate.ammo < capacity) {
            candidate.ammo = capacity;
            restored = true;
          }
        }
        notify(
          restored ? "Supply drop secured. Health and ammunition restored." : "Squad already at full strength.",
          restored ? "success" : "normal",
        );
        if (restored) audio.play("success");
        sendSnapshot();
        return;
      }
      if (!unit || !latest.current.playing || finished) return;
      if (action === "interact") return beginObjective(unit);
      if (action === "extract") return extractSquad();
      if (action === "crouch") {
        unit.crouched = !unit.crouched;
        unit.rig.group.scale.y = unit.crouched ? 0.72 : 1;
        audio.play("click");
        notify(unit.crouched ? "Crouched. Reduced visibility and movement speed." : "Standing. Movement speed restored.");
      }
      if (action === "disguise" && unit.id === "spooky") {
        unit.disguised = !unit.disguised;
        audio.play("click");
        notify(unit.disguised ? "Enemy uniform equipped. Avoid close inspection." : "Disguise removed.");
      }
      if (action === "dive" && unit.id === "fins") {
        if (unit.rig.group.position.x > -17 && !unit.diving) {
          notify("Fins must reach the shoreline before diving.", "warning");
        } else {
          unit.diving = !unit.diving;
          unit.rig.group.scale.y = unit.diving ? 0.55 : unit.crouched ? 0.72 : 1;
          audio.play("click");
          notify(unit.diving ? "Fins submerged. Sentries cannot spot him in the water." : "Fins surfaced.");
        }
      }
      if (action === "medkit" && unit.id === "tread") {
        const patient = units
          .filter((candidate) => candidate.alive && distance(candidate.rig.group.position, unit.rig.group.position) < 3.4)
          .sort((a, b) => a.health - b.health)[0];
        if (!patient || patient.health >= 100) notify("No wounded operative in range.");
        else {
          patient.health = Math.min(100, patient.health + 45);
          notify(`${patient.id.toUpperCase()} treated. Health restored.`, "success");
        }
      }
      sendSnapshot();
    }
    runtimeRef.current = { command };

    function handleWorldClick(event: PointerEvent) {
      if (!latest.current.playing || finished || event.button === 1) return;
      event.preventDefault();
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(scene.children, true);
      let interactive: THREE.Object3D | null = null;
      let fallback: THREE.Object3D | null = null;
      for (const hit of hits) {
        const object = findInteractive(hit.object);
        if (!object) continue;
        if (object.userData.kind === "unit" || object.userData.kind === "guard") {
          interactive = object;
          break;
        }
        if (!fallback) fallback = object;
      }
      interactive ??= fallback;
      const unit = selected();
      if (interactive?.userData.kind === "unit" && event.button !== 2) {
        latest.current.onSelect(interactive.userData.id as SpecialistId);
        return;
      }
      if (!unit) return;
      if (interactive?.userData.kind === "guard") {
        const guard = guards.find((item) => item.id === interactive?.userData.id);
        if (!guard) return;
        const tool = latest.current.activeTool;
        if (!guard.alive) {
          if (tool === "take") {
            if (unit.carrying) notify("Already carrying a body.", "warning");
            else if (guard.carriedBy) notify("That body is already being moved.", "warning");
            else approachCorpse(unit, guard);
          } else notify("That sentry is already down.", "normal");
          return;
        }
        if (tool === "knife" || tool === "syringe") { approachGuard(unit, guard, tool); return; }
        if (tool === "sniper" || tool === "pistol") { shoot(unit, guard, tool); return; }
        if (tool !== "take") { notify("Choose a takedown tool, then click the sentry."); return; }
        // tool === "take" over a live sentry: fall through to the ground logic
        // below so a body lying right behind him can still be grabbed.
      }
      if (interactive?.userData.kind === "objective") {
        beginObjective(unit);
        return;
      }
      if (interactive?.userData.kind === "extract") {
        extractSquad();
        return;
      }
      const point = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(groundPlane, point)) return;
      point.x = THREE.MathUtils.clamp(point.x, MIN_X + 0.3, MAX_X - 0.3);
      point.z = THREE.MathUtils.clamp(point.z, MIN_Z + 0.3, MAX_Z - 0.3);
      const tool = latest.current.activeTool;
      if (tool === "take") {
        if (unit.carrying) {
          move(unit, point, { type: "drop" });
          return;
        }
        // Tolerant pickup: a tap near a fallen sentry counts, not just on it.
        const nearby = guards.find(
          (item) => !item.alive && !item.carriedBy && distance(item.rig.group.position, point) < 2.5,
        );
        if (nearby) {
          approachCorpse(unit, nearby);
          return;
        }
      }
      if (tool === "knife" || tool === "syringe" || tool === "sniper" || tool === "pistol") {
        // Forgiving aim: a tap close to a sentry engages him even when the
        // raycast misses his (thin) model — critical on touch screens.
        const close = guards.find(
          (item) => item.alive && distance(item.rig.group.position, point) < 1.7,
        );
        if (close) {
          if (tool === "knife" || tool === "syringe") approachGuard(unit, close, tool);
          else shoot(unit, close, tool);
          return;
        }
      }
      if (tool === "decoy" && unit.id === "tiny") {
        move(unit, point, { type: "decoy", position: point.clone() });
      } else if (tool === "charge" && unit.id === "inferno") {
        move(unit, point, { type: "charge", position: point.clone() });
      } else {
        move(unit, point);
      }
    }

    function onPointerDown(event: PointerEvent) {
      if (event.pointerType === "touch") {
        activeTouches.set(event.pointerId, { x: event.clientX, y: event.clientY });
        renderer.domElement.setPointerCapture(event.pointerId);
        if (activeTouches.size === 2) {
          // Second finger: cancel any drag and start a pinch-to-zoom gesture.
          pinchStart = { dist: pinchDistance(), zoom: camera.zoom };
          touchStart = null;
        } else if (activeTouches.size === 1) {
          touchStart = { id: event.pointerId, x: event.clientX, y: event.clientY, target: cameraTarget.clone(), dragged: false };
        }
        return;
      }
      handleWorldClick(event);
    }

    function onPointerMove(event: PointerEvent) {
      if (event.pointerType === "touch" && activeTouches.has(event.pointerId)) {
        activeTouches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      }
      if (pinchStart && activeTouches.size >= 2) {
        const dist = pinchDistance();
        if (pinchStart.dist > 1 && dist > 1) {
          camera.zoom = THREE.MathUtils.clamp(pinchStart.zoom * (dist / pinchStart.dist), 0.72, 1.72);
          camera.updateProjectionMatrix();
        }
        return;
      }
      if (!touchStart || touchStart.id !== event.pointerId || !latest.current.playing) return;
      const dx = event.clientX - touchStart.x;
      const dy = event.clientY - touchStart.y;
      if (Math.hypot(dx, dy) > 7) touchStart.dragged = true;
      if (!touchStart.dragged) return;
      const scale = viewHeight / (Math.max(container!.clientHeight, 1) * camera.zoom);
      cameraTarget.x = THREE.MathUtils.clamp(touchStart.target.x - (dx * 0.75 + dy * 0.65) * scale, -13, 14);
      cameraTarget.z = THREE.MathUtils.clamp(touchStart.target.z + (dx * 0.65 - dy * 0.75) * scale, -11, 12);
      camera.position.copy(cameraTarget).add(cameraOffset);
      camera.lookAt(cameraTarget);
    }

    function onPointerUp(event: PointerEvent) {
      activeTouches.delete(event.pointerId);
      if (pinchStart && activeTouches.size < 2) pinchStart = null;
      if (!touchStart || touchStart.id !== event.pointerId) return;
      if (!touchStart.dragged) handleWorldClick(event);
      touchStart = null;
    }

    function onWheel(event: WheelEvent) {
      event.preventDefault();
      camera.zoom = THREE.MathUtils.clamp(camera.zoom - Math.sign(event.deltaY) * 0.09, 0.72, 1.72);
      camera.updateProjectionMatrix();
    }

    function onKeyDown(event: KeyboardEvent) {
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(event.key.toLowerCase())) keys.add(event.key.toLowerCase());
    }
    function onKeyUp(event: KeyboardEvent) {
      keys.delete(event.key.toLowerCase());
    }

    function resize() {
      const width = container!.clientWidth;
      const height = Math.max(container!.clientHeight, 1);
      const ratio = width / height;
      viewHeight = ratio < 0.8 ? 48 : 39;
      camera.left = (-viewHeight * ratio) / 2;
      camera.right = (viewHeight * ratio) / 2;
      camera.top = viewHeight / 2;
      camera.bottom = -viewHeight / 2;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    }
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointercancel", onPointerUp);
    renderer.domElement.addEventListener("contextmenu", (event) => event.preventDefault());
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    function updateUnit(unit: Unit, dt: number) {
      if (!unit.alive) return;
      const position = unit.rig.group.position;
      const waypoint = unit.path[0];
      let moving = false;
      if (waypoint) {
        const delta = waypoint.clone().sub(position).setY(0);
        const remaining = delta.length();
        if (remaining < 0.14) {
          position.set(waypoint.x, 0, waypoint.z);
          unit.path.shift();
          if (!unit.path.length) completePending(unit);
        } else {
          const speed = (unit.crouched ? 1.36 : 2.6) * (unit.carrying ? 0.75 : 1);
          position.addScaledVector(delta.normalize(), Math.min(remaining, speed * dt));
          const targetAngle = Math.atan2(delta.x, delta.z);
          const turn = THREE.MathUtils.euclideanModulo(targetAngle - unit.rig.group.rotation.y + Math.PI, Math.PI * 2) - Math.PI;
          unit.rig.group.rotation.y += THREE.MathUtils.clamp(turn, -0.15, 0.15);
          unit.stride += dt * 10;
          moving = true;
        }
      }
      unit.rig.legs.forEach((leg, index) => { leg.rotation.x = moving ? Math.sin(unit.stride + index * Math.PI) * 0.38 : THREE.MathUtils.lerp(leg.rotation.x, 0, 0.15); });
      unit.rig.arms.forEach((arm, index) => { arm.rotation.x = moving ? Math.sin(unit.stride + (1 - index) * Math.PI) * 0.23 : THREE.MathUtils.lerp(arm.rotation.x, 0, 0.15); });
      const isSelected = latest.current.selectedId === unit.id;
      unit.rig.ring.visible = isSelected;
      unit.rig.marker.visible = isSelected;
      unit.rig.marker.position.y = 2.53 + Math.sin(elapsed * 3.4) * 0.11;
      unit.rig.marker.rotation.y += dt * 0.9;
    }

    function updateGuard(guard: Guard, dt: number) {
      if (!guard.alive) return;
      let destination = guard.route[guard.waypoint];
      if (lure && distance(guard.rig.group.position, lure.position) < 9.5) destination = lure.position;
      if (alarm) {
        const nearest = units.filter((unit) => unit.alive).sort((a, b) => distance(a.rig.group.position, guard.rig.group.position) - distance(b.rig.group.position, guard.rig.group.position))[0];
        if (nearest && distance(nearest.rig.group.position, guard.rig.group.position) < 10) destination = nearest.rig.group.position;
      }
      const delta = destination.clone().sub(guard.rig.group.position).setY(0);
      const remaining = delta.length();
      if (remaining < 0.2) {
        if (!lure || destination !== lure.position) guard.waypoint = (guard.waypoint + 1) % guard.route.length;
      } else {
        delta.normalize();
        guard.rig.group.position.addScaledVector(delta, Math.min(remaining, (alarm ? 1.35 : 0.9) * dt));
        guard.facing.set(delta.x, delta.z);
        guard.rig.group.rotation.y = Math.atan2(delta.x, delta.z);
        guard.rig.legs.forEach((leg, index) => { leg.rotation.x = Math.sin(elapsed * (alarm ? 12 : 7) + index * Math.PI + guard.id) * 0.26; });
      }
      guard.cone.position.x = guard.rig.group.position.x;
      guard.cone.position.z = guard.rig.group.position.z;
      guard.cone.rotation.y = Math.atan2(guard.facing.x, guard.facing.y);
      guard.cone.visible = latest.current.showVision;
    }

    function updateDetection(dt: number) {
      for (const guard of guards) {
        if (!guard.alive) continue;
        let seen = false;
        for (const unit of units) {
          if (!unit.alive) continue;
          const dx = unit.rig.group.position.x - guard.rig.group.position.x;
          const dz = unit.rig.group.position.z - guard.rig.group.position.z;
          const dist = Math.hypot(dx, dz);
          const range = unit.diving ? 0.55 : unit.disguised ? 1.35 : unit.crouched ? 3.55 : 5.85;
          if (dist > range || dist < 0.001) continue;
          const dot = (dx * guard.facing.x + dz * guard.facing.y) / dist;
          if (dot < 0.76 || !lineClear(guard.rig.group.position, unit.rig.group.position, world.obstacles.slice(0, 5), 0)) continue;
          seen = true;
          guard.suspicion = Math.min(1.3, guard.suspicion + dt * (unit.crouched ? 0.8 : 1.55));
          if (guard.suspicion >= 1) triggerAlarm();
          if (alarm && dist < 5.5) {
            unit.health = Math.max(0, unit.health - dt * (dist < 2.5 ? 4 : 2));
            if (unit.health <= 0) {
              unit.alive = false;
              unit.path = [];
              unit.rig.group.rotation.z = Math.PI / 2;
              unit.rig.group.position.y = 0.2;
              unit.rig.ring.visible = false;
              unit.rig.marker.visible = false;
              if (unit.carrying) {
                const corpse = unit.carrying;
                unit.carrying = null;
                corpse.carriedBy = null;
                corpse.rig.group.visible = true;
                corpse.rig.group.position.set(unit.rig.group.position.x + 0.45, 0.22, unit.rig.group.position.z + 0.3);
                audio.play("thud");
              }
              audio.play("warn");
              notify(`${unit.id.toUpperCase()} is down.`, "warning");
              sendSnapshot();
            }
          }
        }
        if (!seen) guard.suspicion = Math.max(0, guard.suspicion - dt * 1.2);
        const coneFill = guard.cone.children[0] as THREE.Mesh;
        (coneFill.material as THREE.MeshBasicMaterial).color.set(guard.suspicion > 0.15 || alarm ? "#df7864" : "#d3a476");
        (coneFill.material as THREE.MeshBasicMaterial).opacity = alarm ? 0.21 : 0.13 + guard.suspicion * 0.1;
      }
      // Patrols that spot an unhidden fallen comrade raise the alarm.
      if (!alarm) {
        for (const corpse of guards) {
          if (corpse.alive || corpse.carriedBy) continue;
          for (const guard of guards) {
            if (!guard.alive) continue;
            const dx = corpse.rig.group.position.x - guard.rig.group.position.x;
            const dz = corpse.rig.group.position.z - guard.rig.group.position.z;
            const dist = Math.hypot(dx, dz);
            const seesBody =
              dist > 0.001 &&
              dist <= 5.85 &&
              (dx * guard.facing.x + dz * guard.facing.y) / dist >= 0.76 &&
              lineClear(guard.rig.group.position, corpse.rig.group.position, world.obstacles.slice(0, 5), 0);
            if (seesBody) {
              guard.bodySuspicion += dt;
              if (guard.bodySuspicion >= 0.9) {
                triggerAlarm();
                notify("A sentry found a fallen comrade. The garrison is searching!", "warning");
                break;
              }
            } else {
              guard.bodySuspicion = Math.max(0, guard.bodySuspicion - dt);
            }
          }
          if (alarm) break;
        }
      }
      if (!finished && (!units.some((unit) => unit.alive) || (props.mission.required && !objectiveDone && !units.find((unit) => unit.id === props.mission.required)?.alive))) {
        finished = true;
        latest.current.onOutcome("failure");
      }
    }

    function animate(now: number) {
      frame = requestAnimationFrame(animate);
      const dt = Math.min((now - lastTime) / 1000, 0.25);
      lastTime = now;
      if (latest.current.playing && !finished) {
        elapsed += dt;
        for (const unit of units) updateUnit(unit, dt);
        for (const guard of guards) updateGuard(guard, dt);
        updateDetection(dt);
        if (sabotage) {
          if (!sabotage.unit.alive || distance(sabotage.unit.rig.group.position, world.targetPosition) > 3.8) sabotage = null;
          else {
            sabotage.remaining -= dt;
            if (sabotage.remaining <= 0) finishObjective();
          }
        }
        if (lure) {
          lure.remaining -= dt;
          lure.mesh.rotation.y += dt * 2;
          if (lure.remaining <= 0) {
            scene.remove(lure.mesh);
            lure = null;
          }
        }
        for (let i = charges.length - 1; i >= 0; i--) {
          const charge = charges[i];
          charge.remaining -= dt;
          if (charge.remaining <= 0) {
            scene.remove(charge.mesh);
            addBlast(charge.position);
            triggerAlarm();
            guards.forEach((guard) => {
              if (guard.alive && distance(guard.rig.group.position, charge.position) < 3.5) killGuard(guard, false);
            });
            if (!objectiveDone && distance(world.targetPosition, charge.position) < 3.5) finishObjective();
            charges.splice(i, 1);
          }
        }
        if (objectiveDone && extractionOrdered && units.filter((unit) => unit.alive).every((unit) => distance(unit.rig.group.position, world.extractionPosition) < 2.35)) {
          finished = true;
          latest.current.onOutcome("success");
        }
        snapshotClock += dt;
        if (snapshotClock > 0.32) {
          snapshotClock = 0;
          sendSnapshot();
        }
      }

      for (let i = effects.length - 1; i >= 0; i--) {
        const effect = effects[i];
        effect.life -= dt;
        const progress = 1 - effect.life / effect.total;
        if (effect.kind === "blast") {
          if (effect.mesh.geometry.type !== "TubeGeometry") effect.mesh.scale.setScalar(0.2 + progress * 4.2);
          (effect.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - progress) * 0.75);
        } else {
          effect.mesh.position.y += dt * 0.9;
          effect.mesh.scale.setScalar(1 + progress * 1.8);
          (effect.mesh.material as THREE.MeshStandardMaterial).opacity = Math.max(0, (1 - progress) * 0.5);
        }
        if (effect.life <= 0) {
          scene.remove(effect.mesh);
          effect.mesh.geometry.dispose();
          (effect.mesh.material as THREE.Material).dispose();
          effects.splice(i, 1);
        }
      }
      world.animate(elapsed, objectiveDone);

      if (latest.current.playing) {
        const panSpeed = (dt * 13) / camera.zoom;
        const horizontal = Number(keys.has("d") || keys.has("arrowright")) - Number(keys.has("a") || keys.has("arrowleft"));
        const vertical = Number(keys.has("s") || keys.has("arrowdown")) - Number(keys.has("w") || keys.has("arrowup"));
        if (horizontal || vertical) {
          cameraTarget.x = THREE.MathUtils.clamp(cameraTarget.x + (horizontal * 0.75 + vertical * 0.65) * panSpeed, -13, 14);
          cameraTarget.z = THREE.MathUtils.clamp(cameraTarget.z + (-horizontal * 0.65 + vertical * 0.75) * panSpeed, -11, 12);
          camera.position.copy(cameraTarget).add(cameraOffset);
          camera.lookAt(cameraTarget);
        }
      }
      renderer.render(scene, camera);
    }
    sendSnapshot();
    frame = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointercancel", onPointerUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      activeTouches.clear();
      pinchStart = null;
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      runtimeRef.current = null;
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          const mats = Array.isArray(object.material) ? object.material : [object.material];
          mats.forEach((mat) => mat.dispose());
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
    // The scene only needs to be rebuilt when an operation is changed or restarted.
  }, [props.mission, props.restartKey]);

  return <div className="game-canvas" ref={containerRef} aria-label="Interactive 3D tactical battlefield" />;
});

export default GameScene;