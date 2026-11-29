const BASE = ['https:/', 'esm.sh', 'three@0.160.0'].join('/');
const THREE = await import(BASE);
const { OrbitControls } = await import(`${BASE}/examples/jsm/controls/OrbitControls.js?bundle`);

const THEMES = {
    cyberpunk: { primary: '#ff007f', secondary: '#00f6ff', bg: '#050112' },
    blackHole: { primary: '#ff7b00', secondary: '#7c3aed', bg: '#000000' },
    emerald: { primary: '#10b981', secondary: '#6ee7b7', bg: '#011913' },
    midnight: { primary: '#38bdf8', secondary: '#818cf8', bg: '#060b19' },
    sunset: { primary: '#f97316', secondary: '#facc15', bg: '#120500' }
};

let activeThemeKey = 'blackHole';

const canvas = document.getElementById('sceneCanvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(-2.4, 1.15, 11.0);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(1.9, -0.05, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.05;

scene.add(new THREE.AmbientLight(0xffffff, 0.8));
const pointLight1 = new THREE.PointLight(THEMES[activeThemeKey].primary, 4, 60);
pointLight1.position.set(6, 8, 6);
scene.add(pointLight1);

const pointLight2 = new THREE.PointLight(THEMES[activeThemeKey].secondary, 4, 60);
pointLight2.position.set(-6, -4, -6);
scene.add(pointLight2);

const bhUniforms = {
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
    uCamPos: { value: camera.position.clone() },
    uCamTarget: { value: controls.target.clone() }
};
const raymarchMat = new THREE.ShaderMaterial({
    uniforms: bhUniforms,
    depthWrite: false,
    depthTest: false,
    vertexShader: `
        varying vec2 vUv;
        void main() {
            vUv = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
        }
    `,
    fragmentShader: `
        uniform float uTime;
        uniform vec2 uResolution;
        uniform vec3 uCamPos;
        uniform vec3 uCamTarget;
        varying vec2 vUv;

        float hash(vec3 p) {
            p = fract(p * 0.3183099 + 0.1);
            p *= 17.0;
            return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        float noise3D(vec3 x) {
            vec3 i = floor(x);
            vec3 f = fract(x);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
                mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
                    mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
                    mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
                f.z
            );
        }

        float fbm3D(vec3 p) {
            float v = 0.0;
            float a = 0.5;
            for (int i = 0; i < 5; i++) {
                v += a * noise3D(p);
                p = p * 2.04 + vec3(0.13, -0.17, 0.21);
                a *= 0.5;
            }
            return v;
        }

        vec3 toDiskSpace(vec3 p) {
            float tilt = -0.26;
            float c = cos(tilt), s = sin(tilt);
            return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z);
        }

        vec4 evalExactDiskHit(vec3 hitPos, float order) {
            float r = length(hitPos.xz);
            float rIn = 2.30;
            float rOut = 13.5;
            if (r < rIn || r > rOut) return vec4(0.0);

            float normR = (r - rIn) / (rOut - rIn);
            float angle = atan(hitPos.z, hitPos.x);

            float omega = 1.45 / (normR + 0.25);
            float theta = angle + uTime * omega + log(r) * 3.8;

            vec3 flowCoord = vec3(cos(theta) * (1.2 + normR * 2.8), sin(theta) * (1.2 + normR * 2.8), normR * 3.2 - uTime * 0.25);
            float warp = fbm3D(flowCoord);
            float smoothGas = fbm3D(flowCoord * 1.65 + vec3(warp * 1.4));

            float profile = mix(0.58, 1.0, smoothGas);
            float edgeFade = smoothstep(0.0, 0.07, normR) * pow(1.0 - normR, 1.65);

            float doppler = clamp(0.90 - 0.50 * (hitPos.x / 8.5), 0.36, 1.68);
            float orderAtten = (order < 0.5) ? 1.0 : 0.76;
            float alpha = clamp(edgeFade * profile * doppler * orderAtten, 0.0, 0.95);

            vec3 hotWhite = vec3(1.0, 0.97, 0.90);
            vec3 plasmaGold = vec3(1.0, 0.56, 0.15);
            vec3 lavaCrimson = vec3(0.76, 0.11, 0.015);
            vec3 deepEmber = vec3(0.20, 0.015, 0.005);

            vec3 col = mix(hotWhite, plasmaGold, smoothstep(0.0, 0.24, normR));
            col = mix(col, lavaCrimson, smoothstep(0.24, 0.62, normR));
            col = mix(col, deepEmber, smoothstep(0.62, 0.98, normR));
            col += hotWhite * exp(-normR * 13.0) * 0.65;

            return vec4(col * (1.3 * doppler), alpha);
        }
        vec3 renderSpace(vec3 dir) {
            vec3 col = vec3(0.003, 0.002, 0.008);
            float band = exp(-pow((dir.y * 1.35 + dir.x * 0.72 - 0.16) * 3.8, 2.0));
            float c1 = fbm3D(dir * 4.2 + vec3(1.5, 0.8, 2.1));
            float c2 = fbm3D(dir * 9.5 - vec3(0.7, 1.9, 0.4));
            vec3 neb = mix(vec3(0.12, 0.08, 0.25), vec3(0.78, 0.32, 0.08), c1 * c2 * 1.4);
            col += neb * band * (0.4 + 0.85 * c1);

            vec3 p1 = dir * 130.0;
            vec3 cell1 = floor(p1);
            vec3 local1 = fract(p1) - 0.5;
            float rnd1 = hash(cell1);
            if (rnd1 > 0.92) {
                vec3 offset = (vec3(hash(cell1 + 1.1), hash(cell1 + 2.2), hash(cell1 + 3.3)) - 0.5) * 0.6;
                float d = length(local1 - offset);
                float pointStar = exp(-d * d * 48.0);
                float twinkle = 0.75 + 0.25 * sin(uTime * 2.5 + rnd1 * 80.0);
                col += vec3(1.0, 0.96, 0.90) * pointStar * pow((rnd1 - 0.92) * 12.5, 1.5) * twinkle * 1.6;
            }

            vec3 p2 = dir * 240.0 + vec3(19.3);
            vec3 cell2 = floor(p2);
            vec3 local2 = fract(p2) - 0.5;
            float rnd2 = hash(cell2);
            if (rnd2 > 0.94) {
                float d2 = length(local2);
                float pointStar2 = exp(-d2 * d2 * 64.0);
                col += vec3(0.82, 0.88, 1.0) * pointStar2 * 0.85;
            }
            return col;
        }

        void main() {
            vec2 uv = (vUv - 0.5) * 2.0;
            uv.x *= uResolution.x / uResolution.y;

            vec3 forward = normalize(uCamTarget - uCamPos);
            vec3 right = normalize(cross(forward, vec3(0.0, 1.0, 0.0)));
            vec3 up = cross(right, forward);
            vec3 ro = uCamPos;
            vec3 rd = normalize(forward * 1.92 + uv.x * right + uv.y * up);

            vec3 p = ro;
            vec3 v = rd;
            vec3 prevQ = toDiskSpace(p);

            vec3 accumCol = vec3(0.0);
            float accumAlpha = 0.0;
            bool hitHorizon = false;
            float minR = 100.0;
            float hitOrder = 0.0;

            float rs = 1.5;
            vec3 L = cross(p, v);
            float h2 = dot(L, L);

            for (int i = 0; i < 180; i++) {
                float r = length(p);
                minR = min(minR, r);

                if (r <= rs * 1.005) {
                    hitHorizon = true;
                    break;
                }
                if (r > 35.0 && dot(p, v) > 0.0) break;

                float dt = clamp(0.055 * r, 0.035, 0.45);
                float r2 = r * r;
                float r5 = r2 * r2 * r;
                vec3 accel = -1.5 * rs * h2 * p / r5;

                v = normalize(v + accel * dt);
                p += v * dt;

                vec3 curQ = toDiskSpace(p);
                if (prevQ.y * curQ.y <= 0.0 && accumAlpha < 0.98) {
                    float tCross = abs(prevQ.y) / max(0.00001, abs(prevQ.y - curQ.y));
                    vec3 exactHit = mix(prevQ, curQ, tCross);
                    vec4 sampleCol = evalExactDiskHit(exactHit, hitOrder);
                    if (sampleCol.a > 0.001) {
                        accumCol += (1.0 - accumAlpha) * sampleCol.rgb * sampleCol.a;
                        accumAlpha += (1.0 - accumAlpha) * sampleCol.a;
                    }
                    hitOrder += 1.0;
                }
                prevQ = curQ;
            }

            vec3 finalCol = accumCol;

            if (!hitHorizon) {
                vec3 bg = renderSpace(v);
                vec3 planetPos = vec3(-2.65, 0.08, 2.5);
                vec3 oc = ro - planetPos;
                float b = dot(oc, rd);
                float c = dot(oc, oc) - 0.36 * 0.36;
                float disc = b * b - c;
                if (disc > 0.0) {
                    float tHit = -b - sqrt(disc);
                    if (tHit > 0.0) {
                        vec3 hitP = ro + rd * tHit;
                        vec3 nP = normalize(hitP - planetPos);
                        vec3 toDisk = normalize(-planetPos);
                        float rim = pow(max(0.0, dot(nP, toDisk)), 2.5);
                        bg = vec3(0.012, 0.012, 0.02) + vec3(1.0, 0.58, 0.28) * rim * 1.45;
                    }
                }
                finalCol += (1.0 - accumAlpha) * bg;
            }

            if (!hitHorizon) {
                float photonRing = exp(-pow((minR - rs * 1.015) * 26.0, 2.0));
                finalCol += vec3(1.0, 0.84, 0.62) * photonRing * 0.85;
            }

            finalCol = (finalCol * (2.51 * finalCol + 0.03)) / (finalCol * (2.43 * finalCol + 0.59) + 0.14);
            finalCol = clamp(finalCol, 0.0, 1.0);

            gl_FragColor = vec4(finalCol, 1.0);
        }
    `
});

const raymarchQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), raymarchMat);
raymarchQuad.frustumCulled = false;
scene.add(raymarchQuad);

