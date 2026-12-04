import * as THREE from "three";
import { PointerLockControls } from "three/addons/controls/PointerLockControls.js";
import { connectJoyCon2, getJoyCon2State, disconnectJoyCon2 } from "./joycon2.js";

const game = document.querySelector("#game");
const startScreen = document.querySelector("#start-screen");
const startButton = document.querySelector("#start-button");
const hud = document.querySelector("#hud");
const hotbar = document.querySelector("#hotbar");
const clockLabel = document.querySelector("#clock");
const message = document.querySelector("#message");
const connectJoyConButton = document.querySelector("#connect-joycon");
const startConnectJoyCon2Left = document.querySelector("#start-connect-jc2-left");
const startConnectJoyCon2Right = document.querySelector("#start-connect-jc2-right");
const controllerStatus = document.querySelector("#controller-status");
const controllerDebug = document.querySelector("#controller-debug");
const pausePanel = document.querySelector("#pause-panel");
const resumeButton = document.querySelector("#resume-button");
const pauseConnectHidButton = document.querySelector("#pause-connect-hid");
const pauseConnectJoyCon2Left = document.querySelector("#pause-connect-jc2-left");
const pauseConnectJoyCon2Right = document.querySelector("#pause-connect-jc2-right");
const pauseDisconnectJoyCon2Left = document.querySelector("#pause-disconnect-jc2-left");
const pauseDisconnectJoyCon2Right = document.querySelector("#pause-disconnect-jc2-right");
const pauseControllerStatus = document.querySelector("#pause-controller-status");
const pauseControllerDebug = document.querySelector("#pause-controller-debug");
let worldStarted = false;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x91b9d8);
scene.fog = new THREE.Fog(0x91b9d8, 28, 92);
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 180);
camera.position.set(0, 5, 7);
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = false;
renderer.outputColorSpace = THREE.SRGBColorSpace;
game.prepend(renderer.domElement);
const controls = new PointerLockControls(camera, renderer.domElement);

const hemi = new THREE.HemisphereLight(0xddeeff, 0x596044, 1.2);
scene.add(hemi);
const sunLight = new THREE.DirectionalLight(0xfff0d2, 1.5);
scene.add(sunLight);

// Visible celestial bodies are kept relative to the player so they stay in the sky
// without needing enormous world-space coordinates.
const sunBody = new THREE.Mesh(
  new THREE.SphereGeometry(3.2, 20, 16),
  new THREE.MeshBasicMaterial({ color: 0xffe6a3, transparent: true, opacity: 1, depthWrite: false })
);
sunBody.renderOrder = 2;
scene.add(sunBody);

const moonBody = new THREE.Mesh(
  new THREE.SphereGeometry(2.35, 18, 14),
  new THREE.MeshBasicMaterial({ color: 0xdce6f5, transparent: true, opacity: 1, depthWrite: false })
);
moonBody.renderOrder = 2;
scene.add(moonBody);

// Water is a visual surface, not a solid block, so players can enter it later
// without the terrain collision system treating the surface as a wall.
const SEA_LEVEL = 2;
const RIVER_BED_LEVEL = 0;
const riverWaterMaterial = new THREE.MeshBasicMaterial({
  color: 0x329fca, transparent: true, opacity: 0.72,
  depthWrite: false, side: THREE.DoubleSide
});
const waterGeometry = new THREE.PlaneGeometry(1, 1);
waterGeometry.rotateX(-Math.PI / 2);

