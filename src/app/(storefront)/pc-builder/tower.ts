import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { IPCBuild, PCComponentType } from "@/types";

type Slot = PCComponentType;
type Point = [number, number, number];

// This is a cutaway diagram, not a dimensions or clearance simulation.
const offsets: Record<Slot, Point> = {
  Case: [1.45, .15, -1.35],
  Motherboard: [-1.45, .3, -.4],
  CPU: [-1.55, .6, 1.1],
  RAM: [-.5, .7, 1.15],
  GPU: [-.9, -.5, 1.35],
  Storage: [-1.9, -.35, .3],
  PSU: [0, -.85, 0],
  Cooler: [.6, 1.1, 1.45],
};
const slots = Object.keys(offsets) as Slot[];

export function createTower(canvas: HTMLCanvasElement, onPick: (key: Slot) => void) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-4, 4, 4, -4, .1, 60);
  camera.position.z = 16;
  const rig = new T.Group();
  scene.add(rig, new T.HemisphereLight(0xffffff, 0xb6c1d0, 1.28));
  // Software GL stalls input on a second (shadow) pass per frame.
  const gl = renderer.getContext();
  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  const software = debug && /swiftshader|llvmpipe|software/i.test(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL));
  renderer.shadowMap.enabled = !software;
  renderer.shadowMap.type = T.PCFShadowMap;
  const key = new T.DirectionalLight(0xfffaf4, 3.1);
  key.position.set(4,8,5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024,1024);
  key.shadow.normalBias = .018;
  key.shadow.bias = -.0003;
  key.shadow.radius = 3;
  key.shadow.camera.far = 24;
  scene.add(key);
  for (const [x,y,z,intensity] of [[-5,3,5,1.1],[3,2,-5,2.8]]) {
    const light = new T.DirectionalLight(0xfffaf2, intensity);
    light.position.set(x,y,z);
    scene.add(light);
  }

  const groups = {} as Record<Slot, T.Group>;
  for (const key of slots) {
    const group = new T.Group();
    groups[key] = group;
    group.name = key;
    rig.add(group);
  }

  const materials = new Map<string, T.MeshStandardMaterial | T.MeshLambertMaterial>();
  const geometries = new Map<string, T.BufferGeometry>();
  const white = "#c8ccd0", silver = "#969da7", ink = "#15171c", dark = "#30343b";
  function mesh(parent: T.Group, geo: T.BufferGeometry, color: string, x: number, y: number, z: number) {
    let owner = parent;
    while (!owner.name) owner = owner.parent as T.Group;
    const id = owner.name + color;
    if (!materials.has(id)) {
      const emissive = color === "#ff7223" ? 0xe53e04 : 0;
      materials.set(id, software
        ? new T.MeshLambertMaterial({ color, emissive })
        : new T.MeshStandardMaterial({ color, emissive, metalness: .38, roughness: .48 }));
    }
    const part = new T.Mesh(geo, materials.get(id));
    part.userData.slot = owner.name;
    part.position.set(x,y,z);
    parent.add(part);
    return part;
  }

  function geometry(key: string, make: () => T.BufferGeometry) {
    if (!geometries.has(key)) geometries.set(key, make());
    return geometries.get(key)!;
  }

  function box(g: T.Group, c: string, x: number, y: number, z: number, w: number, h: number, d: number, radius = 0) {
    const geo = geometry([w,h,d,radius].join(), () => radius
      ? new RoundedBoxGeometry(w,h,d,2,radius)
      : new T.BoxGeometry(w,h,d));
    return mesh(g, geo,c,x,y,z);
  }
  function disc(g: T.Group, c: string, radius: number, z: number) {
    const geo = geometry("disc"+radius, () => new T.CylinderGeometry(radius,radius,.06,48).rotateX(Math.PI/2));
    mesh(g,geo,c,0,0,z);
  }

  function fan(g: T.Group, x: number, y: number, z: number, size: number, angle: number = 0) {
    const f = new T.Group();
    f.position.set(x,y,z);
    f.scale.setScalar(size);
    f.rotation.y = angle;
    g.add(f);
    box(f,dark,0,0,0,1,1,.12,.055);
    disc(f,"#090a0c",.49,.04);
    mesh(f,geometry("rim", () => new T.TorusGeometry(.452,.019,8,64)),white,0,0,.09);
    const blade = geometry("blade", () => {
      const shape = new T.Shape();
      shape.moveTo(.02,.115);
      shape.quadraticCurveTo(.21,.19,.14,.408);
      shape.quadraticCurveTo(.04,.45,-.1,.414);
      shape.quadraticCurveTo(.04,.24,-.058,.13);
      return new T.ExtrudeGeometry(shape,{depth:.018,bevelEnabled:false,curveSegments:6});
    });
    for(let i=0;i<9;i++) {
      mesh(f,blade,"#41464e",0,0,.082).rotation.z = i*Math.PI*2/9;
    }
    disc(f,ink,.15,.102);
    disc(f,silver,.112,.115);
    for (const a of [-.43,.43]) for (const b of [-.43,.43]) {
      box(f,ink,a,b,.065,.045,.045,.01);
    }
  }

  const chassis = groups.Case;
  box(chassis,dark,0,0,-.94,4.12,4.56,.12,.04);
  for (const sign of [-1,1]) {
    box(chassis,white,0,sign*2.28,0,4.28,.15,2.1,.045);
    box(chassis,white,sign*2.065,0,.96,.12,4.52,.13,.035);
    box(chassis,ink,sign*1.71,-2.42,0,.42,.16,1.74,.04);
    box(chassis,silver,2,0,sign*.95,.28,4.48,.11,.02);
  }
  box(chassis,ink,1.93,0,0,.16,4.45,1.84);
  box(chassis,dark,-2.065,0,0,.095,4.45,1.86);
  fan(chassis,-2,1.16,0,1.48,Math.PI/2);
  for (const y of [-1.44,0,1.44]) fan(chassis,2,y,0,1.38,Math.PI/2);
  for (let i=0;i<32;i++) box(chassis,dark,-1.85+i*.105,2.355,0,.057,.01,1.48);
  box(chassis,ink,1.82,2.354,.38,.135,.025,.44);
  box(chassis,"#ff7223",1.82,2.362,-.22,.115,.018,.13);
  for (let i=0;i<8;i++) box(chassis,ink,-2.116,-1.25+i*.133,0,.01,.07,1.44);

  for (let i=0;i<4;i++) {
    const wire = new T.CatmullRomCurve3([
      new T.Vector3(1.04,-.62,.38+i*.09),
      new T.Vector3(1.42,-.75,.38+i*.09),
      new T.Vector3(1.49,-1.2,.06+i*.09),
      new T.Vector3(1.25,-1.65,.04+i*.09),
    ]);
    mesh(groups.PSU,geometry("wire"+i,()=>new T.TubeGeometry(wire,22,.038,8,false)),dark,0,0,0);
  }
  const board = groups.Motherboard;
  box(board,ink,-.43,.4,-.77,3,3.32,.14,.045);
  for (let i=0;i<13;i++) {
    box(board,dark,-1.78+i*.118,1.76,-.58,.078,.43,.24);
    box(board,silver,-1.7,.46+i*.08,-.51,.33,.032,.32);
  }
  for (let i=0;i<5;i++) box(board,dark,.7,-.91+i*.36,-.63,.48,.27,.09);
  for (const x of [-1.84,.94]) for (const y of [-1.11,.09,1.93]) {
    box(board,silver,x,y,-.67,.07,.07,.08,.02);
  }

  const cpu = groups.CPU;
  box(cpu,dark,-.85,1,-.5,1.02,1.02,.21,.055);
  box(cpu,"#ada497",-.85,1,-.362,.88,.88,.095,.042);
  box(cpu,white,-.85,1,-.29,.72,.72,.07,.03);
  for (let i=0;i<7;i++) box(cpu,silver,-.85,1.1-i*.038,-.252,.31,.015,.01);

  for (const x of [.03,.31,.59]) {
    box(groups.RAM,ink,x,1.1,-.44,.17,1.72,.52,.035);
    box(groups.RAM,white,x,1.1,-.17,.105,1.62,.045,.019);
  }
  const gpu = groups.GPU;
  box(gpu,ink,-.38,-.71,.02,3.03,.88,1.35,.065);
  box(gpu,silver,-.38,-.71,.68,3.04,.89,.11,.05);
  for (const x of [-1.35,-.38,.59]) fan(gpu,x,-.71,.72,.78);
  for (let i=0;i<24;i++) box(gpu,silver,-1.65+i*.094,-.257,.12,.04,.028,.84);

  box(groups.Storage,silver,-.93,.015,-.39,1.65,.29,.14,.02);
  for(let i=0;i<9;i++) box(groups.Storage,ink,-1.65+i*.163,.015,-.315,.111,.21,.04);

  const psu = groups.PSU;
  box(psu,dark,-.06,-1.78,0,3.82,.8,1.8,.045);
  box(psu,white,-.06,-1.78,.9,3.8,.8,.06,.02);
  for(let i=0;i<30;i++) box(psu,ink,-1.7+i*.073,-1.78,.936,.036,.46,.02);
  box(psu,ink,1.29,-1.78,.934,.56,.24,.03);
  box(psu,"#ff7223",1.29,-1.78,.96,.32,.038,.02);

  const cooler = groups.Cooler;
  box(cooler,dark,-.52,2.09,.05,2.8,.2,1.55,.025);
  for (let i=0;i<34;i++) box(cooler,silver,-1.79+i*.077,2.08,.84,.026,.14,.045);
  for (const d of [0,.14]) {
    const path = new T.CatmullRomCurve3([
      new T.Vector3(-.9+d,1.4,-.16), new T.Vector3(-1.18+d,1.76,.38),
      new T.Vector3(-.72+d,1.68,.72),new T.Vector3(.28+d,1.5,.62),
      new T.Vector3(.61+d,1.99,.35),
    ]);
    mesh(cooler,geometry("pipe"+d,()=>new T.TubeGeometry(path,40,.054,10,false)),ink,0,0,0);
  }

  // Batch repeated fins, blades, fasteners and vents per movable assembly.
  rig.updateMatrixWorld();
  const batches: T.InstancedMesh[] = [];
  for (const slot of slots) {
    const group = groups[slot];
    const sets = new Map<string, T.Mesh[]>();
    group.traverse(node => {
      if (!(node instanceof T.Mesh)) return;
      const id = node.geometry.id + ":" + node.material.id;
      if (!sets.has(id)) sets.set(id, []);
      sets.get(id)!.push(node);
    });
    for (const parts of sets.values()) {
      const first = parts[0];
      if (parts.length === 1) {
        first.castShadow = first.receiveShadow = true;
        continue;
      }
      const batch = new T.InstancedMesh(first.geometry,first.material,parts.length);
      batch.userData.slot = slot;
      batch.castShadow = batch.receiveShadow = true;
      parts.forEach((part,i) => {
        batch.setMatrixAt(i,part.matrixWorld);
        part.removeFromParent();
      });
      group.add(batch);
      batches.push(batch);
    }
  }

  const ray = new T.Raycaster();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let yaw = -.59, pitch = .26, spread = 0, target = 0;
  let active: Slot = "CPU";
  let frame = 0, lastDraw = 0;
  const installed = new Map<Slot, string>();
  const focus = new T.Vector3();
  function draw(now: number) {
    frame = 0;
    // Time-based easing keeps assembly duration independent of frame rate.
    const elapsed = lastDraw ? now - lastDraw : 16;
    const speed = reduced.matches ? 1 : 1 - Math.exp(-elapsed / 72);
    spread = T.MathUtils.lerp(spread,target,speed);
    let moving = Math.abs(spread-target) > .001;
    for (const slot of slots) {
      const group = groups[slot];
      focus.set(...offsets[slot]).multiplyScalar(spread);
      if (slot === active && !installed.has(slot) && slot !== "Case") focus.z += .2;
      group.position.lerp(focus,speed);
      moving ||= group.position.distanceToSquared(focus) > .00001;
    }
    rig.rotation.set(pitch,yaw,0,"XYZ");
    camera.zoom = 1 / (1 + spread * .4);
    camera.updateProjectionMatrix();
    renderer.render(scene,camera);
    lastDraw = moving ? now : 0;
    if (moving) request();
  }
  function request() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  const observer = new ResizeObserver(() => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, software ? 1 : 1.75));
    renderer.setSize(w,h,false);
    const unit = Math.min(w/6.9,h/6.8);
    camera.left = -w/unit/2;
    camera.right = -camera.left;
    camera.top = h/unit/2;
    camera.bottom = -camera.top;
    request();
  });
  observer.observe(canvas);

  return {
    update(step: Slot, build: IPCBuild, exploded: boolean) {
      active = step;
      target = exploded ? 1 : 0;
      for (const slot of slots) {
        const part = build[slot];
        if (part && installed.get(slot) !== part._id) {
          groups[slot].position.z += .9;
          installed.set(slot, part._id);
        }
        if (!part) installed.delete(slot);
      }
      for (const [id, mat] of materials) {
        const [slot, hex] = id.split("#");
        mat.color.set("#" + hex);
        if (build[slot]) {
          const current = slot === step;
          mat.color.lerp(new T.Color(current ? "#3985e6" : "#91b9eb"), current ? .65 : .3);
        } else if (slot === step) {
          mat.color.lerp(new T.Color("#ff670e"), .52);
        }
      }
      request();
    },
    rotate(dx: number, dy = 0) {
      yaw += dx;
      pitch = T.MathUtils.clamp(pitch+dy,-.22,.62);
      request();
    },
    reset() { yaw = -.59; pitch = .26; request(); },
    pick(x: number, y: number) {
      ray.setFromCamera(new T.Vector2(x,y),camera);
      const hit = ray.intersectObject(rig)[0];
      if (hit) onPick(hit.object.userData.slot);
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      materials.forEach(m => m.dispose());
      geometries.forEach(g => g.dispose());
      batches.forEach(batch => batch.dispose());
      key.shadow.dispose();
      renderer.dispose();
    },
  };
}