function createGlowSpriteTexture() {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    g.addColorStop(0.28, 'rgba(255, 200, 120, 0.85)');
    g.addColorStop(0.68, 'rgba(255, 95, 15, 0.25)');
    g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
}

const plasmaSpriteTex = createGlowSpriteTexture();
const DISK_TILT = -0.26;
const DISK_NORMAL = new THREE.Vector3(Math.sin(DISK_TILT), Math.cos(DISK_TILT), 0).normalize();

// Flusso a spirale con caduta garantita verso l'orizzonte degli eventi (nessun loop infinito)
function getPlasmaFlowVelocity(pos, targetVec, extraInfall = 1.0) {
    const distFromPlane = pos.dot(DISK_NORMAL);
    const inPlane = pos.clone().addScaledVector(DISK_NORMAL, -distFromPlane);
    const r = Math.max(1.4, inPlane.length());
    const radialDir = inPlane.normalize();

    const tangentDir = new THREE.Vector3().crossVectors(DISK_NORMAL, radialDir).normalize();
    const orbitalSpeed = 7.4 / Math.sqrt(r);
    // Forte componente radiale crescente vicino all'orizzonte per evitare orbite infinite
    const infallSpeed = (2.15 * extraInfall) / Math.pow(r, 0.45);

    targetVec.copy(tangentDir).multiplyScalar(orbitalSpeed);
    targetVec.addScaledVector(radialDir, -infallSpeed);
    targetVec.addScaledVector(DISK_NORMAL, -distFromPlane * 2.8);
    return targetVec;
}