// Grass block texture layout follows the asset suffix convention:
// 0 = top, 1 = all four sides, 2 = bottom.
const textureLoader = new THREE.TextureLoader();
function loadBlockTexture(fileName) {
  const texture = textureLoader.load(
    new URL(`../assets/草/${fileName}`, import.meta.url).href,
    undefined,
    undefined,
    error => console.error(`Failed to load block texture: ${fileName}`, error)
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestMipmapLinearFilter;
  texture.generateMipmaps = true;
  return texture;
}
const grassTopTexture = loadBlockTexture("サンドボックス用草のピクセルアート0.png");
const grassSideTexture = loadBlockTexture("サンドボックス用草のピクセルアート1.png");
const grassBottomTexture = loadBlockTexture("サンドボックス用草のピクセルアート2.png");

// BoxGeometry material groups: +X, -X, +Y, -Y, +Z, -Z.
const materials = {
  grass: [
    new THREE.MeshLambertMaterial({ map: grassSideTexture }),
    new THREE.MeshLambertMaterial({ map: grassSideTexture }),
    new THREE.MeshLambertMaterial({ map: grassTopTexture }),
    new THREE.MeshLambertMaterial({ map: grassBottomTexture }),
    new THREE.MeshLambertMaterial({ map: grassSideTexture }),
    new THREE.MeshLambertMaterial({ map: grassSideTexture })
  ],
  dirt: new THREE.MeshLambertMaterial({ color: 0x79563c }),
  stone: new THREE.MeshLambertMaterial({ color: 0x85858a }),
  wood: new THREE.MeshLambertMaterial({ color: 0x96683f }),
  sand: new THREE.MeshLambertMaterial({ color: 0xd8c17d })
};
const blockTypes = [
  { id: "grass", label: "草ブロック", color: "#659b4c" },
  { id: "dirt", label: "土", color: "#79563c" },
  { id: "stone", label: "石", color: "#85858a" },
  { id: "wood", label: "木材", color: "#96683f" },
  { id: "sand", label: "砂", color: "#d8c17d" }
];
let selected = 0;
const blockMap = new Map();
const chunkMeshes = new Map();
const chunkSize = 16;
const renderRadius = 1;
const cube = new THREE.BoxGeometry(1, 1, 1);
const key = (x,y,z) => `${x},${y},${z}`;
const chunkKey = (x,z) => `${x},${z}`;
const floorDiv = n => Math.floor(n / chunkSize);
const hash = (x,z) => {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
};
function baseTerrainHeight(x,z) {
  return Math.floor(3 + Math.sin(x * .12) * 1.4 + Math.cos(z * .11) * 1.2 + Math.sin((x+z)*.055) * 1.7);
}

// A meandering river cuts a shallow channel through the procedural terrain.
// The sea occupies the eastern side of the generated world, with an irregular coast.
function riverCenterZ(x) {
  return -18 + Math.sin(x * .025) * 12 + Math.sin(x * .071) * 3.5;
}
function riverDistance(x,z) {
  return Math.abs(z - riverCenterZ(x));
}
function riverHalfWidth(x) {
  return 2.0 + (Math.sin(x * .043) + 1) * 0.45;
}
function coastlineX(z) {
  return 34 + Math.sin(z * .035) * 10 + Math.sin(z * .11) * 3;
}
function isSeaCell(x,z) {
  return x > coastlineX(z);
}
function isRiverCell(x,z) {
  return riverDistance(x,z) <= riverHalfWidth(x);
}
function terrainHeight(x,z) {
  const height = baseTerrainHeight(x,z);
  return isRiverCell(x,z) ? Math.min(height, RIVER_BED_LEVEL) : height;
}
function isWaterCell(x,z,height=terrainHeight(x,z)) {
  return (isRiverCell(x,z) || isSeaCell(x,z)) && height < SEA_LEVEL;
}
function isSandShore(x,z,height) {
  if (isSeaCell(x,z) && height < SEA_LEVEL) return true;
  const riverEdge = riverDistance(x,z) - riverHalfWidth(x);
  if (riverEdge >= 0 && riverEdge <= 2.5) return true;
  return Math.abs(x - coastlineX(z)) <= 3.5;
}
function addBlock(x,y,z,type,generated=false) {
  const k = key(x,y,z);
  if (blockMap.has(k)) return;
  blockMap.set(k,{x,y,z,type,generated});
}
function generateChunk(cx,cz) {
  const ck = chunkKey(cx,cz);
  if (chunkMeshes.has(ck)) return;
  const startX = cx * chunkSize, startZ = cz * chunkSize;
  for(let x=startX;x<startX+chunkSize;x++) for(let z=startZ;z<startZ+chunkSize;z++) {
    const h=terrainHeight(x,z);
    for(let y=-2;y<=h;y++) {
      const surfaceType = isSandShore(x,z,h) ? "sand" : "grass";
      const type = y===h ? surfaceType : y>=h-2 ? "dirt" : "stone";
      addBlock(x,y,z,type,true);
    }
  }
  rebuildChunk(cx,cz);
}
function rebuildChunk(cx,cz) {
  const ck=chunkKey(cx,cz);
  const old=chunkMeshes.get(ck);
  if(old){ old.forEach(m=>scene.remove(m)); }
  const groups={grass:[],dirt:[],stone:[],wood:[],sand:[]};
  for(const b of blockMap.values()) {
    if(floorDiv(b.x)!==cx || floorDiv(b.z)!==cz) continue;
    groups[b.type].push(b);
  }
  const meshes=[];
  for(const [type,blocks] of Object.entries(groups)) {
    if(!blocks.length) continue;
    const mesh=new THREE.InstancedMesh(cube,materials[type],blocks.length);
    const dummy=new THREE.Object3D();
    blocks.forEach((b,i)=>{dummy.position.set(b.x,b.y,b.z);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);});
    mesh.instanceMatrix.needsUpdate=true;
    mesh.userData.blocks=blocks;
    mesh.userData.chunk=ck;
    scene.add(mesh);meshes.push(mesh);
  }

  // One flat tile per water column keeps the river and sea inexpensive to render.
  const waterTiles=[];
  const startX=cx*chunkSize,startZ=cz*chunkSize;
  for(let x=startX;x<startX+chunkSize;x++) for(let z=startZ;z<startZ+chunkSize;z++) {
    const h=terrainHeight(x,z);
    if(isWaterCell(x,z,h)) waterTiles.push({x,z});
  }
  if(waterTiles.length) {
    const waterMesh=new THREE.InstancedMesh(waterGeometry,riverWaterMaterial,waterTiles.length);
    const dummy=new THREE.Object3D();
    waterTiles.forEach((tile,i)=>{
      dummy.position.set(tile.x,SEA_LEVEL+0.53,tile.z);
      dummy.updateMatrix();
      waterMesh.setMatrixAt(i,dummy.matrix);
    });
    waterMesh.instanceMatrix.needsUpdate=true;
    waterMesh.renderOrder=1;
    waterMesh.frustumCulled=false;
    scene.add(waterMesh);
    meshes.push(waterMesh);
  }
  chunkMeshes.set(ck,meshes);
}
function updateChunks() {
  const px=floorDiv(Math.floor(camera.position.x)), pz=floorDiv(Math.floor(camera.position.z));
  for(let x=px-renderRadius;x<=px+renderRadius;x++) for(let z=pz-renderRadius;z<=pz+renderRadius;z++) generateChunk(x,z);
  for(const [ck,meshes] of chunkMeshes) {
    const [x,z]=ck.split(",").map(Number);
    if(Math.abs(x-px)>renderRadius+1 || Math.abs(z-pz)>renderRadius+1) {
      meshes.forEach(m=>scene.remove(m));chunkMeshes.delete(ck);
      for(const [k,b] of blockMap) if(floorDiv(b.x)===x&&floorDiv(b.z)===z&&b.generated) blockMap.delete(k);
    }
  }
}
updateChunks();

