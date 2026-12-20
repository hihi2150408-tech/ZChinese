import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RotateCw, Volume2, RotateCcw, Sparkles } from "lucide-react";
import type { CardFinish, FlashcardItem } from "../types";
import { speakChinese } from "../utils/speech";

interface ThreeFlashcardStageProps {
  card: FlashcardItem;
  flipped: boolean;
  onToggleFlip: () => void;
  compact?: boolean;
}

const FINISH_CONFIG: Record<
  CardFinish,
  {
    label: string;
    frameHex: number;
    roughness: number;
    metalness: number;
    trimHex: number;
    swatch: string;
  }
> = {
  lacquer: {
    label: "Sơn mài Đỏ",
    frameHex: 0x7c2629,
    roughness: 0.24,
    metalness: 0.12,
    trimHex: 0xdca54b,
    swatch: "#7C2629",
  },
  jade: {
    label: "Ngọc Bích",
    frameHex: 0x1f6256,
    roughness: 0.2,
    metalness: 0.15,
    trimHex: 0xe3ba68,
    swatch: "#1F6256",
  },
  sandalwood: {
    label: "Trầm Hương",
    frameHex: 0x4b3326,
    roughness: 0.42,
    metalness: 0.08,
    trimHex: 0xd49b44,
    swatch: "#4B3326",
  },
};

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 3
): number {
  const words = text.split(" ");
  let line = "";
  let lineCount = 0;
  let currentY = y;

  for (let n = 0; n < words.length; n++) {
    const testLine = line ? `${line} ${words[n]}` : words[n];
    const metrics = ctx.measureText(testLine);
    if (metrics.width > maxWidth && line) {
      ctx.fillText(line, x, currentY);
      line = words[n];
      currentY += lineHeight;
      lineCount++;
      if (lineCount >= maxLines - 1) break;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, x, currentY);
    currentY += lineHeight;
  }
  return currentY;
}