const _lCamDir = new THREE.Vector3();
const _lToObj = new THREE.Vector3();
const _lProj = new THREE.Vector3();
const _lPerp = new THREE.Vector3();

function computeLensedDisplayPosition(realPos, outPos) {
    const camDist = camera.position.length();
    _lCamDir.copy(camera.position).negate().normalize();
    _lToObj.copy(realPos).sub(camera.position);

    const depthAlongCam = _lToObj.dot(_lCamDir);
    _lProj.copy(_lCamDir).multiplyScalar(depthAlongCam);
    _lPerp.copy(_lToObj).sub(_lProj);
    const b = _lPerp.length();

    if (depthAlongCam > camDist) {
        const behindDist = depthAlongCam - camDist;
        const einsteinR = 2.42;
        const lensedB = Math.sqrt(b * b + einsteinR * einsteinR * Math.min(1.0, behindDist / 1.6));
        const perpDir = (b > 0.001) ? _lPerp.normalize() : new THREE.Vector3(0, 1, 0);

        outPos.copy(camera.position).add(_lProj).addScaledVector(perpDir, lensedB);
        return true;
    }

    outPos.copy(realPos);
    return false;
}

const MAX_PLASMA_PARTICLES = 5500;
const pPositions = new Float32Array(MAX_PLASMA_PARTICLES * 3);
const pDisplayPositions = new Float32Array(MAX_PLASMA_PARTICLES * 3);
const pColors = new Float32Array(MAX_PLASMA_PARTICLES * 3);
const pVelocities = new Float32Array(MAX_PLASMA_PARTICLES * 3);
const pLife = new Float32Array(MAX_PLASMA_PARTICLES);
let nextParticleIdx = 0;