const raycaster=new THREE.Raycaster();
raycaster.far=6;
function getHit() {
  raycaster.setFromCamera(new THREE.Vector2(0,0),camera);
  const meshes=[...chunkMeshes.values()].flat();
  const hits=raycaster.intersectObjects(meshes,false);
  if(!hits.length)return null;
  const hit=hits[0], block=hit.object.userData.blocks?.[hit.instanceId];
  return block?{block,normal:hit.face.normal.clone()}:null;
}
function showMessage(text) {
  message.textContent=text;message.style.opacity="1";
  clearTimeout(showMessage.timer);showMessage.timer=setTimeout(()=>message.style.opacity="0",1200);
}
function refreshBlockChunk(x,z) { rebuildChunk(floorDiv(x),floorDiv(z)); }
function isGroundedAt(x,z,y) {
  return blockMap.has(key(Math.round(x),Math.floor(y-.08),Math.round(z)));
}
function breakBlock() {
  const hit=getHit();if(!hit)return;
  const b=hit.block;
  if(b.y<=-2){showMessage("このブロックは破壊できません");return;}
  blockMap.delete(key(b.x,b.y,b.z));refreshBlockChunk(b.x,b.z);
  settleUnsupported();
}
function placeBlock() {
  const hit=getHit();if(!hit)return;
  const b=hit.block,n=hit.normal;
  const x=b.x+Math.round(n.x),y=b.y+Math.round(n.y),z=b.z+Math.round(n.z);
  const p=camera.position;
  if(Math.abs(x-p.x)<.8&&Math.abs(z-p.z)<.8&&y>p.y-1.8&&y<p.y+.3){showMessage("自分の位置には設置できません");return;}
  const type=blockTypes[selected].id;
  addBlock(x,y,z,type,false);refreshBlockChunk(x,z);
}
function settleUnsupported() {
  // Prototype structural connectivity: any connected block cluster reaching the terrain is supported.
  // Material strength and load distribution are intentionally deferred to a later physics milestone.
  const visited=new Set(), supported=new Set(), queue=[];
  for(const b of blockMap.values()) if(b.generated && b.y===terrainHeight(b.x,b.z)) {
    const k=key(b.x,b.y,b.z);visited.add(k);supported.add(k);queue.push(b);
  }
  while(queue.length) {
    const b=queue.shift();
    for(const [dx,dy,dz] of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]) {
      const k=key(b.x+dx,b.y+dy,b.z+dz), next=blockMap.get(k);
      if(next&&!visited.has(k)){visited.add(k);supported.add(k);queue.push(next);}
    }
  }
  const falling=[];
  for(const [k,b] of blockMap) if(!b.generated&&!supported.has(k)){falling.push(b);blockMap.delete(k);}
  const chunks=new Set();
  for(const b of falling) chunks.add(chunkKey(floorDiv(b.x),floorDiv(b.z)));
  for(const ck of chunks){const [x,z]=ck.split(",").map(Number);rebuildChunk(x,z);}
  if(falling.length)showMessage(`${falling.length} blocks lost structural support`);
}