function createFrontFaceTexture(
  card: FlashcardItem,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 1024;
  const ctx = canvas.getContext("2d")!;

  // Warm rice-paper parchment backdrop
  const grad = ctx.createLinearGradient(0, 0, 768, 1024);
  grad.addColorStop(0, "#FDF9F2");
  grad.addColorStop(1, "#F4EAD9");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 768, 1024);

  // Subtle decorative inner border
  ctx.strokeStyle = "#D9C3A3";
  ctx.lineWidth = 4;
  ctx.strokeRect(32, 32, 704, 960);

  ctx.strokeStyle = "rgba(180, 92, 32, 0.25)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(46, 46, 676, 932);

  // Top header kicker
  ctx.fillStyle = "#8C4A22";
  ctx.font = '600 24px "Be Vietnam Pro", sans-serif';
  ctx.textAlign = "center";
  ctx.fillText(`THẺ HÁN TỰ 3D  ·  THANH ${card.toneCode}  ·  ${card.strokes} NÉT`, 384, 104);

  // Classical Tianzi-ge (田字格) grid box
  const boxX = 164;
  const boxY = 175;
  const boxSize = 440;
  ctx.fillStyle = "#FFFDF9";
  ctx.fillRect(boxX, boxY, boxSize, boxSize);
  ctx.strokeStyle = "#C95B0C";
  ctx.lineWidth = 3;
  ctx.strokeRect(boxX, boxY, boxSize, boxSize);

  ctx.save();
  ctx.strokeStyle = "rgba(201, 91, 12, 0.28)";
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 10]);
  ctx.beginPath();
  ctx.moveTo(boxX + boxSize / 2, boxY);
  ctx.lineTo(boxX + boxSize / 2, boxY + boxSize);
  ctx.moveTo(boxX, boxY + boxSize / 2);
  ctx.lineTo(boxX + boxSize, boxY + boxSize / 2);
  ctx.moveTo(boxX, boxY);
  ctx.lineTo(boxX + boxSize, boxY + boxSize);
  ctx.moveTo(boxX + boxSize, boxY);
  ctx.lineTo(boxX, boxY + boxSize);
  ctx.stroke();
  ctx.restore();

  // Giant Hanzi calligraphy
  ctx.fillStyle = "#1E1917";
  ctx.font = '700 280px "Noto Serif SC", serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(card.hanzi, 384, boxY + boxSize / 2 + 12);

  // Pinyin
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#B9382C";
  ctx.font = '700 68px "Be Vietnam Pro", sans-serif';
  ctx.fillText(card.pinyin, 384, 718);

  // Han-Viet & quick cue
  ctx.fillStyle = "#5C4B3B";
  ctx.font = '600 30px "Be Vietnam Pro", sans-serif';
  ctx.fillText(`Hán Việt: ${card.hanViet}`, 384, 782);

  // Mini F0 Tone Contour curve
  const plotX = 184;
  const plotY = 825;
  const plotW = 400;
  const plotH = 90;
  ctx.strokeStyle = "rgba(120, 90, 60, 0.22)";
  ctx.lineWidth = 1.5;
  for (let lvl = 0; lvl <= 4; lvl++) {
    const yy = plotY + (lvl / 4) * plotH;
    ctx.beginPath();
    ctx.moveTo(plotX, yy);
    ctx.lineTo(plotX + plotW, yy);
    ctx.stroke();
  }

  ctx.strokeStyle = "#C95B0C";
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  ctx.beginPath();
  card.nativeF0.forEach((v, i) => {
    const px = plotX + (i / Math.max(1, card.nativeF0.length - 1)) * plotW;
    const py = plotY + ((5 - v) / 4) * plotH;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();

  ctx.fillStyle = "#8C7864";
  ctx.font = '500 22px "Be Vietnam Pro", sans-serif';
  ctx.fillText("Chạm hoặc kéo xoay 360° để xem mặt sau", 384, 954);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

function createBackFaceTexture(
  card: FlashcardItem,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 1024;
  const ctx = canvas.getContext("2d")!;

  const grad = ctx.createLinearGradient(0, 0, 768, 1024);
  grad.addColorStop(0, "#FFFBF4");
  grad.addColorStop(1, "#F5E9D6");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 768, 1024);

  ctx.strokeStyle = "#D4B68C";
  ctx.lineWidth = 4;
  ctx.strokeRect(32, 32, 704, 960);

  // Header
  ctx.fillStyle = "#8C4A22";
  ctx.font = '600 24px "Be Vietnam Pro", sans-serif';
  ctx.textAlign = "center";
  ctx.fillText("GIẢI NGHĨA & MẸO PHÁT ÂM CHUẨN", 384, 102);

  // Hanzi + Pinyin compact
  ctx.fillStyle = "#1E1917";
  ctx.font = '700 92px "Noto Serif SC", serif';
  ctx.fillText(`${card.hanzi}  ·  ${card.pinyin}`, 384, 212);

  ctx.fillStyle = "#B9382C";
  ctx.font = '700 32px "Be Vietnam Pro", sans-serif';
  ctx.fillText(`Hán Việt: ${card.hanViet}`, 384, 272);

  // Meaning card block
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(72, 316, 624, 152);
  ctx.strokeStyle = "#E5D3B8";
  ctx.lineWidth = 2;
  ctx.strokeRect(72, 316, 624, 152);

  ctx.textAlign = "left";
  ctx.fillStyle = "#8C4A22";
  ctx.font = '700 22px "Be Vietnam Pro", sans-serif';
  ctx.fillText("NGHĨA TIẾNG VIỆT", 104, 358);

  ctx.fillStyle = "#1F242D";
  ctx.font = '600 34px "Be Vietnam Pro", sans-serif';
  drawWrappedText(ctx, card.meaning, 104, 408, 560, 44, 2);

  // Vietnamese trap callout
  ctx.fillStyle = "#FEF3EC";
  ctx.fillRect(72, 496, 624, 178);
  ctx.strokeStyle = "#F0C3A4";
  ctx.lineWidth = 2;
  ctx.strokeRect(72, 496, 624, 178);

  ctx.fillStyle = "#B9382C";
  ctx.font = '700 22px "Be Vietnam Pro", sans-serif';
  ctx.fillText("LƯU Ý GIAO THOA VIỆT – TRUNG", 104, 538);

  ctx.fillStyle = "#4A2722";
  ctx.font = '500 27px "Be Vietnam Pro", sans-serif';
  drawWrappedText(ctx, card.vietTrap, 104, 584, 560, 38, 3);

  // Example sentence
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(72, 702, 624, 216);
  ctx.strokeStyle = "#E5D3B8";
  ctx.strokeRect(72, 702, 624, 216);

  ctx.fillStyle = "#15803D";
  ctx.font = '700 22px "Be Vietnam Pro", sans-serif';
  ctx.fillText("VÍ DỤ ỨNG DỤNG", 104, 744);

  ctx.fillStyle = "#1F242D";
  ctx.font = '600 36px "Noto Serif SC", serif';
  ctx.fillText(card.exampleZh, 104, 798);

  ctx.fillStyle = "#9A530B";
  ctx.font = '500 24px "Be Vietnam Pro", sans-serif';
  ctx.fillText(card.examplePinyin, 104, 842);

  ctx.fillStyle = "#475569";
  ctx.font = '500 25px "Be Vietnam Pro", sans-serif';
  drawWrappedText(ctx, card.exampleVi, 104, 884, 560, 32, 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

function createRoundedCardShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 120);
  grad.addColorStop(0, "rgba(42, 24, 16, 0.48)");
  grad.addColorStop(0.55, "rgba(42, 24, 16, 0.18)");
  grad.addColorStop(1, "rgba(42, 24, 16, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const ThreeFlashcardStage: React.FC<ThreeFlashcardStageProps> = ({
  card,
  flipped,
  onToggleFlip,
  compact = false,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [finish, setFinish] = useState<CardFinish>("lacquer");
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const flipTargetRef = useRef(flipped ? Math.PI : 0);
  const onToggleFlipRef = useRef(onToggleFlip);
  onToggleFlipRef.current = onToggleFlip;

  const sceneApiRef = useRef<{
    updateCard: (c: FlashcardItem) => void;
    updateFinish: (f: CardFinish) => void;
    setFlipped: (isFlipped: boolean) => void;
    resetCamera: () => void;
  } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: false,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const width = container.clientWidth || 520;
    const height = container.clientHeight || (compact ? 340 : 420);

    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf6efe6);
    scene.fog = new THREE.Fog(0xf6efe6, 11, 24);

    // Studio PBR Reflections via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 60);
    camera.position.set(0.45, 0.35, 6.4);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 3.8;
    controls.maxDistance = 9.0;
    controls.minPolarAngle = Math.PI * 0.2;
    controls.maxPolarAngle = Math.PI * 0.68;
    controls.target.set(0, -0.02, 0);

    // Warm Key + Cool Hemisphere Fill + Rim Light
    const hemiLight = new THREE.HemisphereLight(0xdce8ff, 0x7a4e37, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.9);
    keyLight.position.set(4.5, 6.2, 5.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 18;
    keyLight.shadow.camera.left = -3.5;
    keyLight.shadow.camera.right = 3.5;
    keyLight.shadow.camera.top = 3.5;
    keyLight.shadow.camera.bottom = -3.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffcb8c, 0.9);
    rimLight.position.set(-4.2, 2.4, -3.6);
    scene.add(rimLight);

    // Pedestal Ground Assembly (Composite 3D parts)
    const pedestalGroup = new THREE.Group();
    pedestalGroup.position.set(0, -1.68, 0);

    const contactShadowGeo = new THREE.CircleGeometry(2.15, 36);
    const contactShadowMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    const shadowDisc = new THREE.Mesh(contactShadowGeo, contactShadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = -0.02;
    pedestalGroup.add(shadowDisc);

    // Tiered Carved Plinth via LatheGeometry
    const plinthPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(1.42, 0.0),
      new THREE.Vector2(1.36, 0.1),
      new THREE.Vector2(1.18, 0.14),
      new THREE.Vector2(1.12, 0.24),
      new THREE.Vector2(0.92, 0.26),
      new THREE.Vector2(0.0, 0.26),
    ];
    const plinthGeo = new THREE.LatheGeometry(plinthPts, 48);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x3f2422,
      roughness: 0.62,
      metalness: 0.18,
    });
    const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
    plinthMesh.receiveShadow = !isSoftwareGl;
    pedestalGroup.add(plinthMesh);

    // Gilded brass inlay ring on pedestal
    const plinthRingGeo = new THREE.TorusGeometry(1.15, 0.022, 14, 64);
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xdca54b,
      roughness: 0.24,
      metalness: 0.88,
    });
    const plinthRing = new THREE.Mesh(plinthRingGeo, goldMat);
    plinthRing.rotation.x = Math.PI / 2;
    plinthRing.position.y = 0.145;
    pedestalGroup.add(plinthRing);

    // Grounded outer bronze acoustic ring circling the pedestal base
    const haloGeo = new THREE.TorusGeometry(1.52, 0.015, 12, 72);
    const haloMat = new THREE.MeshStandardMaterial({
      color: 0xc95b0c,
      roughness: 0.3,
      metalness: 0.78,
    });
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.rotation.x = Math.PI / 2;
    haloMesh.position.y = 0.22;
    pedestalGroup.add(haloMesh);

    scene.add(pedestalGroup);

    // Composite 3D Flashcard Tablet Group
    const cardGroup = new THREE.Group();
    cardGroup.position.set(0, 0.12, 0);

    const cardW = 1.92;
    const cardH = 2.54;
    const cardDepth = 0.085;
    const cardShape = createRoundedCardShape(cardW, cardH, 0.14);
    const bodyGeo = new THREE.ExtrudeGeometry(cardShape, {
      depth: cardDepth,
      bevelEnabled: true,
      bevelThickness: 0.028,
      bevelSize: 0.026,
      bevelSegments: 4,
    });
    bodyGeo.translate(0, 0, -cardDepth / 2);

    const frameMat = new THREE.MeshStandardMaterial({
      color: FINISH_CONFIG.lacquer.frameHex,
      roughness: FINISH_CONFIG.lacquer.roughness,
      metalness: FINISH_CONFIG.lacquer.metalness,
    });
    const bodyMesh = new THREE.Mesh(bodyGeo, frameMat);
    bodyMesh.castShadow = !isSoftwareGl;
    bodyMesh.receiveShadow = !isSoftwareGl;
    bodyMesh.userData.isCardHit = true;
    cardGroup.add(bodyMesh);

    // Four brushed gold corner brackets (accent detail)
    const bracketGeo = new THREE.BoxGeometry(0.18, 0.055, cardDepth + 0.075);
    const cornerOffsets: Array<[number, number]> = [
      [-cardW / 2 + 0.14, cardH / 2 - 0.06],
      [cardW / 2 - 0.14, cardH / 2 - 0.06],
      [-cardW / 2 + 0.14, -cardH / 2 + 0.06],
      [cardW / 2 - 0.14, -cardH / 2 + 0.06],
    ];
    cornerOffsets.forEach(([cx, cy]) => {
      const b = new THREE.Mesh(bracketGeo, goldMat);
      b.position.set(cx, cy, 0);
      cardGroup.add(b);
    });

    // Recessed parchment Front & Back Face planes (matte roughness 0.85 vs lacquer 0.24)
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    let frontTex = createFrontFaceTexture(card, maxAniso);
    let backTex = createBackFaceTexture(card, maxAniso);

    const faceGeo = new THREE.PlaneGeometry(cardW - 0.16, cardH - 0.16);
    const frontMat = new THREE.MeshStandardMaterial({
      map: frontTex,
      roughness: 0.85,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const frontPlane = new THREE.Mesh(faceGeo, frontMat);
    frontPlane.position.z = cardDepth / 2 + 0.032;
    frontPlane.userData.isCardHit = true;
    cardGroup.add(frontPlane);

    const backMat = new THREE.MeshStandardMaterial({
      map: backTex,
      roughness: 0.85,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const backPlane = new THREE.Mesh(faceGeo, backMat);
    backPlane.rotation.y = Math.PI;
    backPlane.position.z = -(cardDepth / 2 + 0.032);
    backPlane.userData.isCardHit = true;
    cardGroup.add(backPlane);

    // 3D Sculpted Tone Ribbon hovering above card top
    let toneRibbonMesh: THREE.Mesh | null = null;
    const toneRibbonMat = new THREE.MeshStandardMaterial({
      color: 0xe6a133,
      emissive: 0x6b3a08,
      emissiveIntensity: 0.22,
      roughness: 0.28,
      metalness: 0.72,
    });

    const rebuildToneRibbon = (f0: number[]) => {
      if (toneRibbonMesh) {
        cardGroup.remove(toneRibbonMesh);
        toneRibbonMesh.geometry.dispose();
      }
      const pts = f0.map((v, idx) => {
        const t = idx / Math.max(1, f0.length - 1);
        const x = -0.68 + t * 1.36;
        const y = cardH / 2 + 0.22 + ((v - 1) / 4) * 0.34;
        return new THREE.Vector3(x, y, 0);
      });
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, 32, 0.032, 10, false);
      toneRibbonMesh = new THREE.Mesh(tubeGeo, toneRibbonMat);
      cardGroup.add(toneRibbonMesh);
    };
    rebuildToneRibbon(card.nativeF0);

    scene.add(cardGroup);

    // Software-WebGL safe on-demand + active-transition coalesced render loop
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;
    let currentFlip = flipTargetRef.current;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = window.setTimeout(cb, 60);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 65);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        if (disposed) return;
        renderDirty = false;
        const dt = Math.min(0.08, Math.max(0.008, (now - lastTime) / 1000));
        lastTime = now;

        const target = flipTargetRef.current;
        const diff = target - currentFlip;
        let stillAnimating = false;
        if (Math.abs(diff) > 0.004) {
          currentFlip = THREE.MathUtils.damp(currentFlip, target, 8.5, dt);
          stillAnimating = true;
        } else {
          currentFlip = target;
        }
        cardGroup.rotation.y = currentFlip;
        haloMesh.rotation.z = currentFlip * 0.35;

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || stillAnimating)) {
            requestRender();
          }
        };

        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    // Raycaster click-to-flip (only if pointer didn't orbit-drag)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    const hitTargets = [bodyMesh, frontPlane, backPlane];

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (dist > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(hitTargets, false);
      if (hits.length > 0) {
        onToggleFlipRef.current();
      }
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    controls.addEventListener("change", requestRender);

    const onResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || 520;
      const h = container.clientHeight || (compact ? 340 : 420);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener("resize", onResize);

    sceneApiRef.current = {
      updateCard(nextCard: FlashcardItem) {
        const nextFront = createFrontFaceTexture(nextCard, maxAniso);
        const nextBack = createBackFaceTexture(nextCard, maxAniso);
        frontMat.map = nextFront;
        backMat.map = nextBack;
        frontMat.needsUpdate = true;
        backMat.needsUpdate = true;
        frontTex.dispose();
        backTex.dispose();
        frontTex = nextFront;
        backTex = nextBack;
        rebuildToneRibbon(nextCard.nativeF0);
        requestRender();
      },
      updateFinish(nextFinish: CardFinish) {
        const cfg = FINISH_CONFIG[nextFinish];
        frameMat.color.setHex(cfg.frameHex);
        frameMat.roughness = cfg.roughness;
        frameMat.metalness = cfg.metalness;
        goldMat.color.setHex(cfg.trimHex);
        requestRender();
      },
      setFlipped(isFlipped: boolean) {
        flipTargetRef.current = isFlipped ? Math.PI : 0;
        lastTime = performance.now();
        requestRender();
      },
      resetCamera() {
        camera.position.set(0.45, 0.35, 6.4);
        controls.target.set(0, -0.02, 0);
        controls.update();
        requestRender();
      },
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener("resize", onResize);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      controls.removeEventListener("change", requestRender);
      controls.dispose();
      frontTex.dispose();
      backTex.dispose();
      bodyGeo.dispose();
      faceGeo.dispose();
      plinthGeo.dispose();
      plinthRingGeo.dispose();
      haloGeo.dispose();
      bracketGeo.dispose();
      contactShadowGeo.dispose();
      contactShadowMat.map?.dispose();
      contactShadowMat.dispose();
      frameMat.dispose();
      frontMat.dispose();
      backMat.dispose();
      goldMat.dispose();
      plinthMat.dispose();
      haloMat.dispose();
      toneRibbonMat.dispose();
      toneRibbonMesh?.geometry.dispose();
      envTex.dispose();
      renderer.dispose();
      sceneApiRef.current = null;
    };
  }, [compact]);

  useEffect(() => {
    sceneApiRef.current?.updateCard(card);
  }, [card]);

  useEffect(() => {
    sceneApiRef.current?.setFlipped(flipped);
  }, [flipped]);

  useEffect(() => {
    sceneApiRef.current?.updateFinish(finish);
  }, [finish]);

  return (
    <div
      className="relative rounded-2xl border border-[#E5D8C6] bg-[#F6EFE6] overflow-hidden shadow-sm"
      data-testid="three-flashcard-stage"
      data-flipped={flipped ? "true" : "false"}
    >
      {/* Top minimal overlay label */}
      <div className="absolute top-2.5 left-2.5 z-10 flex items-center gap-1.5 rounded-lg bg-[#FFFDF9]/95 px-2.5 py-1 border border-[#E6D7C2] text-[11px] font-medium text-[#5C4433]">
        <Sparkles className="w-3 h-3 text-[#C95B0C]" />
        <span>Flashcard 3D · Kéo xoay 360° · Chạm để lật</span>
      </div>

      {/* Dedicated isolated Three.js mount container */}
      {webglUnavailable ? (
        <div
          className={`${compact ? "h-[330px]" : "h-[410px]"} flex flex-col items-center justify-center p-6 text-center`}
        >
          <p className="font-hanzi text-7xl font-bold text-[#1F242D]">{card.hanzi}</p>
          <p className="mt-3 text-2xl font-bold text-[#B9382C]">{card.pinyin}</p>
          <p className="mt-2 text-sm text-[#64748B]">{card.meaning}</p>
        </div>
      ) : (
        <div
          ref={mountRef}
          className={`w-full ${compact ? "h-[330px]" : "h-[410px]"} cursor-grab active:cursor-grabbing`}
        />
      )}

      {/* Unified Bottom Control Dock (solid/translucent non-blur surface for WebGL speed) */}
      <div className="border-t border-[#E5D8C6] bg-[#FFFDF9] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleFlip}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#C95B0C] hover:bg-[#B04D09] text-white px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>{flipped ? "Xem mặt chữ Hán" : "Lật mặt giải nghĩa"}</span>
          </button>

          <button
            type="button"
            onClick={() => speakChinese(`${card.hanzi}。${card.exampleZh}`)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#F4EBE0] hover:bg-[#EBDDCD] text-[#4A3222] px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5 text-[#C95B0C]" />
            <span>Nghe phát âm</span>
          </button>

          <button
            type="button"
            onClick={() => sceneApiRef.current?.resetCamera()}
            aria-label="Đặt lại góc nhìn 3D"
            className="inline-flex items-center gap-1 rounded-lg border border-[#E4D5C1] hover:bg-[#F7F1E8] text-[#645243] px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Góc chuẩn</span>
          </button>
        </div>

        {/* Material finish swatches */}
        <div className="flex items-center gap-1.5" role="group" aria-label="Chất liệu khung thẻ 3D">
          <span className="text-[11px] font-medium text-[#7A6655] mr-1">Chất liệu 3D:</span>
          {(Object.keys(FINISH_CONFIG) as CardFinish[]).map((key) => {
            const item = FINISH_CONFIG[key];
            const active = finish === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFinish(key)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? "bg-[#2A2122] text-white"
                    : "bg-[#F4ECE1] text-[#574538] hover:bg-[#E9DDD0]"
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block border border-white/40"
                  style={{ backgroundColor: item.swatch }}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