const plasmaGeo = new THREE.BufferGeometry();
plasmaGeo.setAttribute('position', new THREE.BufferAttribute(pDisplayPositions, 3));
plasmaGeo.setAttribute('color', new THREE.BufferAttribute(pColors, 3));

const plasmaPoints = new THREE.Points(
    plasmaGeo,
    new THREE.PointsMaterial({
        size: 0.22, map: plasmaSpriteTex, vertexColors: true,
        transparent: true, opacity: 0.9, depthWrite: false, depthTest: false,
        blending: THREE.AdditiveBlending
    })
);
plasmaPoints.renderOrder = 10;
scene.add(plasmaPoints);

function emitPlasmaParticle(pos, vel, heat, initialLife = 1.0) {
    const idx = nextParticleIdx;
    nextParticleIdx = (nextParticleIdx + 1) % MAX_PLASMA_PARTICLES;

    pPositions[idx * 3] = pos.x;
    pPositions[idx * 3 + 1] = pos.y;
    pPositions[idx * 3 + 2] = pos.z;

    pDisplayPositions[idx * 3] = pos.x;
    pDisplayPositions[idx * 3 + 1] = pos.y;
    pDisplayPositions[idx * 3 + 2] = pos.z;

    pVelocities[idx * 3] = vel.x;
    pVelocities[idx * 3 + 1] = vel.y;
    pVelocities[idx * 3 + 2] = vel.z;

    pColors[idx * 3] = initialLife;
    pColors[idx * 3 + 1] = initialLife * (0.52 + 0.45 * heat);
    pColors[idx * 3 + 2] = initialLife * (0.12 + 0.78 * heat);
    pLife[idx] = initialLife;
}

// --- CORPI SPAGHETTIZZABILI A FILAMENTO CURVO ---
const activeSpawnedBodies = new Array();
const FILAMENT_NODES = 26;

function spawnInfallingBody(worldPoint) {
    // Crea un filamento curvo continuo formato da 26 nodi che si stirano lungo l'orbita
    const nodes = new Array();
    const initialVel = getPlasmaFlowVelocity(worldPoint, new THREE.Vector3(), 1.15);

    for (let k = 0; k < FILAMENT_NODES; k++) {
        const offsetBack = initialVel.clone().normalize().multiplyScalar(-k * 0.012);
        const p = worldPoint.clone().add(offsetBack);
        nodes.push({
            pos: p,
            vel: initialVel.clone(),
            active: true
        });
    }

    const linePositions = new Float32Array((FILAMENT_NODES - 1) * 2 * 3);
    const lineColors = new Float32Array((FILAMENT_NODES - 1) * 2 * 3);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
    lineGeo.setAttribute('color', new THREE.BufferAttribute(lineColors, 3));

    const lineMat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 1.0,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending
    });

    const filamentMesh = new THREE.LineSegments(lineGeo, lineMat);
    filamentMesh.renderOrder = 12;
    filamentMesh.frustumCulled = false;
    scene.add(filamentMesh);

    // Nucleo brillante iniziale che svanisce man mano che il corpo si spaghettizza
    const headMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 20, 20),
        new THREE.MeshBasicMaterial({ color: 0xfff8e7, transparent: true, opacity: 1.0, depthTest: false })
    );
    headMesh.position.copy(worldPoint);
    headMesh.renderOrder = 13;
    scene.add(headMesh);

    activeSpawnedBodies.push({
        nodes: nodes,
        filamentMesh: filamentMesh,
        headMesh: headMesh,
        massIntegrity: 1.0,
        age: 0
    });

    if (isAudioPlaying && audioCtx && filterNode) {
        filterNode.frequency.setValueAtTime(380, audioCtx.currentTime);
        filterNode.frequency.exponentialRampToValueAtTime(95, audioCtx.currentTime + 0.9);
    }
}