const keys={};let velocityY=0,canJump=false,lastTime=performance.now(),lastChunkUpdate=0;
const player={speed:5.2,height:1.7,radius:.28};
camera.position.set(0,terrainHeight(0,5)+player.height+0.65,5);
function collidesAt(x,y,z) {
  // Blocks are centered on integer coordinates, so shift world bounds by 0.5.
  const minX=Math.floor(x-player.radius+0.5),maxX=Math.floor(x+player.radius+0.5);
  const minZ=Math.floor(z-player.radius+0.5),maxZ=Math.floor(z+player.radius+0.5);
  const minY=Math.floor(y-player.height+0.5),maxY=Math.floor(y-.15+0.5);
  for(let bx=minX;bx<=maxX;bx++)for(let bz=minZ;bz<=maxZ;bz++)for(let by=minY;by<=maxY;by++)if(blockMap.has(key(bx,by,bz)))return true;
  return false;
}
function movePlayer(dt) {
  const forward=new THREE.Vector3();camera.getWorldDirection(forward);forward.y=0;forward.normalize();
  const right=new THREE.Vector3().crossVectors(forward,new THREE.Vector3(0,1,0)).normalize();
  const move=new THREE.Vector3();
  if(keys.KeyW)move.add(forward);if(keys.KeyS)move.sub(forward);
  if(keys.KeyD)move.add(right);if(keys.KeyA)move.sub(right);
  move.addScaledVector(forward,-controllerInput.moveY);
  move.addScaledVector(right,controllerInput.moveX);
  if(move.lengthSq())move.normalize().multiplyScalar(player.speed*dt);
  const nx=camera.position.x+move.x,nz=camera.position.z+move.z;
  if(!collidesAt(nx,camera.position.y,camera.position.z))camera.position.x=nx;
  if(!collidesAt(camera.position.x,camera.position.y,nz))camera.position.z=nz;
  velocityY-=18*dt;
  const nextY=camera.position.y+velocityY*dt;
  if(!collidesAt(camera.position.x,nextY,camera.position.z)){camera.position.y=nextY;canJump=false;}
  else {if(velocityY<0)canJump=true;velocityY=0;}
  if(camera.position.y< -20){camera.position.set(0,terrainHeight(0,5)+player.height+0.65,5);velocityY=0;showMessage("リスポーン");}
}
function updateDayCycle(time) {
  const day=(time%600)/600;
  const angle=day*Math.PI*2-Math.PI/2;
  const daylight=Math.max(0,Math.sin(angle));
  const sunDirection=new THREE.Vector3(Math.cos(angle),Math.sin(angle),0.38).normalize();
  sunLight.position.copy(sunDirection).multiplyScalar(70);
  sunLight.intensity=.12+daylight*1.55;
  hemi.intensity=.25+daylight*.95;

  // The sun rises in the east and sets in the west; the moon follows the opposite arc.
  const skyDistance=105;
  sunBody.position.copy(camera.position).addScaledVector(sunDirection,skyDistance);
  moonBody.position.copy(camera.position).addScaledVector(sunDirection,-skyDistance);
  const sunVisibility=THREE.MathUtils.smoothstep(sunDirection.y,-0.12,0.08);
  const moonVisibility=THREE.MathUtils.smoothstep(-sunDirection.y,-0.12,0.08);
  sunBody.material.opacity=sunVisibility;
  moonBody.material.opacity=moonVisibility;

  const night=new THREE.Color(0x080b1c),dayColor=new THREE.Color(0x91b9d8);
  const sky=night.clone().lerp(dayColor,Math.max(.08,daylight));
  scene.background.copy(sky);scene.fog.color.copy(sky);
  const hours=Math.floor(day*24),minutes=Math.floor((day*24-hours)*60);
  clockLabel.textContent=`${String(hours).padStart(2,"0")}:${String(minutes).padStart(2,"0")}`;
}
function buildHotbar(){
  hotbar.innerHTML="";
  blockTypes.forEach((b,i)=>{
    const slot=document.createElement("div");slot.className="slot"+(i===selected?" active":"");
    slot.innerHTML=`<small>${i+1}</small><i class="swatch" style="background:${b.color}"></i><span>${b.label}</span>`;
    hotbar.append(slot);
  });
}
buildHotbar();
const movementCodes = new Set(["KeyW","KeyA","KeyS","KeyD"]);
const controllerInput = { moveX: 0, moveY: 0, lookX: 0, lookY: 0 };
const joyCon2PreviousButtons = new Set();
const previousGamepadButtons = new Map();
let joyConModule = null;
let joyConSetupTimer = null;

