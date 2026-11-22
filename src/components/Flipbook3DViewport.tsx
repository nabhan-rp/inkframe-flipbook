import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { renderComicPageToCanvas } from '../lib/comicRenderer';
import type { AppLang, BookCustomization, ComicPageData, TransitionStyle } from '../types/comic';

interface Flipbook3DViewportProps {
  bookTitle: string;
  leftPage: ComicPageData | null;
  rightPage: ComicPageData | null;
  lang: AppLang;
  flipTrigger: { dir: 'next' | 'prev'; seq: number } | null;
  customization?: BookCustomization;
  isTitleShowcase?: boolean;
  isFullscreenZoom?: boolean;
  onFlipNext?: () => void;
  onFlipPrev?: () => void;
}

const _raycaster = new THREE.Raycaster();
const _pointer = new THREE.Vector2();

function createDeskWoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1E1B18';
  ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 3) {
    const shade = 26 + Math.sin(y * 0.08) * 5 + Math.cos(y * 0.23) * 3;
    ctx.fillStyle = `rgb(${shade + 4}, ${shade}, ${shade - 3})`;
    ctx.fillRect(0, y, 512, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 20, 128, 128, 125);
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.65, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function Flipbook3DViewport({
  bookTitle,
  leftPage,
  rightPage,
  lang,
  flipTrigger,
  customization,
  isTitleShowcase = false,
  isFullscreenZoom = false,
  onFlipNext,
  onFlipPrev,
}: Flipbook3DViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const callbacksRef = useRef({ onFlipNext, onFlipPrev });
  callbacksRef.current = { onFlipNext, onFlipPrev };

  const pagesRef = useRef({ bookTitle, leftPage, rightPage, lang, customization });
  pagesRef.current = { bookTitle, leftPage, rightPage, lang, customization };

  const materialsRef = useRef<{
    coverMat: THREE.MeshStandardMaterial;
    spineMat: THREE.MeshStandardMaterial;
    paperEdgeMat: THREE.MeshStandardMaterial;
    brassMat: THREE.MeshStandardMaterial;
  } | null>(null);

  const texturesRef = useRef<{
    leftCanvas: HTMLCanvasElement;
    rightCanvas: HTMLCanvasElement;
    flipFrontCanvas: HTMLCanvasElement;
    flipBackCanvas: HTMLCanvasElement;
    leftTex: THREE.CanvasTexture;
    rightTex: THREE.CanvasTexture;
    flipFrontTex: THREE.CanvasTexture;
    flipBackTex: THREE.CanvasTexture;
  } | null>(null);

  const activeTransition: TransitionStyle =
    rightPage?.transitionStyle ||
    leftPage?.transitionStyle ||
    customization?.transitionStyle ||
    'curl-classic';

  const animStateRef = useRef({
    flipping: false,
    dir: 'next' as 'next' | 'prev',
    transitionStyle: activeTransition,
    progress: 0,
    targetProgress: 0,
    showcaseAngle: 0,
    isShowcase: isTitleShowcase,
    isFullscreenZoom,
    zoomTransition: 0,
    prevFullscreenZoom: isFullscreenZoom,
  });
  animStateRef.current.isShowcase = isTitleShowcase;
  animStateRef.current.transitionStyle = activeTransition;
  if (animStateRef.current.prevFullscreenZoom !== isFullscreenZoom) {
    animStateRef.current.prevFullscreenZoom = isFullscreenZoom;
    animStateRef.current.isFullscreenZoom = isFullscreenZoom;
    animStateRef.current.zoomTransition = 1;
  }

  // Update 3D book hardcover & spine colors live when customization changes
  useEffect(() => {
    const mats = materialsRef.current;
    if (!mats) return;
    mats.coverMat.color.set(customization?.coverColor || '#24262C');
    mats.spineMat.color.set(customization?.spineColor || '#1B1D22');
    mats.paperEdgeMat.color.set(customization?.paperColor || '#EBE3D3');
    mats.brassMat.color.set(customization?.accentColor || '#C59B47');
  }, [customization]);

  // Update page CanvasTextures whenever active pages, language, or customization change
  useEffect(() => {
    const texPack = texturesRef.current;
    if (!texPack) return;

    let cancelled = false;
    (async () => {
      await Promise.all([
        renderComicPageToCanvas(
          texPack.leftCanvas,
          leftPage,
          bookTitle,
          lang,
          'left',
          customization,
        ),
        renderComicPageToCanvas(
          texPack.rightCanvas,
          rightPage,
          bookTitle,
          lang,
          'right',
          customization,
        ),
        renderComicPageToCanvas(
          texPack.flipFrontCanvas,
          rightPage,
          bookTitle,
          lang,
          'right',
          customization,
        ),
        renderComicPageToCanvas(
          texPack.flipBackCanvas,
          leftPage,
          bookTitle,
          lang,
          'left',
          customization,
        ),
      ]);
      if (cancelled) return;
      texPack.leftTex.needsUpdate = true;
      texPack.rightTex.needsUpdate = true;
      texPack.flipFrontTex.needsUpdate = true;
      texPack.flipBackTex.needsUpdate = true;
    })();

    return () => {
      cancelled = true;
    };
  }, [bookTitle, leftPage, rightPage, lang, customization]);

  // Trigger physical page flip arc
  useEffect(() => {
    if (!flipTrigger) return;
    animStateRef.current.flipping = true;
    animStateRef.current.dir = flipTrigger.dir;
    animStateRef.current.progress = 0;
    animStateRef.current.targetProgress = 1;
  }, [flipTrigger]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x17181c);
    scene.fog = new THREE.FogExp2(0x17181c, 0.042);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 60);
    camera.position.set(0, 6.2, 6.4);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    // Three-point warm/cool studio lighting
    const hemiLight = new THREE.HemisphereLight(0xdbe6f6, 0x2b241d, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.9);
    keyLight.position.set(-4.2, 8.5, 4.5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -5.5;
    keyLight.shadow.camera.right = 5.5;
    keyLight.shadow.camera.top = 5.5;
    keyLight.shadow.camera.bottom = -5.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xa3c1e8, 0.75);
    rimLight.position.set(4.5, 4.5, -5.5);
    scene.add(rimLight);

    // Desk Surface + Contact Shadow
    const deskTex = createDeskWoodTexture();
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    deskTex.anisotropy = maxAniso;

    const deskMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 24),
      new THREE.MeshStandardMaterial({
        map: deskTex,
        roughness: 0.76,
        metalness: 0.06,
      }),
    );
    deskMesh.rotation.x = -Math.PI / 2;
    deskMesh.position.y = 0;
    deskMesh.receiveShadow = true;
    scene.add(deskMesh);

    const shadowTex = createContactShadowTexture();
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(7.6, 5.8),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
      }),
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.set(0, 0.02, 0.15);
    scene.add(contactShadow);

    // Composite Studio Props (Desk Lamp + Inkwell & Fountain Pen)
    const propsGroup = new THREE.Group();
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xc59b47,
      metalness: 0.88,
      roughness: 0.24,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x262930,
      metalness: 0.65,
      roughness: 0.48,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x2e3b46,
      metalness: 0.15,
      roughness: 0.14,
      transparent: true,
      opacity: 0.85,
    });

    // Brass Architect Desk Lamp (5 parts, bottom-center grounded at y=0)
    const lampGroup = new THREE.Group();
    const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.54, 0.14, 24), darkMetalMat);
    lampBase.position.y = 0.07;
    lampBase.castShadow = true;
    const lampCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.24, 16), brassMat);
    lampCollar.position.y = 0.24;
    const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.9, 12), brassMat);
    lampStem.position.set(0.18, 1.12, 0.1);
    lampStem.rotation.z = -0.22;
    lampStem.castShadow = true;
    const lampShade = new THREE.Mesh(new THREE.ConeGeometry(0.48, 0.65, 24), darkMetalMat);
    lampShade.position.set(0.55, 1.9, 0.25);
    lampShade.rotation.z = -0.7;
    lampShade.castShadow = true;
    const lampBulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 16, 12),
      new THREE.MeshStandardMaterial({
        color: 0xfff3d4,
        emissive: 0xffc66b,
        emissiveIntensity: 1.6,
        roughness: 0.2,
      }),
    );
    lampBulb.position.set(0.62, 1.82, 0.28);
    lampGroup.add(lampBase, lampCollar, lampStem, lampShade, lampBulb);
    lampGroup.position.set(-4.35, 0, -2.05);
    propsGroup.add(lampGroup);

    // Inkwell + Fountain Pen (4 parts, grounded at y=0)
    const inkGroup = new THREE.Group();
    const inkBody = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.34, 8), glassMat);
    inkBody.position.y = 0.17;
    inkBody.castShadow = true;
    const inkCap = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.14, 16), brassMat);
    inkCap.position.y = 0.4;
    const penBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.045, 1.15, 12), darkMetalMat);
    penBarrel.rotation.z = Math.PI / 2;
    penBarrel.rotation.y = 0.35;
    penBarrel.position.set(0.45, 0.045, 0.45);
    penBarrel.castShadow = true;
    const penNib = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.18, 8), brassMat);
    penNib.rotation.z = -Math.PI / 2;
    penNib.rotation.y = 0.35;
    penNib.position.set(1.06, 0.045, 0.23);
    inkGroup.add(inkBody, inkCap, penBarrel, penNib);
    inkGroup.position.set(3.85, 0, -1.65);
    propsGroup.add(inkGroup);
    scene.add(propsGroup);

    // Composite 3D Open Hardcover Book
    const pageW = 2.65;
    const pageH = 3.55;
    const bookGroup = new THREE.Group();
    bookGroup.position.set(0, 0.08, 0.2);
    bookGroup.rotation.x = -Math.PI / 2 + 0.18;

    const initCustom = pagesRef.current.customization;
    const coverMat = new THREE.MeshStandardMaterial({
      color: initCustom?.coverColor || 0x24262c,
      roughness: 0.78,
      metalness: 0.08,
    });
    const paperEdgeMat = new THREE.MeshStandardMaterial({
      color: initCustom?.paperColor || 0xebe3d3,
      roughness: 0.9,
      metalness: 0.0,
    });
    const spineMat = new THREE.MeshStandardMaterial({
      color: initCustom?.spineColor || 0x1b1d22,
      roughness: 0.55,
      metalness: 0.1,
    });
    if (initCustom?.accentColor) {
      brassMat.color.set(initCustom.accentColor);
    }
    materialsRef.current = { coverMat, spineMat, paperEdgeMat, brassMat };

    const leftBoard = new THREE.Mesh(new THREE.BoxGeometry(pageW + 0.16, pageH + 0.2, 0.08), coverMat);
    leftBoard.position.set(-pageW / 2 - 0.12, 0, -0.14);
    leftBoard.castShadow = true;
    leftBoard.receiveShadow = true;

    const rightBoard = new THREE.Mesh(new THREE.BoxGeometry(pageW + 0.16, pageH + 0.2, 0.08), coverMat);
    rightBoard.position.set(pageW / 2 + 0.12, 0, -0.14);
    rightBoard.castShadow = true;
    rightBoard.receiveShadow = true;

    const spineMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, pageH + 0.2, 16, 1, false, Math.PI, Math.PI),
      spineMat,
    );
    spineMesh.position.set(0, 0, -0.14);
    spineMesh.castShadow = true;

    // Brass corner clasps
    const claspGeo = new THREE.BoxGeometry(0.24, 0.24, 0.1);
    [
      [-pageW - 0.1, pageH / 2 + 0.02],
      [-pageW - 0.1, -pageH / 2 - 0.02],
      [pageW + 0.1, pageH / 2 + 0.02],
      [pageW + 0.1, -pageH / 2 - 0.02],
    ].forEach(([cx, cy]) => {
      const clasp = new THREE.Mesh(claspGeo, brassMat);
      clasp.position.set(cx, cy, -0.14);
      bookGroup.add(clasp);
    });

    const leftStack = new THREE.Mesh(new THREE.BoxGeometry(pageW, pageH, 0.14), paperEdgeMat);
    leftStack.position.set(-pageW / 2 - 0.05, 0, -0.02);
    leftStack.receiveShadow = true;

    const rightStack = new THREE.Mesh(new THREE.BoxGeometry(pageW, pageH, 0.14), paperEdgeMat);
    rightStack.position.set(pageW / 2 + 0.05, 0, -0.02);
    rightStack.receiveShadow = true;

    bookGroup.add(leftBoard, rightBoard, spineMesh, leftStack, rightStack);

    // Dynamic Page Textures
    const leftCanvas = document.createElement('canvas');
    const rightCanvas = document.createElement('canvas');
    const flipFrontCanvas = document.createElement('canvas');
    const flipBackCanvas = document.createElement('canvas');

    const makeTex = (c: HTMLCanvasElement) => {
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAniso;
      return tex;
    };
    const leftTex = makeTex(leftCanvas);
    const rightTex = makeTex(rightCanvas);
    const flipFrontTex = makeTex(flipFrontCanvas);
    const flipBackTex = makeTex(flipBackCanvas);

    texturesRef.current = {
      leftCanvas,
      rightCanvas,
      flipFrontCanvas,
      flipBackCanvas,
      leftTex,
      rightTex,
      flipFrontTex,
      flipBackTex,
    };

    const pageGeo = new THREE.PlaneGeometry(pageW, pageH, 24, 10);
    const leftPageMesh = new THREE.Mesh(
      pageGeo,
      new THREE.MeshStandardMaterial({ map: leftTex, roughness: 0.85, metalness: 0.02 }),
    );
    leftPageMesh.position.set(-pageW / 2 - 0.05, 0, 0.06);
    leftPageMesh.receiveShadow = true;
    leftPageMesh.layers.enable(1);
    leftPageMesh.userData.side = 'left';

    const rightPageMesh = new THREE.Mesh(
      pageGeo,
      new THREE.MeshStandardMaterial({ map: rightTex, roughness: 0.85, metalness: 0.02 }),
    );
    rightPageMesh.position.set(pageW / 2 + 0.05, 0, 0.06);
    rightPageMesh.receiveShadow = true;
    rightPageMesh.layers.enable(1);
    rightPageMesh.userData.side = 'right';

    // Animated Page-Curl Turning Mesh (pivoted at spine x=0)
    const flipSegX = 28;
    const flipSegY = 10;
    const flipGeo = new THREE.PlaneGeometry(pageW, pageH, flipSegX, flipSegY);
    flipGeo.translate(pageW / 2, 0, 0); // pivot at spine x=0
    const basePositions = Float32Array.from(flipGeo.attributes.position.array as Float32Array);

    const flipMatFront = new THREE.MeshStandardMaterial({
      map: flipFrontTex,
      roughness: 0.82,
      metalness: 0.02,
      side: THREE.FrontSide,
    });
    const flipMatBack = new THREE.MeshStandardMaterial({
      map: flipBackTex,
      roughness: 0.82,
      metalness: 0.02,
      side: THREE.BackSide,
    });

    const flipPivot = new THREE.Group();
    flipPivot.position.set(0, 0, 0.08);
    flipPivot.visible = false;
    const flipFrontMesh = new THREE.Mesh(flipGeo, flipMatFront);
    const flipBackMesh = new THREE.Mesh(flipGeo, flipMatBack);
    flipFrontMesh.castShadow = true;
    flipPivot.add(flipFrontMesh, flipBackMesh);

    bookGroup.add(leftPageMesh, rightPageMesh, flipPivot);
    scene.add(bookGroup);

    // Initial render of textures
    const initP = pagesRef.current;
    void Promise.all([
      renderComicPageToCanvas(
        leftCanvas,
        initP.leftPage,
        initP.bookTitle,
        initP.lang,
        'left',
        initP.customization,
      ),
      renderComicPageToCanvas(
        rightCanvas,
        initP.rightPage,
        initP.bookTitle,
        initP.lang,
        'right',
        initP.customization,
      ),
    ]).then(() => {
      leftTex.needsUpdate = true;
      rightTex.needsUpdate = true;
    });

    // Camera Orbit Controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.target.set(0, 0.4, 0.25);
    controls.minDistance = 4.2;
    controls.maxDistance = 11.5;
    controls.minPolarAngle = 0.22;
    controls.maxPolarAngle = Math.PI / 2.25;
    controls.minAzimuthAngle = -Math.PI / 4;
    controls.maxAzimuthAngle = Math.PI / 4;
    controls.update();

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycast click & hover on left/right book pages
    _raycaster.layers.set(1);
    let pointerDownPos = { x: 0, y: 0 };

    const updatePointer = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
      if (dist > 8) return; // ignore orbit drags
      updatePointer(ev);
      _raycaster.setFromCamera(_pointer, camera);
      const hits = _raycaster.intersectObjects([leftPageMesh, rightPageMesh], false);
      if (hits.length > 0) {
        const side = hits[0].object.userData.side;
        if (side === 'right') callbacksRef.current.onFlipNext?.();
        else if (side === 'left') callbacksRef.current.onFlipPrev?.();
      }
    };

    let lastHoverCheck = 0;
    const onPointerMove = (ev: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 60) return;
      lastHoverCheck = now;
      updatePointer(ev);
      _raycaster.setFromCamera(_pointer, camera);
      const hits = _raycaster.intersectObjects([leftPageMesh, rightPageMesh], false);
      renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Animation Loop with Software-WebGL Pacing
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();

    function applyPageCurl(t: number, dir: 'next' | 'prev', style: TransitionStyle) {
      const angle = dir === 'next' ? -t * Math.PI : -(1 - t) * Math.PI;
      flipPivot.rotation.y = angle;
      const posAttr = flipGeo.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const bendStrength = Math.sin(t * Math.PI);

      const waveAmp = style === 'slide-snap' ? 0.04 : style === 'fade-cinematic' ? 0.18 : 0.42;
      const lagAmp = style === 'slide-snap' ? 0.02 : 0.14;

      for (let i = 0; i < arr.length; i += 3) {
        const bx = basePositions[i];
        const by = basePositions[i + 1];
        const u = bx / pageW; // 0 at spine -> 1 at outer edge
        const curlZ = Math.sin(u * Math.PI) * waveAmp * bendStrength;
        const cornerLag = (by / pageH) * lagAmp * u * bendStrength;
        arr[i] = bx;
        arr[i + 1] = by;
        arr[i + 2] = basePositions[i + 2] + curlZ - cornerLag;
      }
      posAttr.needsUpdate = true;
      flipGeo.computeVertexNormals();

      if (style === 'fade-cinematic') {
        flipMatFront.transparent = true;
        flipMatBack.transparent = true;
        const opacity = 0.35 + 0.65 * Math.abs(Math.cos(t * Math.PI));
        flipMatFront.opacity = opacity;
        flipMatBack.opacity = opacity;
      } else {
        flipMatFront.transparent = false;
        flipMatBack.transparent = false;
        flipMatFront.opacity = 1;
        flipMatBack.opacity = 1;
      }
    }

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      const anim = animStateRef.current;

      if (anim.isShowcase) {
        anim.showcaseAngle += dt * 0.35;
        bookGroup.rotation.z = Math.sin(anim.showcaseAngle) * 0.08;
        bookGroup.position.y = 0.08 + Math.sin(anim.showcaseAngle * 1.3) * 0.03;
      } else {
        bookGroup.rotation.z = THREE.MathUtils.damp(bookGroup.rotation.z, 0, 8, dt);
        const targetFloat =
          anim.flipping && anim.transitionStyle === 'fade-cinematic'
            ? 0.08 + Math.sin(anim.progress * Math.PI) * 0.14
            : 0.08;
        bookGroup.position.y = THREE.MathUtils.damp(bookGroup.position.y, targetFloat, 8, dt);
      }

      if (anim.flipping) {
        flipPivot.visible = true;
        const speed = anim.transitionStyle === 'slide-snap' ? 12 : anim.transitionStyle === 'fade-cinematic' ? 6 : 7.5;
        anim.progress = THREE.MathUtils.damp(anim.progress, 1, speed, dt);
        applyPageCurl(anim.progress, anim.dir, anim.transitionStyle);

        if (anim.transitionStyle === 'zoom-focus' && !anim.isShowcase) {
          const baseZ = anim.isFullscreenZoom ? 3.45 : 6.4;
          const pulse = Math.sin(anim.progress * Math.PI) * 0.38;
          camera.position.z = THREE.MathUtils.damp(camera.position.z, baseZ - pulse, 6, dt);
        }

        if (anim.progress > 0.985) {
          anim.flipping = false;
          flipPivot.visible = false;
          flipMatFront.transparent = false;
          flipMatBack.transparent = false;
          flipMatFront.opacity = 1;
          flipMatBack.opacity = 1;
        }
      }

      if (anim.zoomTransition > 0) {
        anim.zoomTransition = Math.max(0, anim.zoomTransition - dt * 1.15);
        const targetPosX = 0;
        const targetPosY = anim.isFullscreenZoom ? 4.35 : 6.2;
        const targetPosZ = anim.isFullscreenZoom ? 3.45 : 6.4;
        const targetLookY = anim.isFullscreenZoom ? 0.25 : 0.4;
        const targetLookZ = anim.isFullscreenZoom ? 0.18 : 0.25;

        camera.position.x = THREE.MathUtils.damp(camera.position.x, targetPosX, 6.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, targetPosY, 6.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, targetPosZ, 6.5, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, 0, 6.5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, targetLookY, 6.5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, targetLookZ, 6.5, dt);
      }
      controls.minDistance = anim.isFullscreenZoom ? 2.4 : 4.2;

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      controls.dispose();

      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
          else m.material.dispose();
        }
      });

      [deskTex, shadowTex, leftTex, rightTex, flipFrontTex, flipBackTex, envTarget].forEach((tx) =>
        tx.dispose(),
      );
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={mountRef} className="w-full h-full select-none" />;
}