let pointerDownPos = { x: 0, y: 0 };
const raycaster = new THREE.Raycaster();
const ndcMouse = new THREE.Vector2();
const spawnPlane = new THREE.Plane();

renderer.domElement.addEventListener('pointerdown', (e) => {
    pointerDownPos = { x: e.clientX, y: e.clientY };
});

renderer.domElement.addEventListener('pointerup', (e) => {
    if (!raymarchQuad.visible) return;
    if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) return;

    ndcMouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    ndcMouse.y = -(e.clientY / window.innerHeight) * 2 + 1;

    raycaster.setFromCamera(ndcMouse, camera);
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);
    const blendedNormal = camDir.negate().lerp(DISK_NORMAL, 0.55).normalize();
    spawnPlane.setFromNormalAndCoplanarPoint(blendedNormal, new THREE.Vector3(0, 0, 0));

    const hitPoint = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(spawnPlane, hitPoint)) {
        if (hitPoint.length() < 2.4) hitPoint.normalize().multiplyScalar(2.9);
        if (hitPoint.length() > 11.5) hitPoint.normalize().multiplyScalar(10.5);
        spawnInfallingBody(hitPoint);
    }
});

const GRID_SIZE = 14;
const SEGMENTS = 85;
const surfaceGeo = new THREE.PlaneGeometry(GRID_SIZE, GRID_SIZE, SEGMENTS, SEGMENTS);
surfaceGeo.rotateX(-Math.PI / 2);

const colorsArray = new Float32Array(surfaceGeo.attributes.position.count * 3);
surfaceGeo.setAttribute('color', new THREE.BufferAttribute(colorsArray, 3));

const surfaceMesh = new THREE.Mesh(
    surfaceGeo,
    new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.35, metalness: 0.25 })
);
surfaceMesh.visible = false;
scene.add(surfaceMesh);

const wireframeMesh = new THREE.Mesh(
    surfaceGeo,
    new THREE.MeshBasicMaterial({ color: 0xffaa00, wireframe: true, transparent: true, opacity: 0.22 })
);
wireframeMesh.visible = false;
scene.add(wireframeMesh);

const PRESETS = {
    blackHole: "-4.0 / (Math.sqrt(x*x + z*z) + 0.45)",
    wave: "Math.sin(x*0.8 + t) * Math.cos(z*0.8 - t) * 1.5",
    sombrero: "Math.sin(Math.sqrt(x*x + z*z)*1.2 - t*1.5) * 2.2 / (Math.sqrt(x*x + z*z)*0.5 + 1.0)",
    saddle: "(x*x - z*z) * 0.06 * Math.cos(t * 0.8)"
};

let compiledFormula = null;
let animTime = 0;
let timeSpeed = 1.0;
let isMathPlaying = true;
let currentPresetKey = 'blackHole';

function compileMathFormula(str) {
    try {
        const fn = new Function('x', 'z', 't', `try { const r = ${str}; return (isNaN(r) || !isFinite(r)) ? 0 : r; } catch(e) { return 0; }`);
        fn(0, 0, 0);
        compiledFormula = fn;
        const badge = document.getElementById('mathStatus');
        if (badge) badge.textContent = 'Attivo';
    } catch (e) {
        const badge = document.getElementById('mathStatus');
        if (badge) badge.textContent = 'Errore Formula';
    }
}
compileMathFormula(PRESETS.blackHole);

let audioCtx = null;
let oscSub1 = null;
let oscSub2 = null;
let filterNode = null;
let masterGain = null;
let isAudioPlaying = false;