function applyDeadzone(value, deadzone = 0.16) {
  if (Math.abs(value) < deadzone) return 0;
  return Math.sign(value) * (Math.abs(value) - deadzone) / (1 - deadzone);
}

function pressGamepadAction(gamepad, index, action) {
  const pressed = Boolean(gamepad.buttons[index]?.pressed);
  const key = `${gamepad.index}:${index}`;
  const wasPressed = previousGamepadButtons.get(key) ?? false;
  if (pressed && !wasPressed && controls.isLocked) action();
  previousGamepadButtons.set(key, pressed);
}

function pollGamepads() {
  const pads = Array.from(navigator.getGamepads?.() ?? []).filter(Boolean);
  const leftJoyCon = pads.find(p => /Joy.?Con.*L|Left Joy.?Con/i.test(p.id));
  const rightJoyCon = pads.find(p => /Joy.?Con.*R|Right Joy.?Con/i.test(p.id));
  const standardPad = pads.find(p => p.mapping === "standard" && p.axes.length >= 4);
  const leftPad = leftJoyCon ?? (rightJoyCon ? null : standardPad ?? pads.find(p => p.axes.length >= 2));
  const rightPad = rightJoyCon ?? (standardPad && standardPad !== leftPad ? standardPad : null);

  const jc2Left = getJoyCon2State("left");
  const jc2Right = getJoyCon2State("right");
  controllerInput.moveX = jc2Left?.connected
    ? applyDeadzone(jc2Left.axes.x) : leftPad ? applyDeadzone(leftPad.axes[0] ?? 0) : 0;
  controllerInput.moveY = jc2Left?.connected
    ? applyDeadzone(jc2Left.axes.y) : leftPad ? applyDeadzone(leftPad.axes[1] ?? 0) : 0;

  if (jc2Right?.connected) {
    controllerInput.lookX = applyDeadzone(jc2Right.axes.x);
    controllerInput.lookY = applyDeadzone(jc2Right.axes.y);
  } else if (rightJoyCon) {
    controllerInput.lookX = applyDeadzone(rightJoyCon.axes[0] ?? 0);
    controllerInput.lookY = applyDeadzone(rightJoyCon.axes[1] ?? 0);
  } else if (standardPad && standardPad === leftPad) {
    controllerInput.lookX = applyDeadzone(standardPad.axes[2] ?? 0);
    controllerInput.lookY = applyDeadzone(standardPad.axes[3] ?? 0);
  } else {
    controllerInput.lookX = 0;
    controllerInput.lookY = 0;
  }

  for (const pad of pads) {
    // Standard Gamepad layout: south = jump, east = break, west = place.
    pressGamepadAction(pad, 0, () => { if (canJump) { velocityY = 7; canJump = false; } });
    pressGamepadAction(pad, 1, breakBlock);
    pressGamepadAction(pad, 2, placeBlock);
    pressGamepadAction(pad, 12, () => { selected = (selected + blockTypes.length - 1) % blockTypes.length; buildHotbar(); });
    pressGamepadAction(pad, 13, () => { selected = (selected + 1) % blockTypes.length; buildHotbar(); });
  }

  // Joy-Con 2 BLE native button reports are merged into the same game actions.
  const jc2Buttons = [
    ["right:A", jc2Right?.buttons.a, () => { if (canJump) { velocityY = 7; canJump = false; } }],
    ["right:B", jc2Right?.buttons.b, breakBlock],
    ["right:X", jc2Right?.buttons.x, placeBlock],
    ["left:Up", jc2Left?.buttons.up, () => { selected = (selected + blockTypes.length - 1) % blockTypes.length; buildHotbar(); }],
    ["left:Down", jc2Left?.buttons.down, () => { selected = (selected + 1) % blockTypes.length; buildHotbar(); }]
  ];
  for (const [name, pressed, action] of jc2Buttons) {
    if (pressed && !joyCon2PreviousButtons.has(name) && controls.isLocked) action();
    if (pressed) joyCon2PreviousButtons.add(name);
    else joyCon2PreviousButtons.delete(name);
  }

  const jc2Count = Number(Boolean(jc2Left?.connected)) + Number(Boolean(jc2Right?.connected));
  const diagnostic = pads.length || jc2Count
    ? [
        jc2Left?.connected ? `Joy-Con 2 (L) BLE | stick ${jc2Left.axes.x.toFixed(2)}, ${jc2Left.axes.y.toFixed(2)} | ${Object.keys(jc2Left.buttons).filter(k => jc2Left.buttons[k]).join(",") || "-"}` : "",
        jc2Right?.connected ? `Joy-Con 2 (R) BLE | stick ${jc2Right.axes.x.toFixed(2)}, ${jc2Right.axes.y.toFixed(2)} | ${Object.keys(jc2Right.buttons).filter(k => jc2Right.buttons[k]).join(",") || "-"}` : "",
        ...pads.map(p => {
          const axes = p.axes.map(v => (Number(v) || 0).toFixed(2)).join(", ");
          const buttons = p.buttons.map((b, i) => b.pressed ? i : null).filter(v => v !== null).join(", ");
          return `${p.id.slice(0, 42)} | axes [${axes}] | pressed [${buttons || "-"}]`;
        })
      ].filter(Boolean).join("\\n")
    : "Gamepad API：コントローラー未検出";
  if (controllerDebug) controllerDebug.textContent = diagnostic;
  if (pauseControllerDebug) pauseControllerDebug.textContent = diagnostic;

  const hidCount = joyConModule?.connectedJoyCons?.size ?? 0;
  if (controllerStatus && !hidCount && !jc2Count) {
    controllerStatus.textContent = pads.length
      ? `ゲームパッド検出：${pads.length}台（HID未接続）`
      : "コントローラー未接続";
  }
}

