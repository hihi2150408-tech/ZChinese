import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RotateCcw } from "lucide-react";
import type { ErrorGroupId } from "../types";
import { computeContourDeviation } from "../utils/phonetics";

interface ThreeToneStageProps {
  nativeF0: number[];
  studentF0: number[];
  errorGroup: ErrorGroupId;
  labelHanzi: string;
  labelPinyin: string;
  heightClass?: string;
}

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

function createStageGridTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#2E191D";
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = "rgba(235, 198, 152, 0.16)";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 8; i++) {
    const p = (i / 8) * 512;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 512);
    ctx.moveTo(0, p);
    ctx.lineTo(512, p);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const ARTICULATION_LABELS: Record<ErrorGroupId, string> = {
  g1: "Mô hình 3D: Đầu lưỡi uốn sát ngạc cứng (zh/ch/sh/r)",
  g2: "Mô hình 3D: Luồng bật hơi VOT (p/t/k/q)",
  g3: "Mô hình 3D: Khẩu hình tròn môi ü & cộng hưởng mũi",
  g4: "Mô hình 3D: Thang cao độ 5 bậc Triệu Nguyên Nhậm (F0)",
};

export const ThreeToneStage: React.FC<ThreeToneStageProps> = ({
  nativeF0,
  studentF0,
  errorGroup,
  labelHanzi,
  labelPinyin,
  heightClass = "h-[280px]",
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const apiRef = useRef<{
    rebuildData: (nativeArr: number[], studentArr: number[], group: ErrorGroupId) => void;
    resetView: () => void;
  } | null>(null);

  const deviation = computeContourDeviation(nativeF0, studentF0);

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

    const width = container.clientWidth || 560;
    const height = container.clientHeight || 280;
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = !isSoftwareGl;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x271418);
    scene.fog = new THREE.Fog(0x271418, 9, 20);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 50);
    camera.position.set(1.4, 1.55, 5.1);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableDamping = !isSoftwareGl;
    controls.minDistance = 3.1;
    controls.maxDistance = 8.0;
    controls.minPolarAngle = Math.PI * 0.15;
    controls.maxPolarAngle = Math.PI * 0.6;
    controls.target.set(0.15, 0.1, 0);

    // Lighting rig: warm key + cool fill + coral rim
    const hemi = new THREE.HemisphereLight(0xc8dcff, 0x4d2324, 0.85);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffe9ca, 2.0);
    key.position.set(4, 6, 5);
    scene.add(key);

    const rim = new THREE.DirectionalLight(0xe0785f, 1.0);
    rim.position.set(-4, 2, -3);
    scene.add(rim);

    // Acoustic Stage Platform
    const stageTex = createStageGridTexture();
    stageTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const baseGeo = new THREE.BoxGeometry(5.6, 0.14, 2.4);
    const baseMat = new THREE.MeshStandardMaterial({
      map: stageTex,
      roughness: 0.72,
      metalness: 0.15,
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.set(0, -1.15, 0);
    scene.add(baseMesh);

    // 5-Level Chao Pitch Reference Rails (Y from -0.8 to +1.0)
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x8f6b5c,
      roughness: 0.45,
      metalness: 0.6,
    });
    const railGeo = new THREE.CylinderGeometry(0.012, 0.012, 3.4, 8);
    railGeo.rotateZ(Math.PI / 2);
    for (let lvl = 1; lvl <= 5; lvl++) {
      const y = -0.8 + ((lvl - 1) / 4) * 1.8;
      const rail = new THREE.Mesh(railGeo, railMat);
      rail.position.set(-0.55, y, -0.55);
      scene.add(rail);
    }

    // Vertical acoustic frame posts
    const postGeo = new THREE.CylinderGeometry(0.024, 0.03, 2.05, 12);
    const postLeft = new THREE.Mesh(postGeo, railMat);
    postLeft.position.set(-2.25, -0.05, -0.55);
    const postRight = new THREE.Mesh(postGeo, railMat);
    postRight.position.set(1.15, -0.05, -0.55);
    scene.add(postLeft, postRight);

    // Dynamic ribbons & articulation model container
    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);

    const nativeMat = new THREE.MeshStandardMaterial({
      color: 0xf2b84b,
      emissive: 0x6e4307,
      emissiveIntensity: 0.28,
      roughness: 0.22,
      metalness: 0.78,
    });

    const studentGoodMat = new THREE.MeshStandardMaterial({
      color: 0x4ad28b,
      emissive: 0x0d5432,
      emissiveIntensity: 0.26,
      roughness: 0.26,
      metalness: 0.55,
    });

    const studentWarnMat = new THREE.MeshStandardMaterial({
      color: 0xf16b52,
      emissive: 0x6e1f12,
      emissiveIntensity: 0.3,
      roughness: 0.26,
      metalness: 0.55,
    });

    const articMatPrimary = new THREE.MeshStandardMaterial({
      color: 0xe89075,
      roughness: 0.35,
      metalness: 0.2,
    });

    const articMatAccent = new THREE.MeshStandardMaterial({
      color: 0xf2b84b,
      roughness: 0.22,
      metalness: 0.85,
    });

    const disposables: THREE.BufferGeometry[] = [];

    function clearDynamic() {
      while (dynamicGroup.children.length > 0) {
        dynamicGroup.remove(dynamicGroup.children[0]);
      }
      disposables.forEach((g) => g.dispose());
      disposables.length = 0;
    }

    function buildRibbon(values: number[], zOffset: number, mat: THREE.Material) {
      const safe = values.length >= 2 ? values : [3, 3, 3, 3, 3, 3];
      const pts = safe.map((v, i) => {
        const clamped = Math.max(1, Math.min(5, v));
        const t = i / (safe.length - 1);
        const x = -2.05 + t * 3.0;
        const y = -0.8 + ((clamped - 1) / 4) * 1.8;
        return new THREE.Vector3(x, y, zOffset);
      });
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, 40, 0.055, 12, false);
      disposables.push(tubeGeo);
      dynamicGroup.add(new THREE.Mesh(tubeGeo, mat));

      const dotGeo = new THREE.SphereGeometry(0.082, 14, 14);
      disposables.push(dotGeo);
      pts.forEach((p) => {
        const node = new THREE.Mesh(dotGeo, mat);
        node.position.copy(p);
        dynamicGroup.add(node);
      });
    }

    function buildArticulationSculpture(group: ErrorGroupId) {
      const sculpt = new THREE.Group();
      sculpt.position.set(1.98, -0.15, 0.15);

      // Pedestal disc for articulation indicator
      const discGeo = new THREE.CylinderGeometry(0.62, 0.68, 0.1, 24);
      disposables.push(discGeo);
      const disc = new THREE.Mesh(discGeo, railMat);
      disc.position.y = -0.9;
      sculpt.add(disc);

      if (group === "g1") {
        // Hard palate dome + curled retroflex tongue tube
        const palateGeo = new THREE.TorusGeometry(0.42, 0.055, 12, 28, Math.PI);
        disposables.push(palateGeo);
        const palate = new THREE.Mesh(palateGeo, articMatAccent);
        palate.position.set(0, 0.18, 0);
        sculpt.add(palate);

        const tongueCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.35, -0.58, 0),
          new THREE.Vector3(-0.08, -0.42, 0),
          new THREE.Vector3(0.18, -0.15, 0),
          new THREE.Vector3(0.06, 0.28, 0),
        ]);
        const tongueGeo = new THREE.TubeGeometry(tongueCurve, 24, 0.09, 12, false);
        disposables.push(tongueGeo);
        sculpt.add(new THREE.Mesh(tongueGeo, articMatPrimary));
      } else if (group === "g2") {
        // Aspiration VOT airflow rings expanding outward
        for (let i = 0; i < 4; i++) {
          const rGeo = new THREE.TorusGeometry(0.16 + i * 0.12, 0.024, 10, 28);
          disposables.push(rGeo);
          const ring = new THREE.Mesh(rGeo, i % 2 === 0 ? articMatAccent : articMatPrimary);
          ring.position.set(-0.24 + i * 0.18, -0.1, 0);
          ring.rotation.y = Math.PI / 2;
          sculpt.add(ring);
        }
      } else if (group === "g3") {
        // Rounded ü lip aperture + nasal resonance sphere
        const lipGeo = new THREE.TorusGeometry(0.32, 0.095, 16, 36);
        disposables.push(lipGeo);
        const lip = new THREE.Mesh(lipGeo, articMatPrimary);
        lip.position.set(0, -0.12, 0);
        sculpt.add(lip);

        const resonanceGeo = new THREE.OctahedronGeometry(0.16, 1);
        disposables.push(resonanceGeo);
        const resMesh = new THREE.Mesh(resonanceGeo, articMatAccent);
        resMesh.position.set(0, 0.45, 0);
        sculpt.add(resMesh);
      } else {
        // 4 Harmonic Tone Pillars (T1..T4)
        const heights = [0.95, 0.72, 0.48, 0.85];
        heights.forEach((h, i) => {
          const barGeo = new THREE.CylinderGeometry(0.07, 0.07, h, 14);
          disposables.push(barGeo);
          const bar = new THREE.Mesh(barGeo, i % 2 === 0 ? articMatAccent : articMatPrimary);
          bar.position.set(-0.32 + i * 0.21, -0.82 + h / 2, 0);
          sculpt.add(bar);
        });
      }

      dynamicGroup.add(sculpt);
    }

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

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
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (!disposed && renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    function rebuild(nArr: number[], sArr: number[], grp: ErrorGroupId) {
      clearDynamic();
      buildRibbon(nArr, -0.22, nativeMat);
      const dev = computeContourDeviation(nArr, sArr);
      buildRibbon(sArr, 0.24, dev <= 0.45 ? studentGoodMat : studentWarnMat);
      buildArticulationSculpture(grp);
      requestRender();
    }

    controls.addEventListener("change", requestRender);
    const onResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || 560;
      const h = container.clientHeight || 280;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener("resize", onResize);

    apiRef.current = {
      rebuildData: rebuild,
      resetView() {
        camera.position.set(1.4, 1.55, 5.1);
        controls.target.set(0.15, 0.1, 0);
        controls.update();
        requestRender();
      },
    };

    rebuild(nativeF0, studentF0, errorGroup);
    if (!isSoftwareGl) renderer.compile(scene, camera);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener("resize", onResize);
      controls.removeEventListener("change", requestRender);
      controls.dispose();
      clearDynamic();
      baseGeo.dispose();
      baseMat.dispose();
      stageTex.dispose();
      railGeo.dispose();
      postGeo.dispose();
      railMat.dispose();
      nativeMat.dispose();
      studentGoodMat.dispose();
      studentWarnMat.dispose();
      articMatPrimary.dispose();
      articMatAccent.dispose();
      envTex.dispose();
      renderer.dispose();
      apiRef.current = null;
    };
  }, []);

  useEffect(() => {
    apiRef.current?.rebuildData(nativeF0, studentF0, errorGroup);
  }, [nativeF0, studentF0, errorGroup]);

  return (
    <div
      className="relative rounded-2xl border border-[#5D2E34] bg-[#271418] overflow-hidden text-[#FAF3EC]"
      data-testid="three-tone-stage"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-white/10 bg-[#32191E]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-hanzi text-base font-bold text-[#F5C563] truncate">
            {labelHanzi}
          </span>
          <span className="text-xs text-[#EBD7C8] truncate">{labelPinyin}</span>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-medium">
          <span className="inline-flex items-center gap-1.5 text-[#F5C563]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#F2B84B] inline-block" />
            Mẫu bản ngữ F0
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#F4B4A4]">
            <span
              className="w-2.5 h-2.5 rounded-full inline-block"
              style={{ backgroundColor: deviation <= 0.45 ? "#4AD28B" : "#F16B52" }}
            />
            Giọng sinh viên (Δ {deviation.toFixed(2)})
          </span>
          <button
            type="button"
            onClick={() => apiRef.current?.resetView()}
            aria-label="Đặt lại góc nhìn biểu đồ 3D"
            className="inline-flex items-center gap-1 rounded bg-white/10 hover:bg-white/20 px-2 py-1 text-[11px] text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset 3D</span>
          </button>
        </div>
      </div>

      {webglUnavailable ? (
        <div className={`${heightClass} flex items-center justify-center p-4 text-xs text-[#E8CFC4]`}>
          Độ lệch cao độ F0 trung bình: {deviation.toFixed(2)} bậc (Thang 5 bậc Chao)
        </div>
      ) : (
        <div
          ref={mountRef}
          className={`w-full ${heightClass} cursor-grab active:cursor-grabbing`}
        />
      )}

      <div className="px-4 py-2 bg-[#1F0F12] border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#DEC8BE]">
        <span>{ARTICULATION_LABELS[errorGroup]}</span>
        <span className="font-mono-num text-[#F5C563]">
          Độ khớp F0: {Math.max(40, Math.round(100 - deviation * 26))}%
        </span>
      </div>
    </div>
  );
};