function toggleAudio(enable) {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        masterGain = audioCtx.createGain();
        masterGain.gain.value = 0.22;
        filterNode = audioCtx.createBiquadFilter();
        filterNode.type = 'lowpass';
        filterNode.frequency.value = 140;
        filterNode.Q.value = 5.0;
        filterNode.connect(masterGain);
        masterGain.connect(audioCtx.destination);
    }

    if (enable && !isAudioPlaying) {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        oscSub1 = audioCtx.createOscillator();
        oscSub2 = audioCtx.createOscillator();
        oscSub1.type = 'sawtooth';
        oscSub2.type = 'triangle';
        oscSub1.frequency.value = 36;
        oscSub2.frequency.value = 36.5;
        oscSub1.connect(filterNode);
        oscSub2.connect(filterNode);
        oscSub1.start();
        oscSub2.start();
        isAudioPlaying = true;
    } else if (!enable && isAudioPlaying) {
        if (oscSub1) { oscSub1.stop(); oscSub1.disconnect(); }
        if (oscSub2) { oscSub2.stop(); oscSub2.disconnect(); }
        isAudioPlaying = false;
    }
}

document.getElementById('themeSelect')?.addEventListener('change', (e) => {
    activeThemeKey = e.target.value;
    document.documentElement.setAttribute('data-theme', activeThemeKey);
    const t = THEMES[activeThemeKey];
    scene.background.set(t.bg);
    pointLight1.color.set(t.primary);
    pointLight2.color.set(t.secondary);
});

document.getElementById('presetSelect')?.addEventListener('change', (e) => {
    currentPresetKey = e.target.value;
    const fInput = document.getElementById('formulaInput');
    if (PRESETS[currentPresetKey]) {
        if (fInput) fInput.value = PRESETS[currentPresetKey];
        compileMathFormula(PRESETS[currentPresetKey]);
    }
    const isBH = currentPresetKey === 'blackHole';
    raymarchQuad.visible = isBH;
    plasmaPoints.visible = isBH;
    surfaceMesh.visible = !isBH;
    wireframeMesh.visible = !isBH;
    if (!isBH) {
        camera.position.set(0, 6.5, 13.5);
        controls.target.set(0, 0, 0);
    } else {
        camera.position.set(-2.4, 1.15, 11.0);
        controls.target.set(1.9, -0.05, 0);
    }
});

document.getElementById('formulaInput')?.addEventListener('input', (e) => compileMathFormula(e.target.value));

document.getElementById('speedRange')?.addEventListener('input', (e) => {
    timeSpeed = parseFloat(e.target.value);
    const sv = document.getElementById('speedVal');
    if (sv) sv.textContent = timeSpeed.toFixed(1) + 'x';
});

document.getElementById('playPauseMathBtn')?.addEventListener('click', () => {
    isMathPlaying = !isMathPlaying;
    const btn = document.getElementById('playPauseMathBtn');
    if (btn) btn.textContent = isMathPlaying ? 'Pausa Animazione' : 'Riproduci Animazione';
});

document.getElementById('resetCameraBtn')?.addEventListener('click', () => {
    if (currentPresetKey === 'blackHole') {
        camera.position.set(-2.4, 1.15, 11.0);
        controls.target.set(1.9, -0.05, 0);
    } else {
        camera.position.set(0, 6.5, 13.5);
        controls.target.set(0, 0, 0);
    }
});

document.getElementById('audioToggle')?.addEventListener('change', (e) => toggleAudio(e.target.checked));

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    bhUniforms.uResolution.value.set(window.innerWidth, window.innerHeight);
});

const clock = new THREE.Clock();
const _tmpFlow = new THREE.Vector3();
const _tmpPPos = new THREE.Vector3();
const _tmpDispPos = new THREE.Vector3();
const _dispA = new THREE.Vector3();
const _dispB = new THREE.Vector3();