function updateControllerLook(dt) {
  if (!controls.isLocked) return;
  camera.rotation.order = "YXZ";
  camera.rotation.y -= controllerInput.lookX * 2.25 * dt;
  camera.rotation.x -= controllerInput.lookY * 2.0 * dt;
  camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x, -Math.PI / 2 + 0.02, Math.PI / 2 - 0.02);
}

function updateJoyCon2Status(text) {
  if (pauseControllerStatus) pauseControllerStatus.textContent = text;
  if (controllerStatus) controllerStatus.textContent = text;
}

async function connectJoyCon2Side(side) {
  const buttons = side === "left"
    ? [pauseConnectJoyCon2Left, startConnectJoyCon2Left]
    : [pauseConnectJoyCon2Right, startConnectJoyCon2Right];
  buttons.forEach(button => { if (button) button.disabled = true; });
  updateJoyCon2Status(`Joy-Con 2 (${side === "left" ? "L" : "R"}) を検索しています…`);
  try {
    await connectJoyCon2(side, {
      onStatus: updateJoyCon2Status,
      onInput: () => {}
    });
    updateJoyCon2Status(`Joy-Con 2 (${side === "left" ? "L" : "R"}) 接続・入力受信中`);
  } catch (error) {
    console.error("Joy-Con 2 BLE connection failed:", error);
    const reason = error?.name === "NotFoundError"
      ? "デバイスが選択されませんでした"
      : error?.name === "SecurityError"
        ? "Bluetooth権限がありません。サイトの権限設定を確認してください"
        : (error?.message ?? "詳細不明");
    updateJoyCon2Status(`Joy-Con 2 接続エラー：${reason}`);
  } finally {
    buttons.forEach(button => { if (button) button.disabled = false; });
  }
}

