/**
 * KINVARA — Procedural 3D Hair Engine (Three.js)
 * --------------------------------------------------------------------------
 * Generates a stylised mannequin head wearing a flowing wig entirely from
 * primitives and procedural curves — no external model files. Used for the
 * homepage hero moment and the interactive product previews.
 *
 * Exposes `window.KinvaraScene`:
 *   mountHero(container)                — full-bleed hero stage
 *   mountProductViewer(container, item) — compact, draggable product preview
 *   setColor(cssColor)                  — recolour the active product viewer
 * -------------------------------------------------------------------------- */

(function (global) {
  'use strict';

  const THREE = global.THREE;
  if (!THREE) { return; }

  const PALETTE = {
    emerald: 0x0d3e2d,
    emeraldDeep: 0x082018,
    sapphire: 0x1a3a5c,
    gold: 0xd4af37,
    goldSoft: 0xe8cf8a,
    skin: 0xcdb8a6,
    skinShadow: 0x9c8576
  };

  const STRAND_TINTS = [0x15120f, 0x2a1d14, 0x3b2618, 0x53371f, 0x6b4626];

  /* ----------------------------------------------------------------------
   * Small deterministic PRNG so each load looks intentional, not noisy
   * -------------------------------------------------------------------- */
  function makeRand(seed) {
    let s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  }

  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp01(v) { return Math.max(0, Math.min(1, v)); }
  // Smooth, "luxury" easing — slow start, decisive settle.
  function easeOutExpo(t) { return t === 1 ? 1 : 1 - Math.pow(2, -10 * t); }
  function easeInOutSine(t) { return -(Math.cos(Math.PI * t) - 1) / 2; }

  /* ----------------------------------------------------------------------
   * Procedural geometry builders
   * -------------------------------------------------------------------- */
  function buildHead() {
    const group = new THREE.Group();

    const skinMat = new THREE.MeshPhysicalMaterial({
      color: PALETTE.skin,
      roughness: 0.55,
      metalness: 0.04,
      clearcoat: 0.18,
      clearcoatRoughness: 0.6,
      sheen: 0.25,
      sheenColor: new THREE.Color(PALETTE.goldSoft)
    });

    const head = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 64), skinMat);
    head.scale.set(0.92, 1.18, 0.96);
    head.position.y = 0.18;
    head.castShadow = true;
    head.receiveShadow = true;
    group.add(head);

    // Subtle facial suggestion plane (kept abstract — mannequin minimalism)
    const faceGeo = new THREE.SphereGeometry(0.62, 32, 32, Math.PI * 0.72, Math.PI * 0.56, Math.PI * 0.32, Math.PI * 0.5);
    const faceMat = new THREE.MeshPhysicalMaterial({ color: PALETTE.skinShadow, roughness: 0.7, metalness: 0.02, transparent: true, opacity: 0.22 });
    const face = new THREE.Mesh(faceGeo, faceMat);
    face.position.set(0, 0.05, 0.74);
    face.scale.set(1, 1.05, 0.6);
    group.add(face);

    // Neck + shoulders suggestion
    const neckMat = new THREE.MeshPhysicalMaterial({ color: PALETTE.skinShadow, roughness: 0.6, metalness: 0.03 });
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.6, 32), neckMat);
    neck.position.y = -0.92;
    neck.castShadow = true;
    neck.receiveShadow = true;
    group.add(neck);

    const shoulders = new THREE.Mesh(new THREE.SphereGeometry(1.02, 48, 32, 0, Math.PI * 2, 0, Math.PI * 0.5), neckMat);
    shoulders.position.y = -1.32;
    shoulders.scale.set(1.5, 0.62, 1.05);
    shoulders.castShadow = true;
    shoulders.receiveShadow = true;
    group.add(shoulders);

    return group;
  }

  /**
   * Builds a wig as a cluster of procedurally curved tube strands radiating
   * from a scalp region and flowing downward with natural variance.
   *
   * @param {object} opts
   * @param {number} opts.seed
   * @param {number} opts.colorHex   base strand colour
   * @param {number} opts.density    strand count
   * @param {number} opts.length     relative strand length multiplier
   * @param {string} opts.texture    influences curl/wave amount
   */
  function buildWig(opts) {
    const seed = opts.seed || 1;
    const rand = makeRand(seed);
    const density = opts.density || 70;
    const lengthMul = opts.length || 1;
    const curlAmount = textureCurl(opts.texture);
    const baseColor = new THREE.Color(opts.colorHex != null ? opts.colorHex : STRAND_TINTS[seed % STRAND_TINTS.length]);

    const group = new THREE.Group();
    group.name = 'wig';
    const strands = [];
    const clusters = [];
    const CLUSTER_COUNT = 7;
    for (let c = 0; c < CLUSTER_COUNT; c++) {
      const cluster = new THREE.Group();
      cluster.userData.phase = rand() * Math.PI * 2;
      cluster.userData.amp = 0.05 + rand() * 0.05;
      group.add(cluster);
      clusters.push(cluster);
    }

    // Scalp sampling — Fibonacci spiral over the crown / back hemisphere
    const golden = Math.PI * (3 - Math.sqrt(5));
    let placed = 0;
    let i = 0;
    while (placed < density && i < density * 4) {
      const t = i / (density * 1.7);
      const yNorm = 1 - t * 1.55;          // top of head downward
      const radiusAtY = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
      const theta = golden * i;
      const x = Math.cos(theta) * radiusAtY;
      const z = Math.sin(theta) * radiusAtY;
      i++;

      // Only the face oval stays bare — hair frames temples, crown, nape and back
      const facing = z;
      if (facing > 0.4 && Math.abs(x) < 0.46 && yNorm > -0.22) continue;
      if (yNorm < -0.58) continue;
      if (yNorm > 0.94) continue; // keep the crown pole clear of clumping

      const headCenter = new THREE.Vector3(0, 0.18, 0);
      const headRadii = new THREE.Vector3(0.92, 1.18, 0.96);
      const root = new THREE.Vector3(
        headCenter.x + x * headRadii.x * 0.985,
        headCenter.y + yNorm * headRadii.y * 0.985,
        headCenter.z + z * headRadii.z * 0.985
      );

      const curve = strandCurve(root, rand, lengthMul, curlAmount);
      const radius = 0.02 + rand() * 0.012;
      const tubeGeo = new THREE.TubeGeometry(curve, 20, radius, 6, false);

      const tint = baseColor.clone();
      const variance = 0.92 + rand() * 0.5;
      tint.multiplyScalar(variance);
      // Lift the tips toward a soft highlight for that studio "shine" read
      const mat = new THREE.MeshPhysicalMaterial({
        color: tint,
        roughness: 0.28 + rand() * 0.12,
        metalness: 0.05,
        clearcoat: 0.65,
        clearcoatRoughness: 0.2,
        sheen: 0.7,
        sheenColor: new THREE.Color(PALETTE.goldSoft),
        sheenRoughness: 0.35
      });

      const strand = new THREE.Mesh(tubeGeo, mat);
      strand.castShadow = true;
      const cluster = clusters[placed % CLUSTER_COUNT];
      cluster.add(strand);
      strands.push(strand);
      placed++;
    }

    return {
      group,
      strands,
      clusters,
      setColor(hex) {
        const c = new THREE.Color(hex);
        strands.forEach((s, idx) => {
          const variance = 0.85 + (idx % 7) * 0.043;
          s.material.color.copy(c).multiplyScalar(variance);
        });
      },
      update(time) {
        clusters.forEach((cluster) => {
          const phase = cluster.userData.phase;
          const amp = cluster.userData.amp;
          cluster.rotation.z = Math.sin(time * 0.6 + phase) * amp;
          cluster.rotation.x = Math.cos(time * 0.45 + phase) * amp * 0.6;
        });
      }
    };
  }

  function textureCurl(texture) {
    switch (texture) {
      case 'Deep Curl': return 0.85;
      case 'Kinky Coily': return 1.05;
      case 'Body Wave': return 0.45;
      case 'Loose Curl': return 0.6;
      default: return 0.12; // Silky Straight
    }
  }

  function strandCurve(root, rand, lengthMul, curl) {
    const dir = root.clone().setY(0);
    if (dir.lengthSq() < 0.0001) dir.set(rand() - 0.5, 0, rand() - 0.5);
    dir.normalize();

    const length = (1.35 + rand() * 1.15) * lengthMul;
    const swayX = (rand() - 0.5) * (0.5 + curl * 1.4);
    const swayZ = (rand() - 0.5) * (0.5 + curl * 1.4);
    const curlPhase = rand() * Math.PI * 2;

    const points = [root.clone()];
    const SEGMENTS = 5;
    for (let s = 1; s <= SEGMENTS; s++) {
      const t = s / SEGMENTS;
      const drop = -length * t;
      const outward = dir.clone().multiplyScalar(0.32 * t);
      const curlOffset = curl > 0.2
        ? new THREE.Vector3(Math.sin(curlPhase + t * Math.PI * 2.4) * curl * 0.3, 0, Math.cos(curlPhase + t * Math.PI * 2.4) * curl * 0.3)
        : new THREE.Vector3();
      const sway = new THREE.Vector3(swayX * t * t, 0, swayZ * t * t);
      points.push(root.clone().add(outward).add(sway).add(curlOffset).add(new THREE.Vector3(0, drop, 0)));
    }
    return new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.2);
  }

  function buildGroundDisc() {
    const geo = new THREE.CircleGeometry(3.2, 64);
    const mat = new THREE.MeshStandardMaterial({ color: PALETTE.emeraldDeep, roughness: 0.9, metalness: 0, transparent: true, opacity: 0.55 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = -2.05;
    mesh.receiveShadow = true;
    return mesh;
  }

  /* ----------------------------------------------------------------------
   * Lighting rig — warm key, cool fill, gold rim. "Studio portrait" feel.
   * -------------------------------------------------------------------- */
  function addStudioLighting(scene, opts) {
    opts = opts || {};
    const intensity = opts.intensity || 1;

    const hemi = new THREE.HemisphereLight(0x6fae93, 0x0a1e17, 0.55 * intensity);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff3da, 1.35 * intensity);
    key.position.set(3.2, 4.4, 3.6);
    key.castShadow = !!opts.shadows;
    if (opts.shadows) {
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.radius = 6;
      key.shadow.camera.near = 1;
      key.shadow.camera.far = 14;
      key.shadow.camera.left = -3;
      key.shadow.camera.right = 3;
      key.shadow.camera.top = 3;
      key.shadow.camera.bottom = -3;
      key.shadow.bias = -0.0006;
    }
    scene.add(key);

    const fill = new THREE.DirectionalLight(0x6f9bd6, 0.55 * intensity);
    fill.position.set(-4, 1.4, 2.4);
    scene.add(fill);

    const rim = new THREE.PointLight(PALETTE.gold, 1.7 * intensity, 14, 2);
    rim.position.set(-2.4, 2.2, -3.2);

    const glint = new THREE.PointLight(PALETTE.goldSoft, 0.9 * intensity, 12, 2);
    glint.position.set(2.6, 1.6, 3.4);
    scene.add(glint);
    scene.add(rim);

    const ambient = new THREE.AmbientLight(0x223a30, 0.35 * intensity);
    scene.add(ambient);

    return { hemi, key, fill, rim, ambient };
  }

  /* ----------------------------------------------------------------------
   * Renderer factory — shared setup for hero + product viewers
   * -------------------------------------------------------------------- */
  function createRenderer(container, opts) {
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    if (opts && opts.shadows) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    container.appendChild(renderer.domElement);
    return renderer;
  }

  function fitRendererToContainer(renderer, camera, container) {
    const w = container.clientWidth || 1;
    const h = container.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  /* ======================================================================
   * Hero scene — the signature 3D moment
   * ==================================================================== */
  function mountHero(container) {
    if (!container || container.dataset.kinvaraMounted === '1') return;
    container.dataset.kinvaraMounted = '1';

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    camera.position.set(0.5, 0.05, 6.0);

    const renderer = createRenderer(container, { shadows: true });
    fitRendererToContainer(renderer, camera, container);

    addStudioLighting(scene, { intensity: 1, shadows: true });
    scene.add(buildGroundDisc());

    const rig = new THREE.Group();
    rig.position.set(1.05, -0.7, 0);
    scene.add(rig);

    const head = buildHead();
    rig.add(head);

    const wig = buildWig({ seed: 7, colorHex: 0x2a1c12, density: 280, length: 1.6, texture: 'Body Wave' });
    wig.group.position.copy(head.position);
    rig.add(wig.group);

    // Entrance choreography — staggered, "premium reveal" feel
    const entrance = { t: 0, duration: 2.6 };
    rig.scale.setScalar(0.001);
    rig.rotation.y = -0.9;
    head.children.forEach(m => { if (m.material) m.material.transparent = true; });
    wig.strands.forEach(s => { s.material.transparent = true; s.material.opacity = 0; s.scale.setScalar(0.2); });

    let pointer = { x: 0, y: 0 };
    let pointerTarget = { x: 0, y: 0 };
    function onPointerMove(e) {
      const rect = container.getBoundingClientRect();
      const cx = (e.clientX !== undefined ? e.clientX : (e.touches && e.touches[0].clientX) || rect.width / 2);
      const cy = (e.clientY !== undefined ? e.clientY : (e.touches && e.touches[0].clientY) || rect.height / 2);
      pointerTarget.x = ((cx - rect.left) / rect.width - 0.5) * 2;
      pointerTarget.y = ((cy - rect.top) / rect.height - 0.5) * 2;
    }
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const clock = new THREE.Clock();
    let frameId;
    let visible = true;

    const io = ('IntersectionObserver' in window) ? new IntersectionObserver((entries) => {
      entries.forEach(entry => { visible = entry.isIntersecting; });
    }, { threshold: 0.05 }) : null;
    if (io) io.observe(container);

    function animate() {
      frameId = requestAnimationFrame(animate);
      if (!visible) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;

      // Entrance tween
      if (entrance.t < entrance.duration) {
        entrance.t += dt;
        const tt = clamp01(entrance.t / entrance.duration);
        const scaleEase = easeOutExpo(clamp01(tt * 1.25));
        rig.scale.setScalar(lerp(0.001, 1, scaleEase));
        rig.rotation.y = lerp(-0.9, -0.34, easeOutExpo(clamp01(tt * 1.05)));

        wig.strands.forEach((s, idx) => {
          const local = clamp01((tt * 1.6) - (idx / wig.strands.length) * 0.7);
          const e = easeOutExpo(local);
          s.material.opacity = e;
          s.scale.setScalar(lerp(0.2, 1, e));
        });
      } else {
        wig.strands.forEach(s => { if (s.material.opacity < 1) s.material.opacity = 1; if (s.scale.x < 1) s.scale.setScalar(1); });
      }

      // Idle motion
      pointer.x = lerp(pointer.x, pointerTarget.x, 0.04);
      pointer.y = lerp(pointer.y, pointerTarget.y, 0.04);
      rig.rotation.y += (Math.sin(elapsed * 0.18) * 0.0012) + pointer.x * 0.0009;
      rig.rotation.x = Math.sin(elapsed * 0.22) * 0.025 + pointer.y * 0.05;
      head.position.y = 0.18 + Math.sin(elapsed * 0.55) * 0.025;
      wig.group.position.y = head.position.y;
      wig.update(elapsed);

      renderer.render(scene, camera);
    }
    animate();

    function onResize() { fitRendererToContainer(renderer, camera, container); }
    window.addEventListener('resize', onResize);

    return {
      destroy() {
        cancelAnimationFrame(frameId);
        window.removeEventListener('resize', onResize);
        window.removeEventListener('pointermove', onPointerMove);
        if (io) io.disconnect();
        renderer.dispose();
      }
    };
  }

  /* ======================================================================
   * Product viewer — compact, draggable, recolourable preview
   * ==================================================================== */
  let activeViewer = null;

  function mountProductViewer(container, product) {
    if (!container) return;
    if (container.dataset.kinvaraMounted === '1') return;
    container.dataset.kinvaraMounted = '1';

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    camera.position.set(0, 0.1, 5.6);

    const renderer = createRenderer(container, { shadows: false });
    fitRendererToContainer(renderer, camera, container);
    addStudioLighting(scene, { intensity: 0.95, shadows: false });

    const rig = new THREE.Group();
    scene.add(rig);

    const head = buildHead();
    rig.add(head);

    const seedBase = hashString(product.id || product.slug || 'kinvara');
    const initialColor = (product.colorways && product.colorways[0]) ? cssNameToHex(product.colorways[0].hex) : 0x2a1d14;
    const wig = buildWig({
      seed: (seedBase % 11) + 2,
      colorHex: initialColor,
      density: 240,
      length: lengthToMultiplier(product.length),
      texture: product.texture
    });
    wig.group.position.copy(head.position);
    rig.add(wig.group);

    rig.position.y = -0.05;
    rig.scale.setScalar(0.001);

    // Drag-to-rotate
    let dragging = false;
    let lastX = 0;
    let velocity = 0;
    let autoRotate = true;

    function pointerDown(e) {
      dragging = true;
      autoRotate = false;
      lastX = clientX(e);
      container.setPointerCapture && e.pointerId != null && container.setPointerCapture(e.pointerId);
    }
    function pointerMove(e) {
      if (!dragging) return;
      const x = clientX(e);
      const delta = (x - lastX) * 0.012;
      rig.rotation.y += delta;
      velocity = delta;
      lastX = x;
    }
    function pointerUp() {
      dragging = false;
      setTimeout(() => { if (!dragging) autoRotate = true; }, 2400);
    }
    function clientX(e) {
      if (e.touches && e.touches[0]) return e.touches[0].clientX;
      return e.clientX;
    }

    container.style.cursor = 'grab';
    container.addEventListener('pointerdown', (e) => { pointerDown(e); container.style.cursor = 'grabbing'; });
    window.addEventListener('pointermove', pointerMove);
    window.addEventListener('pointerup', () => { pointerUp(); container.style.cursor = 'grab'; });
    container.addEventListener('touchstart', pointerDown, { passive: true });
    container.addEventListener('touchmove', pointerMove, { passive: true });
    container.addEventListener('touchend', pointerUp);

    const clock = new THREE.Clock();
    let frameId;
    let visible = true;
    const io = ('IntersectionObserver' in window) ? new IntersectionObserver((entries) => {
      entries.forEach(entry => { visible = entry.isIntersecting; });
    }, { threshold: 0.05 }) : null;
    if (io) io.observe(container);

    const entrance = { t: 0, duration: 1.6 };

    function animate() {
      frameId = requestAnimationFrame(animate);
      if (!visible) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;

      if (entrance.t < entrance.duration) {
        entrance.t += dt;
        const e = easeOutExpo(clamp01(entrance.t / entrance.duration));
        rig.scale.setScalar(lerp(0.001, 1, e));
      }

      if (autoRotate) {
        rig.rotation.y += 0.0046;
      } else if (!dragging) {
        rig.rotation.y += velocity;
        velocity *= 0.94;
      }
      rig.rotation.x = lerp(rig.rotation.x, 0, 0.08);
      head.position.y = 0.18 + Math.sin(elapsed * 0.6) * 0.02;
      wig.group.position.y = head.position.y;
      wig.update(elapsed);

      renderer.render(scene, camera);
    }
    animate();

    function onResize() { fitRendererToContainer(renderer, camera, container); }
    window.addEventListener('resize', onResize);

    if (activeViewer) activeViewer.destroy();
    activeViewer = {
      setColor(cssColor) { wig.setColor(cssNameToHex(cssColor)); },
      destroy() {
        cancelAnimationFrame(frameId);
        window.removeEventListener('resize', onResize);
        window.removeEventListener('pointermove', pointerMove);
        if (io) io.disconnect();
        renderer.dispose();
      }
    };
    return activeViewer;
  }

  function setColor(cssColor) {
    if (activeViewer && activeViewer.setColor) activeViewer.setColor(cssColor);
  }

  function lengthToMultiplier(lengthLabel) {
    const inches = parseInt(lengthLabel || '18', 10) || 18;
    return clamp01((inches - 10) / 22) * 0.9 + 0.7; // ~0.7 – 1.6
  }

  function hashString(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) h = (h << 5) - h + str.charCodeAt(i) | 0;
    return Math.abs(h);
  }

  function cssNameToHex(value) {
    if (typeof value === 'number') return value;
    if (typeof value !== 'string') return 0x2a1d14;
    const v = value.trim();
    if (v.startsWith('#')) return parseInt(v.slice(1), 16);
    if (v.startsWith('rgb')) {
      const nums = v.match(/[\d.]+/g);
      if (nums && nums.length >= 3) {
        const [r, g, b] = nums.map(Number);
        return (r << 16) | (g << 8) | b;
      }
    }
    return 0x2a1d14;
  }

  global.KinvaraScene = { mountHero, mountProductViewer, setColor };
})(window);