function animate() {
    requestAnimationFrame(animate);
    const delta = Math.min(clock.getDelta(), 0.05);
    const dt = isMathPlaying ? delta * timeSpeed : 0;
    animTime += dt;

    controls.update();

    if (raymarchQuad.visible) {
        bhUniforms.uTime.value = animTime;
        bhUniforms.uCamPos.value.copy(camera.position);
        bhUniforms.uCamTarget.value.copy(controls.target);

        for (let i = activeSpawnedBodies.length - 1; i >= 0; i--) {
            const b = activeSpawnedBodies[i];
            if (dt > 0) b.age += dt;

            let activeNodesCount = 0;
            const lPos = b.filamentMesh.geometry.attributes.position.array;
            const lCol = b.filamentMesh.geometry.attributes.color.array;

            for (let k = 0; k < FILAMENT_NODES; k++) {
                const node = b.nodes[k];
                if (!node.active) continue;

                const r = node.pos.length();
                if (r <= 1.56 || b.massIntegrity <= 0.02) {
                    node.active = false;
                    continue;
                }
                activeNodesCount++;

                if (dt > 0) {
                    // Gradiente mareale: la testa (k=0) cade piu' velocemente della coda (k=25), stirando il filamento lungo la curva!
                    const tidalGrad = 1.38 - (k / FILAMENT_NODES) * 0.58;
                    getPlasmaFlowVelocity(node.pos, _tmpFlow, tidalGrad);
                    node.vel.lerp(_tmpFlow, Math.min(1.0, dt * 4.5));
                    node.pos.addScaledVector(node.vel, dt);

                    // Rilascia particelle fini che si dissolvono mentre il corpo si disgrega
                    if (k % 3 === 0 && Math.random() < 0.75 * b.massIntegrity) {
                        const heat = Math.max(0, Math.min(1, 1.0 - (r - 1.55) / 6.5));
                        const jitter = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.08);
                        emitPlasmaParticle(node.pos.clone().add(jitter), _tmpFlow.clone().multiplyScalar(0.9), heat, 0.75 * b.massIntegrity);
                    }
                }
            }

            // Dissoluzione progressiva man mano che si avvicina all'orizzonte degli eventi
            const headNode = b.nodes.find(n => n.active);
            if (!headNode || activeNodesCount < 2 || b.massIntegrity <= 0.02) {
                scene.remove(b.filamentMesh);
                scene.remove(b.headMesh);
                b.filamentMesh.geometry.dispose();
                b.filamentMesh.material.dispose();
                b.headMesh.material.dispose();
                activeSpawnedBodies.splice(i, 1);
                continue;
            }

            const headR = headNode.pos.length();
            if (dt > 0) {
                // Piu' e' vicino all'orizzonte, piu' rapidamente la materia si dissolve nel disco
                const dissolveRate = 0.24 + Math.pow(Math.max(0, 4.2 / Math.max(1.56, headR)), 1.8) * 0.16;
                b.massIntegrity = Math.max(0, b.massIntegrity - dt * dissolveRate);
            }

            // Aggiorna la sferetta di testa (che si rimpicciolisce e svanisce man mano che si spaghettizza)
            computeLensedDisplayPosition(headNode.pos, _tmpDispPos);
            b.headMesh.position.copy(_tmpDispPos);
            const headScale = Math.max(0.01, Math.pow(b.massIntegrity, 1.4));
            b.headMesh.scale.setScalar(headScale);
            b.headMesh.material.opacity = Math.pow(b.massIntegrity, 1.2);

            // Disegna il filamento curvo spaghettizzato con lensing gravitazionale
            let ptr = 0;
            const heat = Math.max(0, Math.min(1, 1.0 - (headR - 1.55) / 6.5));
            for (let k = 0; k < FILAMENT_NODES - 1; k++) {
                const n1 = b.nodes[k];
                const n2 = b.nodes[k + 1];
                if (!n1.active || !n2.active) {
                    lPos[ptr] = lPos[ptr + 1] = lPos[ptr + 2] = 9999;
                    lPos[ptr + 3] = lPos[ptr + 4] = lPos[ptr + 5] = 9999;
                    ptr += 6;
                    continue;
                }

                computeLensedDisplayPosition(n1.pos, _dispA);
                computeLensedDisplayPosition(n2.pos, _dispB);

                lPos[ptr] = _dispA.x; lPos[ptr + 1] = _dispA.y; lPos[ptr + 2] = _dispA.z;
                lPos[ptr + 3] = _dispB.x; lPos[ptr + 4] = _dispB.y; lPos[ptr + 5] = _dispB.z;

                const tailFade1 = (1.0 - k / FILAMENT_NODES) * b.massIntegrity;
                const tailFade2 = (1.0 - (k + 1) / FILAMENT_NODES) * b.massIntegrity;

                lCol[ptr] = tailFade1;
                lCol[ptr + 1] = tailFade1 * (0.65 + 0.3 * heat);
                lCol[ptr + 2] = tailFade1 * (0.25 + 0.6 * heat);

                lCol[ptr + 3] = tailFade2;
                lCol[ptr + 4] = tailFade2 * (0.65 + 0.3 * heat);
                lCol[ptr + 5] = tailFade2 * (0.25 + 0.6 * heat);
                ptr += 6;
            }
            b.filamentMesh.geometry.attributes.position.needsUpdate = true;
            b.filamentMesh.geometry.attributes.color.needsUpdate = true;
        }
        for (let i = 0; i < MAX_PLASMA_PARTICLES; i++) {
            if (pLife[i] <= 0) continue;

            _tmpPPos.set(pPositions[i * 3], pPositions[i * 3 + 1], pPositions[i * 3 + 2]);
            const r = _tmpPPos.length();

            if (r <= 1.56 || pLife[i] <= 0.02) {
                pLife[i] = 0;
                pDisplayPositions[i * 3] = 9999;
                continue;
            }

            if (dt > 0) {
                getPlasmaFlowVelocity(_tmpPPos, _tmpFlow, 1.2);
                const blend = Math.min(1.0, dt * 4.8);
                pVelocities[i * 3] += (_tmpFlow.x - pVelocities[i * 3]) * blend;
                pVelocities[i * 3 + 1] += (_tmpFlow.y - pVelocities[i * 3 + 1]) * blend;
                pVelocities[i * 3 + 2] += (_tmpFlow.z - pVelocities[i * 3 + 2]) * blend;

                _tmpPPos.x += pVelocities[i * 3] * dt;
                _tmpPPos.y += pVelocities[i * 3 + 1] * dt;
                _tmpPPos.z += pVelocities[i * 3 + 2] * dt;

                pPositions[i * 3] = _tmpPPos.x;
                pPositions[i * 3 + 1] = _tmpPPos.y;
                pPositions[i * 3 + 2] = _tmpPPos.z;

                // Dissoluzione piu' rapida vicino all'orizzonte degli eventi
                const horizonFade = (r < 2.2) ? 1.15 : 0.45;
                pLife[i] -= dt * horizonFade;
            }

            computeLensedDisplayPosition(_tmpPPos, _tmpDispPos);
            pDisplayPositions[i * 3] = _tmpDispPos.x;
            pDisplayPositions[i * 3 + 1] = _tmpDispPos.y;
            pDisplayPositions[i * 3 + 2] = _tmpDispPos.z;

            const fade = Math.max(0, pLife[i]);
            pColors[i * 3] = fade;
            pColors[i * 3 + 1] = fade * 0.62;
            pColors[i * 3 + 2] = fade * 0.22;
        }
        plasmaGeo.attributes.position.needsUpdate = true;
        plasmaGeo.attributes.color.needsUpdate = true;
    }

    let avgEnergy = 0;
    if (surfaceMesh.visible && compiledFormula) {
        const pos = surfaceGeo.attributes.position;
        const col = surfaceGeo.attributes.color;
        const c1 = new THREE.Color(THEMES[activeThemeKey].primary);
        const c2 = new THREE.Color(THEMES[activeThemeKey].secondary);

        for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i);
            const z = pos.getZ(i);
            const y = compiledFormula(x, z, animTime);
            pos.setY(i, y);
            avgEnergy += Math.abs(y);

            const mix = Math.max(0, Math.min(1, (y + 2) / 4));
            const c = c1.clone().lerp(c2, mix);
            col.setXYZ(i, c.r, c.g, c.b);
        }
        avgEnergy /= pos.count;
        pos.needsUpdate = true;
        col.needsUpdate = true;
        surfaceGeo.computeVertexNormals();
    }

    if (isAudioPlaying && audioCtx && oscSub1 && filterNode) {
        const camDist = camera.position.length();
        const proximity = Math.max(0, Math.min(1, 18 / Math.max(4, camDist)));
        if (currentPresetKey === 'blackHole') {
            oscSub1.frequency.setTargetAtTime(34 + proximity * 14, audioCtx.currentTime, 0.1);
            filterNode.frequency.setTargetAtTime(85 + proximity * 210 + Math.sin(animTime * 1.8) * 25, audioCtx.currentTime, 0.1);
        } else {
            oscSub1.frequency.setTargetAtTime(95 + avgEnergy * 70, audioCtx.currentTime, 0.1);
            filterNode.frequency.setTargetAtTime(240 + avgEnergy * 450, audioCtx.currentTime, 0.1);
        }
    }

    renderer.render(scene, camera);
}

animate();