async function disconnectJoyCon2Side(side) {
  await disconnectJoyCon2(side);
  joyCon2PreviousButtons.clear();
  updateJoyCon2Status(`Joy-Con 2 (${side === "left" ? "L" : "R"}) を切断しました`);
}

async function connectJoyCons() {
  if (!("hid" in navigator)) {
    controllerStatus.textContent = "このブラウザではWebHIDを利用できません";
    return;
  }
  connectJoyConButton.disabled = true;
  controllerStatus.textContent = "Joy-Con接続画面を開いています…";
  try {
    if (!joyConModule) {
      joyConModule = await import("https://esm.sh/joy-con-webhid@0.11.0");
    }
    await joyConModule.connectJoyCon();
    attachJoyConListeners();
    if (joyConSetupTimer) clearInterval(joyConSetupTimer);
    joyConSetupTimer = setInterval(attachJoyConListeners, 1500);
    const count = joyConModule.connectedJoyCons.size;
    controllerStatus.textContent = count
      ? `WebHID接続済み：Joy-Con ${count}台`
      : "接続待機中。Joy-Conを選択してください";
  } catch (error) {
    console.error("Joy-Con WebHID connection failed:", error);
    controllerStatus.textContent = error?.name === "NotFoundError"
      ? "デバイスが選択されませんでした"
      : `接続エラー：${error.message ?? "詳細不明"}`;
  } finally {
    connectJoyConButton.disabled = false;
  }
}

