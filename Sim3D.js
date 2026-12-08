import RAPIER from 'https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.11.2/rapier.es.js';

async function runSimulation() {
  // 1. Initialize Rapier Physics Engine
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0.0, y: -9.81, z: 0.0 });

  // 2. Setup Three.js Scene, Camera, and Renderer
  const container = document.getElementById('sim-container');
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x111111);

  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);
  camera.position.set(0, 6, 12);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  container.appendChild(renderer.domElement);

  // 3. Lighting
  scene.add(new THREE.AmbientLight(0xffffff, 0.8));
  const dirLight = new THREE.DirectionalLight(0xffffff, 1);
  dirLight.position.set(5, 12, 5);
  scene.add(dirLight);

  // 4. Field Floor & Grid
  const fieldSize = 18;
  const groundGeo = new THREE.PlaneGeometry(fieldSize, fieldSize, 12, 12);
  const groundMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.8 });
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  scene.add(groundMesh);

  const gridHelper = new THREE.GridHelper(fieldSize, 18, 0x444444, 0x333333);
  gridHelper.position.y = 0.01;
  scene.add(gridHelper);

  const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(RAPIER.ColliderDesc.cuboid(fieldSize / 2, 0.1, fieldSize / 2), groundBody);

  // 5. Perimeter Walls
  const wallHeight = 1.0;
  const halfSize = fieldSize / 2;

  function createWall(x, z, width, depth) {
    const wallMesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, wallHeight, depth),
      new THREE.MeshStandardMaterial({ color: 0x1f3c88, transparent: true, opacity: 0.5 })
    );
    wallMesh.position.set(x, wallHeight / 2, z);
    scene.add(wallMesh);

    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, wallHeight / 2, z));
    world.createCollider(RAPIER.ColliderDesc.cuboid(width / 2, wallHeight / 2, depth / 2), body);
  }

  createWall(0, -halfSize, fieldSize, 0.4);
  createWall(0, halfSize, fieldSize, 0.4);
  createWall(-halfSize, 0, 0.4, fieldSize);
  createWall(halfSize, 0, 0.4, fieldSize);

  // 6. Scoring Zone
  const zoneGeo = new THREE.BoxGeometry(3, 0.02, 3);
  const zoneMat = new THREE.MeshBasicMaterial({ color: 0x00ff88, transparent: true, opacity: 0.4 });
  const scoringZone = new THREE.Mesh(zoneGeo, zoneMat);
  scoringZone.position.set(6, 0.02, -6);
  scene.add(scoringZone);

  // 7. Biobuzz Pollen Spheres
  const gameProps = [];
  const pollenRadius = 0.25;
  const pollenGeo = new THREE.SphereGeometry(pollenRadius, 16, 16);
  const pollenMat = new THREE.MeshStandardMaterial({ color: 0xffd700, roughness: 0.3 });

  const pollenStarts = [
    { x: -2, z: -2 }, { x: 2, z: -2 },
    { x: -2, z: 2 },  { x: 2, z: 2 },
    { x: 0, z: 0 }
  ];

  pollenStarts.forEach((pos, index) => {
    const mesh = new THREE.Mesh(pollenGeo, pollenMat);
    scene.add(mesh);

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pollenRadius, pos.z).setCanSleep(false);
    const body = world.createRigidBody(bodyDesc);
    world.createCollider(RAPIER.ColliderDesc.ball(pollenRadius), body);

    gameProps.push({ id: index, mesh, body, scored: false });
  });

  // 8. Robot Chassis Setup
  const robotSize = 1;
  const robotBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.5, 5).setCanSleep(false)
  );
  world.createCollider(RAPIER.ColliderDesc.cuboid(robotSize / 2, 0.25, robotSize / 2), robotBody);

  const robotMesh = new THREE.Group();
  const chassisMat = new THREE.MeshStandardMaterial({ color: 0x00ff88, metalness: 0.5 });
  const baseMesh = new THREE.Mesh(new THREE.BoxGeometry(robotSize, 0.4, robotSize), chassisMat);
  const intakeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.2, 0.4), new THREE.MeshStandardMaterial({ color: 0xff4400 }));
  intakeMesh.position.set(0, -0.1, -0.6);
  robotMesh.add(baseMesh);
  robotMesh.add(intakeMesh);
  scene.add(robotMesh);

  // Input Tracking
  const keys = {};
  window.addEventListener('keydown', (e) => { keys[e.code] = true; });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });

  let score = 0;
  let heldProp = null;
  let grabPressed = false;

  // 9. Animation Loop
  function animate() {
    requestAnimationFrame(animate);

    const speed = 5.0;
    let vx = 0;
    let vz = 0;

    // Gamepad / Keyboard inputs
    const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
    const activeGamepad = Array.from(gamepads).find(Boolean);

    if (activeGamepad) {
      const deadzone = 0.15;
      if (Math.abs(activeGamepad.axes[0]) > deadzone) vx += activeGamepad.axes[0] * speed;
      if (Math.abs(activeGamepad.axes[1]) > deadzone) vz += activeGamepad.axes[1] * speed;
    } else {
      if (keys['KeyW'] || keys['ArrowUp']) vz -= speed;
      if (keys['KeyS'] || keys['ArrowDown']) vz += speed;
      if (keys['KeyA'] || keys['ArrowLeft']) vx -= speed;
      if (keys['KeyD'] || keys['ArrowRight']) vx += speed;
    }

    const currentVel = robotBody.linvel();
    robotBody.setLinvel({ x: vx, y: currentVel.y, z: vz }, true);

    // Intake / Grab Logic
    const grabSignal = keys['Space'] || (activeGamepad && activeGamepad.buttons[0]?.pressed);
    if (grabSignal && !grabPressed) {
      grabPressed = true;
      if (heldProp) {
        heldProp.body.setBodyType(RAPIER.RigidBodyType.Dynamic);
        heldProp.body.setLinvel({ x: robotBody.linvel().x * 1.2, y: 3, z: robotBody.linvel().z * 1.2 }, true);
        heldProp = null;
        document.getElementById('intake-val').innerText = 'READY';
        document.getElementById('intake-val').style.color = '#ffaa00';
      } else {
        const rPos = robotBody.translation();
        let closest = null;
        let minDist = 1.8;
        gameProps.forEach((prop) => {
          if (prop.scored) return;
          const pPos = prop.body.translation();
          const dist = Math.hypot(pPos.x - rPos.x, pPos.z - rPos.z);
          if (dist < minDist) {
            minDist = dist;
            closest = prop;
          }
        });
        if (closest) {
          heldProp = closest;
          heldProp.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased);
          document.getElementById('intake-val').innerText = 'HOLDING';
          document.getElementById('intake-val').style.color = '#00ffff';
        }
      }
    }
    if (!grabSignal) grabPressed = false;

    world.step();

    // Sync Robot Position
    const rPos = robotBody.translation();
    const rRot = robotBody.rotation();
    robotMesh.position.set(rPos.x, rPos.y, rPos.z);
    robotMesh.setRotationFromQuaternion(new THREE.Quaternion(rRot.x, rRot.y, rRot.z, rRot.w));

    if (heldProp) {
      const offset = new THREE.Vector3(0, 0.2, -0.7).applyQuaternion(new THREE.Quaternion(rRot.x, rRot.y, rRot.z, rRot.w));
      heldProp.body.setTranslation({ x: rPos.x + offset.x, y: rPos.y + offset.y, z: rPos.z + offset.z }, true);
    }

    // Sync Pollen & Score Check
    gameProps.forEach((prop) => {
      const pPos = prop.body.translation();
      const pRot = prop.body.rotation();
      prop.mesh.position.set(pPos.x, pPos.y, pPos.z);
      prop.mesh.setRotationFromQuaternion(new THREE.Quaternion(pRot.x, pRot.y, pRot.z, pRot.w));

      if (!prop.scored) {
        if (pPos.x >= 4.5 && pPos.x <= 7.5 && pPos.z >= -7.5 && pPos.z <= -4.5) {
          prop.scored = true;
          score += 5;
          document.getElementById('score-val').innerText = score;
          prop.mesh.material.color.setHex(0x00ffff);
        }
      }
    });

    // Camera Follow
    camera.position.x = robotMesh.position.x;
    camera.position.z = robotMesh.position.z + 8;
    camera.lookAt(robotMesh.position);

    renderer.render(scene, camera);
  }

  animate();

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}

runSimulation();