async function attachJoyConListeners() {
  if (!joyConModule) return;
  for (const joyCon of joyConModule.connectedJoyCons.values()) {
    if (joyCon.eventListenerAttached) continue;
    try {
      await joyCon.open();
      await joyCon.enableStandardFullMode();
      await joyCon.enableIMUMode();
      joyCon.addEventListener("hidinput", () => {
        const count = joyConModule.connectedJoyCons.size;
        controllerStatus.textContent = `WebHID入力受信中：Joy-Con ${count}台（${joyCon.device.productName || "Joy-Con"}）`;
      });
      joyCon.eventListenerAttached = true;
    } catch (error) {
      console.error("Joy-Con initialization failed:", error);
      controllerStatus.textContent = `Joy-Con初期化失敗：${error.message ?? "詳細不明"}`;
    }
  }
}

connectJoyConButton?.addEventListener("click", connectJoyCons);
addEventListener("gamepadconnected", event => {
  controllerStatus.textContent = `ゲームパッド検出：${event.gamepad.id}`;
});
addEventListener("gamepaddisconnected", () => {
  controllerInput.moveX = controllerInput.moveY = 0;
  controllerInput.lookX = controllerInput.lookY = 0;
  controllerStatus.textContent = "コントローラーが切断されました";
});
addEventListener("keydown",e=>{
  if(movementCodes.has(e.code)) keys[e.code]=true;
  if(e.code==="Space"){
    e.preventDefault();
    if(controls.isLocked&&canJump){velocityY=7;canJump=false;}
  }
  if(e.code.startsWith("Digit")){
    const n=Number(e.code.slice(5))-1;
    if(n>=0&&n<blockTypes.length){selected=n;buildHotbar();}
  }
});
addEventListener("keyup",e=>{if(movementCodes.has(e.code))keys[e.code]=false;});
function clearMovementKeys(){for(const code of movementCodes)keys[code]=false;}
addEventListener("blur",clearMovementKeys);
controls.addEventListener("unlock",clearMovementKeys);
renderer.domElement.addEventListener("mousedown",e=>{if(!controls.isLocked)return;if(e.button===0)breakBlock();if(e.button===2)placeBlock();});
addEventListener("contextmenu",e=>e.preventDefault());
startButton.addEventListener("click",()=>controls.lock());
controls.addEventListener("lock",()=>{worldStarted=true;startScreen.style.display="none";startScreen.classList.remove("is-paused");pausePanel.hidden=true;hud.style.display="block";});
controls.addEventListener("unlock",()=>{startScreen.style.display="flex";hud.style.display="none";if(worldStarted){startScreen.classList.add("is-paused");pausePanel.hidden=false;}else{startScreen.classList.remove("is-paused");pausePanel.hidden=true;}});
resumeButton?.addEventListener("click",()=>controls.lock());
pauseConnectHidButton?.addEventListener("click",async()=>{await connectJoyCons();if(pauseControllerStatus)pauseControllerStatus.textContent=controllerStatus.textContent;});
pauseConnectJoyCon2Left?.addEventListener("click",()=>connectJoyCon2Side("left"));
pauseConnectJoyCon2Right?.addEventListener("click",()=>connectJoyCon2Side("right"));
pauseDisconnectJoyCon2Left?.addEventListener("click",()=>disconnectJoyCon2Side("left"));
pauseDisconnectJoyCon2Right?.addEventListener("click",()=>disconnectJoyCon2Side("right"));
startConnectJoyCon2Left?.addEventListener("click",()=>connectJoyCon2Side("left"));
startConnectJoyCon2Right?.addEventListener("click",()=>connectJoyCon2Side("right"));
addEventListener("resize",()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
function animate(now) {
  requestAnimationFrame(animate);
  const dt=Math.min((now-lastTime)/1000,.05);lastTime=now;
  pollGamepads();
  if(controls.isLocked){updateControllerLook(dt);movePlayer(dt);}
  if(now-lastChunkUpdate>700){updateChunks();lastChunkUpdate=now;}
  updateDayCycle(now/1000);
  renderer.render(scene,camera);
}
requestAnimationFrame(animate);
