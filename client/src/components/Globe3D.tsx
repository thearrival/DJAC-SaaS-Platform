import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { useLocale } from "@/contexts/useLocale";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

export type GlobeMarker = {
  id?: string;
  location: [number, number];
  size?: number;
  value?: number;
  label?: string;
  topFrameworks?: string[];
  region?: string;
};
export type CorridorStatus = "cleared" | "approval" | "blocked";
export type GlobeArc = {
  from: [number, number];
  to: [number, number];
  label?: string;
  status?: CorridorStatus;
  volume?: "low" | "medium" | "high";
  dataCategories?: string[];
};
export type GlobeSelection = {
  type: "hub" | "arc";
  id: string;
  label: string;
  value?: number;
  status?: CorridorStatus;
  dataCategories?: string[];
  fromLabel?: string;
  toLabel?: string;
};

/** Fallback hubs (used when no data-driven markers are supplied). */
export const GLOBE_MARKERS: GlobeMarker[] = [
  { id: "China", location: [39.9, 116.4], size: 0.8, label: "China", value: 3 },
  {
    id: "Saudi Arabia",
    location: [24.7, 46.7],
    size: 1.0,
    label: "Saudi Arabia",
    value: 6,
  },
  {
    id: "European Union",
    location: [50.85, 4.35],
    size: 1.0,
    label: "European Union",
    value: 10,
  },
  {
    id: "United States",
    location: [38.9, -77.0],
    size: 1.2,
    label: "United States",
    value: 21,
  },
  {
    id: "Singapore",
    location: [1.35, 103.8],
    size: 0.6,
    label: "Singapore",
    value: 3,
  },
];

export const GLOBE_ARCS: GlobeArc[] = [
  {
    from: [39.9, 116.4],
    to: [24.7, 46.7],
    label: "Sino–Saudi Data Corridor",
    status: "approval",
    volume: "high",
    dataCategories: ["Personal Data", "Financial Records"],
  },
  {
    from: [39.9, 116.4],
    to: [50.85, 4.35],
    label: "China–EU Transfer",
    status: "approval",
    volume: "high",
    dataCategories: ["Personal Data"],
  },
  {
    from: [24.7, 46.7],
    to: [50.85, 4.35],
    label: "Gulf–EU Link",
    status: "cleared",
    volume: "medium",
  },
  {
    from: [50.85, 4.35],
    to: [38.9, -77.0],
    label: "EU–US Data Bridge",
    status: "cleared",
    volume: "high",
  },
  {
    from: [25.2, 55.3],
    to: [1.35, 103.8],
    label: "Gulf–ASEAN Transit",
    status: "approval",
    volume: "medium",
    dataCategories: ["Personal Data", "Biometric Data"],
  },
  {
    from: [38.9, -77.0],
    to: [-23.55, -46.63],
    label: "Americas Link",
    status: "cleared",
    volume: "low",
  },
  {
    from: [39.9, 116.4],
    to: [1.35, 103.8],
    label: "China–ASEAN Link",
    status: "approval",
    volume: "medium",
    dataCategories: ["Personal Data"],
  },
];

const CORRIDOR_COLOR: Record<CorridorStatus, number> = {
  cleared: 0x10b981,
  approval: 0xf59e0b,
  blocked: 0xef4444,
};
const CORRIDOR_LABEL: Record<CorridorStatus, string> = {
  cleared: "cleared",
  approval: "approval required",
  blocked: "blocked",
};

const RADIUS = 1;

function toVec(lat: number, lng: number, r: number): THREE.Vector3 {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((lng + 180) * Math.PI) / 180;
  return new THREE.Vector3(
    -r * Math.sin(phi) * Math.cos(theta),
    r * Math.cos(phi),
    r * Math.sin(phi) * Math.sin(theta)
  );
}

function makeLabel(text: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.font = "600 30px Inter, system-ui, sans-serif";
  ctx.fillStyle = "#c7e6ff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 128, 34);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      depthTest: true,
    })
  );
  sprite.scale.set(0.34, 0.085, 1);
  return { sprite, texture };
}

/** Brightness ramp for hub color by relative count. */
function hubColor(t: number): THREE.Color {
  return new THREE.Color().setHSL(0.52 - 0.12 * t, 0.9, 0.55 + 0.1 * t);
}

export function Globe3D({
  markers = GLOBE_MARKERS,
  arcs = GLOBE_ARCS,
  selectedId,
  filterStatus,
  filterCategory,
  filterRegion,
  whatIf,
  timelapse,
  showLabels,
  autoRotate,
  highRiskOnly,
  selectedArc,
  reportArcs,
  onSelect,
  className,
}: {
  markers?: GlobeMarker[];
  arcs?: GlobeArc[];
  selectedId?: string | null;
  filterStatus?: CorridorStatus | "all";
  filterCategory?: string | null;
  filterRegion?: string | null;
  whatIf?: boolean;
  timelapse?: boolean;
  showLabels?: boolean;
  autoRotate?: boolean;
  highRiskOnly?: boolean;
  selectedArc?: { from: [number, number]; to: [number, number] } | null;
  /** Arcs to summarise in the exported report (defaults to all arcs). */
  reportArcs?: GlobeArc[];
  onSelect?: (sel: GlobeSelection) => void;
  className?: string;
}) {
  const { t } = useLocale();
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{
    x: number;
    y: number;
    text: string;
  } | null>(null);
  // Keep the callback in a ref so a re-rendering parent never rebuilds the scene.
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const tourRef = useRef(false);
  const [touring, setTouring] = useState(false);
  const [tourCaption, setTourCaption] = useState<string | null>(null);
  const tourSpeedRef = useRef(1);
  const [tourSpeed, setTourSpeed] = useState(1);
  const resetRef = useRef<() => void>(() => {});
  const emphasizeRef = useRef<(loc: [number, number] | null) => void>(() => {});
  const hubLocRef = useRef<[number, number] | null>(null);
  const arcRef = useRef<{
    from: [number, number];
    to: [number, number];
  } | null>(null);
  const selHubRef = useRef<[number, number] | null>(null);
  const selArcRef = useRef<{
    from: [number, number];
    to: [number, number];
  } | null>(null);
  const filterRef = useRef<CorridorStatus | "all">("all");
  const categoryFilterRef = useRef<string | null>(null);
  const regionFilterRef = useRef<string | null>(null);
  const applyRegionRef = useRef<() => void>(() => {});
  const showLabelsRef = useRef(true);
  const highRiskRef = useRef(false);
  const setAutoRotateRef = useRef<(v: boolean) => void>(() => {});
  const rotateRef = useRef<(dx: number, dy: number) => void>(() => {});
  const refreshArcsRef = useRef<() => void>(() => {});
  const emphasizeArcRef = useRef<
    (arc: { from: [number, number]; to: [number, number] } | null) => void
  >(() => {});
  const whatIfRef = useRef(false);
  const applyWhatIfRef = useRef<() => void>(() => {});
  const timelapseStartRef = useRef<number | null>(null);
  const arcFullRevealRef = useRef<() => void>(() => {});

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const size = el.clientWidth || 520;
    let cancelled = false;
    const disposables: Array<{ dispose: () => void }> = [];

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.set(0, 0.45, 3.05);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(size, size, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    el.appendChild(renderer.domElement);

    const reduceMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    scene.add(new THREE.AmbientLight(0x93b8ff, 1.0));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.3);
    keyLight.position.set(3, 2, 4);
    scene.add(keyLight);
    const rimLight = new THREE.PointLight(0x00d2ff, 2.2, 14);
    rimLight.position.set(-3, -1.5, -2);
    scene.add(rimLight);

    const globe = new THREE.Group();
    scene.add(globe);

    // Starfield
    const starCount = 1400;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 12 + Math.random() * 18;
      const t = Math.random() * Math.PI * 2;
      const p = Math.acos(2 * Math.random() - 1);
      starPos[i * 3] = r * Math.sin(p) * Math.cos(t);
      starPos[i * 3 + 1] = r * Math.cos(p);
      starPos[i * 3 + 2] = r * Math.sin(p) * Math.sin(t);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0x9fc7ff,
      size: 0.05,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
    });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);
    disposables.push(starGeo, starMat);

    // Earth
    const earth = new THREE.Mesh(
      new THREE.SphereGeometry(RADIUS, 64, 64),
      new THREE.MeshPhongMaterial({
        color: 0x081627,
        emissive: 0x050d1c,
        specular: 0x1b3a6b,
        shininess: 12,
      })
    );
    globe.add(earth);

    // Fresnel atmosphere — thin rim glow close to the globe. abs(dot) keeps the
    // back-side shell transparent across its centre and glowing only at the
    // limb; radius 1.06 stays well inside the camera frustum.
    const isDarkAtInit =
      typeof document !== "undefined" &&
      document.documentElement.classList.contains("dark");
    scene.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(RADIUS * 1.06, 64, 64),
        new THREE.ShaderMaterial({
          transparent: true,
          side: THREE.BackSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          uniforms: {
            glowColor: {
              value: new THREE.Color(isDarkAtInit ? 0x00d2ff : 0x0284c7),
            },
            strength: { value: isDarkAtInit ? 0.55 : 0.28 },
          },
          vertexShader:
            "varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }",
          fragmentShader:
            "varying vec3 vN; varying vec3 vV; uniform vec3 glowColor; uniform float strength; void main(){ float rim = clamp(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0); float i = pow(rim, 4.0) * strength; gl_FragColor = vec4(glowColor, i); }",
        })
      )
    );

    // Country outlines (same-origin asset)
    fetch("/world-110m.geo.json")
      .then(r => (r.ok ? r.json() : null))
      .then(geo => {
        if (cancelled || !geo?.features) return;
        const R = RADIUS * 1.004;
        const pts: number[] = [];
        const addRing = (ring: number[][]) => {
          for (let i = 0; i < ring.length - 1; i++) {
            const a = toVec(ring[i][1], ring[i][0], R);
            const b = toVec(ring[i + 1][1], ring[i + 1][0], R);
            pts.push(a.x, a.y, a.z, b.x, b.y, b.z);
          }
        };
        for (const f of geo.features) {
          const g = f.geometry;
          if (!g) continue;
          const polys =
            g.type === "Polygon"
              ? [g.coordinates]
              : g.type === "MultiPolygon"
                ? g.coordinates
                : [];
          for (const poly of polys) for (const ring of poly) addRing(ring);
        }
        const og = new THREE.BufferGeometry();
        og.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
        const om = new THREE.LineBasicMaterial({
          color: 0x3b82f6,
          transparent: true,
          opacity: 0.6,
        });
        globe.add(new THREE.LineSegments(og, om));
        disposables.push(og, om);
      })
      .catch(() => {});

    // Hubs (+ labels) — pickable
    const pickables: THREE.Object3D[] = [];
    const hubObjects: {
      dot: THREE.Mesh;
      halo: THREE.Mesh;
      sprite?: THREE.Sprite;
      loc: [number, number];
      region?: string;
    }[] = [];
    const arcObjects: {
      from: [number, number];
      to: [number, number];
      mat: THREE.MeshBasicMaterial;
      tube: THREE.Mesh;
      status?: CorridorStatus;
      baseStatus?: CorridorStatus;
      categories?: string[];
      fullCount: number;
    }[] = [];
    const labelTextures: THREE.Texture[] = [];
    const maxVal = Math.max(1, ...markers.map(m => m.value ?? 1));
    for (const m of markers) {
      const pos = toVec(m.location[0], m.location[1], RADIUS);
      const s = m.size ?? 0.6;
      const t = Math.min(1, (m.value ?? 1) / maxVal);
      const color = hubColor(t);
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.007 + 0.011 * s, 14, 14),
        new THREE.MeshBasicMaterial({ color })
      );
      dot.position.copy(pos);
      dot.userData = {
        type: "hub",
        id: m.id ?? m.label ?? "",
        label: m.label ?? m.id ?? "",
        value: m.value,
        topFrameworks: m.topFrameworks,
        location: m.location,
      };
      globe.add(dot);
      pickables.push(dot);

      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(0.02 + 0.045 * s, 14, 14),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.22,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      halo.position.copy(pos);
      globe.add(halo);

      let sprite: THREE.Sprite | undefined;
      if (m.label) {
        const made = makeLabel(m.label);
        sprite = made.sprite;
        sprite.position.copy(pos.clone().multiplyScalar(1.07));
        globe.add(sprite);
        labelTextures.push(made.texture);
      }
      hubObjects.push({
        dot,
        halo,
        sprite,
        loc: m.location,
        region: m.region,
      });
    }

    // Region filter: hide hubs outside the selected region.
    const applyRegion = () => {
      const r = regionFilterRef.current;
      for (const ho of hubObjects) {
        const on = !r || ho.region === r;
        ho.dot.visible = on;
        ho.halo.visible = on;
        if (ho.sprite) ho.sprite.visible = on && showLabelsRef.current;
      }
    };
    applyRegionRef.current = applyRegion;
    regionFilterRef.current = filterRegion ?? null;
    showLabelsRef.current = showLabels ?? true;
    applyRegion();

    // Corridor arcs — glowing tube + travelling pulse; pickable via a fat tube
    const pulses: {
      mesh: THREE.Mesh;
      curve: THREE.QuadraticBezierCurve3;
      t: number;
      speed: number;
    }[] = [];
    const nearestLabel = (loc: [number, number]) => {
      let best = "";
      let bestD = Infinity;
      for (const m of markers) {
        const d = (m.location[0] - loc[0]) ** 2 + (m.location[1] - loc[1]) ** 2;
        if (d < bestD) {
          bestD = d;
          best = m.label ?? m.id ?? "";
        }
      }
      return best;
    };
    for (const a of arcs) {
      const start = toVec(a.from[0], a.from[1], RADIUS);
      const end = toVec(a.to[0], a.to[1], RADIUS);
      const dist = start.distanceTo(end);
      const mid = start
        .clone()
        .add(end)
        .multiplyScalar(0.5)
        .normalize()
        .multiplyScalar(RADIUS + dist * 0.42);
      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);

      const tubeRadius =
        a.volume === "high" ? 0.006 : a.volume === "low" ? 0.003 : 0.0045;
      const tubeGeo = new THREE.TubeGeometry(curve, 72, tubeRadius, 8, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: a.status ? CORRIDOR_COLOR[a.status] : 0x38bdf8,
        transparent: true,
        opacity: 0.7,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      tube.userData = {
        type: "arc",
        id: `${a.from.join(",")}-${a.to.join(",")}`,
        label: a.label ?? "Cross-border corridor",
        status: a.status,
        volume: a.volume,
        dataCategories: a.dataCategories,
        from: a.from,
        to: a.to,
        fromLabel: nearestLabel(a.from),
        toLabel: nearestLabel(a.to),
      };
      globe.add(tube);
      pickables.push(tube);
      arcObjects.push({
        from: a.from,
        to: a.to,
        mat: tubeMat,
        tube,
        status: a.status,
        baseStatus: a.status,
        categories: a.dataCategories,
        fullCount: tubeGeo.index ? tubeGeo.index.count : 0,
      });
      disposables.push(tubeGeo, tubeMat);

      const pulse = new THREE.Mesh(
        new THREE.SphereGeometry(
          a.volume === "high" ? 0.014 : a.volume === "low" ? 0.008 : 0.011,
          8,
          8
        ),
        new THREE.MeshBasicMaterial({ color: 0x9be9ff })
      );
      globe.add(pulse);
      pulses.push({
        mesh: pulse,
        curve,
        t: Math.random(),
        speed:
          (a.volume === "high" ? 0.26 : a.volume === "low" ? 0.09 : 0.16) +
          Math.random() * 0.02,
      });
    }

    // Emphasis: highlight a selected hub (and touching corridors) OR a selected
    // corridor (and its two endpoint hubs).
    const sameLoc = (a: [number, number], b: [number, number]) =>
      Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) < 0.5;
    const arcMatches = (
      ao: { from: [number, number]; to: [number, number] },
      arc: { from: [number, number]; to: [number, number] }
    ) =>
      (sameLoc(ao.from, arc.from) && sameLoc(ao.to, arc.to)) ||
      (sameLoc(ao.from, arc.to) && sameLoc(ao.to, arc.from));
    const refreshArcs = () => {
      const arc = arcRef.current;
      for (const ao of arcObjects) {
        const emOn = arc
          ? arcMatches(ao, arc)
          : !hubLocRef.current ||
            sameLoc(ao.from, hubLocRef.current) ||
            sameLoc(ao.to, hubLocRef.current);
        const fOn =
          filterRef.current === "all" || ao.status === filterRef.current;
        const cOn =
          !categoryFilterRef.current ||
          (ao.categories?.includes(categoryFilterRef.current) ?? false);
        const hOn = !highRiskRef.current || ao.status !== "cleared";
        ao.tube.visible = fOn && cOn && hOn;
        ao.mat.opacity = emOn ? 0.95 : 0.08;
      }
    };
    refreshArcsRef.current = refreshArcs;
    const emphasizeHub = (loc: [number, number] | null) => {
      hubLocRef.current = loc;
      arcRef.current = null;
      refreshArcs();
      for (const ho of hubObjects) {
        ho.dot.scale.setScalar(loc && sameLoc(ho.loc, loc) ? 2.2 : 1);
      }
    };
    const emphasizeArc = (
      arc: { from: [number, number]; to: [number, number] } | null
    ) => {
      arcRef.current = arc;
      hubLocRef.current = null;
      refreshArcs();
      for (const ho of hubObjects) {
        const hl =
          arc && (sameLoc(ho.loc, arc.from) || sameLoc(ho.loc, arc.to));
        ho.dot.scale.setScalar(hl ? 2.2 : 1);
      }
    };
    emphasizeRef.current = emphasizeHub;
    emphasizeArcRef.current = emphasizeArc;
    const restoreSelection = () => {
      if (selArcRef.current) emphasizeArc(selArcRef.current);
      else emphasizeHub(selHubRef.current);
    };
    filterRef.current = filterStatus ?? "all";
    refreshArcs();

    // "What-if": simulate stricter rules — approval-required lanes as blocked.
    const applyWhatIf = () => {
      for (const ao of arcObjects) {
        const eff: CorridorStatus | undefined =
          whatIfRef.current && ao.baseStatus === "approval"
            ? "blocked"
            : ao.baseStatus;
        ao.status = eff;
        ao.tube.userData.status = eff;
        ao.mat.color.set(eff ? CORRIDOR_COLOR[eff] : 0x38bdf8);
      }
      refreshArcs();
    };
    applyWhatIfRef.current = applyWhatIf;
    whatIfRef.current = whatIf ?? false;
    applyWhatIf();

    // Time-lapse reveal: reset to fully drawn; animation happens in the loop.
    const resetReveal = () =>
      arcObjects.forEach(ao => ao.tube.geometry.setDrawRange(0, ao.fullCount));
    arcFullRevealRef.current = resetReveal;
    timelapseStartRef.current = timelapse ? performance.now() / 1000 : null;
    if (!timelapse) resetReveal();

    // Expanding pulse rings (spawned when a hub is selected)
    const rings: {
      mesh: THREE.Mesh;
      mat: THREE.MeshBasicMaterial;
      geo: THREE.RingGeometry;
      t: number;
    }[] = [];
    const spawnRing = (pos: THREE.Vector3, color: THREE.Color) => {
      const geo = new THREE.RingGeometry(0.018, 0.026, 48);
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(geo, mat);
      ring.position.copy(pos);
      ring.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 0, 1),
        pos.clone().normalize()
      );
      globe.add(ring);
      rings.push({ mesh: ring, mat, geo, t: 0 });
    };

    // Controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.5;
    controls.autoRotate = (autoRotate ?? true) && !reduceMotion;
    setAutoRotateRef.current = (v: boolean) => {
      controls.autoRotate = v && !reduceMotion;
    };
    rotateRef.current = (dx: number, dy: number) => {
      globe.rotation.y += dx;
      globe.rotation.x = Math.max(-0.6, Math.min(0.6, globe.rotation.x + dy));
    };
    controls.autoRotateSpeed = 0.6;
    controls.minPolarAngle = Math.PI * 0.15;
    controls.maxPolarAngle = Math.PI * 0.85;
    resetRef.current = () => {
      controls.reset();
    };

    // Auto-cycling spotlight tour
    let tourIdx = 0;
    let hoveredKey = "";
    let tourTimer = 0;
    const advanceTour = () => {
      if (tourRef.current && markers.length > 0) {
        const m = markers[tourIdx % markers.length];
        tourIdx++;
        emphasizeHub(m.location);
        spawnRing(
          toVec(m.location[0], m.location[1], RADIUS),
          new THREE.Color(0x7dd3fc)
        );
        const cnt = m.value ?? 0;
        setTourCaption(
          `${m.label ?? m.id ?? ""} · ${cnt} framework${cnt === 1 ? "" : "s"}`
        );
        onSelectRef.current?.({
          type: "hub",
          id: m.id ?? m.label ?? "",
          label: m.label ?? m.id ?? "",
          value: m.value,
        });
      }
      tourTimer = window.setTimeout(advanceTour, 3500 / tourSpeedRef.current);
    };
    tourTimer = window.setTimeout(advanceTour, 3500 / tourSpeedRef.current);

    // Bloom post-processing
    const composer = new EffectComposer(renderer);
    composer.setSize(size, size);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(
      new THREE.Vector2(size, size),
      0.75,
      0.55,
      0.82
    );
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    // Interaction
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos: { x: number; y: number } | null = null;

    const toNdc = (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
      return r;
    };

    const onPointerMove = (e: PointerEvent) => {
      const r = toNdc(e);
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(
        pickables.filter(o => o.visible !== false),
        false
      )[0];
      if (hit) {
        renderer.domElement.style.cursor = "pointer";
        const d = hit.object.userData as {
          label: string;
          value?: number;
          type: string;
          status?: CorridorStatus;
          topFrameworks?: string[];
          volume?: string;
          dataCategories?: string[];
          fromLabel?: string;
          toLabel?: string;
        };
        let text: string;
        if (d.type === "hub" && d.value != null) {
          text =
            `${d.label} · ${d.value} framework${d.value === 1 ? "" : "s"}` +
            (d.topFrameworks?.length ? `\n${d.topFrameworks.join(" · ")}` : "");
        } else {
          const parts = [d.label];
          if (d.fromLabel || d.toLabel) {
            parts.push(`${d.fromLabel} \u2192 ${d.toLabel}`);
          }
          const meta = [
            d.status ? CORRIDOR_LABEL[d.status] : "",
            d.volume ? `${d.volume} volume` : "",
          ]
            .filter(Boolean)
            .join(" · ");
          if (meta) parts.push(meta);
          if (d.dataCategories?.length) parts.push(d.dataCategories.join(", "));
          text = parts.join("\n");
        }
        setTip({
          x: e.clientX - r.left,
          y: e.clientY - r.top,
          text,
        });
        const ud = hit.object.userData as {
          type: string;
          id?: string;
          location?: [number, number];
          from?: [number, number];
          to?: [number, number];
        };
        const hk =
          ud.type === "hub"
            ? `hub:${ud.location?.join(",") ?? d.label}`
            : `arc:${ud.id ?? d.label}`;
        if (hk !== hoveredKey) {
          hoveredKey = hk;
          if (ud.type === "hub" && ud.location) {
            emphasizeHub(ud.location);
          } else if (ud.type === "arc" && ud.from && ud.to) {
            emphasizeArc({ from: ud.from, to: ud.to });
          }
        }
      } else {
        renderer.domElement.style.cursor = "grab";
        setTip(null);
        if (hoveredKey !== "") {
          hoveredKey = "";
          restoreSelection();
        }
      }
    };
    const onPointerLeave = () => {
      setTip(null);
      if (hoveredKey !== "") {
        hoveredKey = "";
        restoreSelection();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!downPos) return;
      const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      downPos = null;
      if (moved > 5) return; // treat as drag, not click
      toNdc(e);
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(
        pickables.filter(o => o.visible !== false),
        false
      )[0];
      if (hit && onSelectRef.current) {
        const d = hit.object.userData as GlobeSelection & {
          location?: [number, number];
        };
        if (d.type === "hub" && d.location) {
          const mesh = hit.object as THREE.Mesh;
          const mat = mesh.material as THREE.MeshBasicMaterial;
          emphasizeHub(d.location);
          spawnRing(
            mesh.position.clone(),
            mat instanceof THREE.MeshBasicMaterial
              ? mat.color
              : new THREE.Color(0x00d2ff)
          );
        } else {
          emphasizeHub(null);
        }
        onSelectRef.current({
          type: d.type,
          id: d.id,
          label: d.label,
          value: d.value,
          status: d.status,
          dataCategories: d.dataCategories,
          fromLabel: d.fromLabel,
          toLabel: d.toLabel,
        });
      } else if (!hit) {
        emphasizeHub(null);
      }
    };

    const canvas = renderer.domElement;
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerleave", onPointerLeave);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointerup", onPointerUp);

    // Loop (paused while the tab is hidden or the globe is off-screen)
    let raf = 0;
    let running = false;
    let inView = true;
    const clock = new THREE.Clock();
    const animate = () => {
      const dt = Math.min(clock.getDelta(), 0.05);
      const speedScale = reduceMotion ? 0.3 : 1;
      for (const p of pulses) {
        p.t = (p.t + dt * p.speed * speedScale) % 1;
        p.mesh.position.copy(p.curve.getPoint(p.t));
      }
      if (!reduceMotion) stars.rotation.y += dt * 0.005;
      if (timelapseStartRef.current != null) {
        const elapsed = performance.now() / 1000 - timelapseStartRef.current;
        arcObjects.forEach((ao, i) => {
          const r = Math.max(0, Math.min(1, (elapsed - i * 0.35) / 0.7));
          ao.tube.geometry.setDrawRange(0, Math.floor(ao.fullCount * r));
        });
      }
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i];
        r.t += dt * 1.6;
        r.mesh.scale.setScalar(1 + r.t * 4);
        r.mat.opacity = Math.max(0, 0.9 * (1 - r.t));
        if (r.t >= 1) {
          globe.remove(r.mesh);
          r.geo.dispose();
          r.mat.dispose();
          rings.splice(i, 1);
        }
      }
      controls.update();
      composer.render();
      raf = requestAnimationFrame(animate);
    };
    const start = () => {
      if (running) return;
      running = true;
      clock.getDelta();
      raf = requestAnimationFrame(animate);
    };
    const stop = () => {
      if (!running) return;
      running = false;
      cancelAnimationFrame(raf);
    };
    const updateRun = () => {
      if (inView && !document.hidden) start();
      else stop();
    };
    updateRun();

    const io = new IntersectionObserver(
      entries => {
        inView = entries[0]?.isIntersecting ?? true;
        updateRun();
      },
      { threshold: 0.05 }
    );
    io.observe(el);
    const onVisibility = () => updateRun();
    document.addEventListener("visibilitychange", onVisibility);

    const resize = () => {
      const w = el.clientWidth || size;
      renderer.setSize(w, w, false);
      composer.setSize(w, w);
      bloom.setSize(w, w);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(tourTimer);
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      ro.disconnect();
      controls.dispose();
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointerup", onPointerUp);
      labelTextures.forEach(t => t.dispose());
      rings.forEach(r => {
        r.geo.dispose();
        r.mat.dispose();
      });
      composer.dispose();
      scene.traverse(obj => {
        const o = obj as THREE.Mesh;
        o.geometry?.dispose?.();
        const mat = o.material;
        if (Array.isArray(mat)) mat.forEach(m => m.dispose());
        else mat?.dispose?.();
      });
      disposables.forEach(d => d.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode)
        renderer.domElement.parentNode.removeChild(renderer.domElement);
    };
  }, [markers, arcs]);

  // Controlled selection (e.g. from an external keyboard-accessible list).
  useEffect(() => {
    const m = markers.find(x => (x.id ?? x.label) === selectedId);
    selHubRef.current = m ? m.location : null;
    if (m) selArcRef.current = null;
    emphasizeRef.current(m ? m.location : null);
  }, [selectedId, markers]);

  // Controlled corridor selection → highlight its endpoints.
  useEffect(() => {
    selArcRef.current = selectedArc ?? null;
    if (selectedArc) selHubRef.current = null;
    emphasizeArcRef.current(selectedArc ?? null);
  }, [selectedArc]);

  // Controlled corridor-status filter.
  useEffect(() => {
    filterRef.current = filterStatus ?? "all";
    refreshArcsRef.current();
  }, [filterStatus]);

  // Controlled corridor data-category filter.
  useEffect(() => {
    categoryFilterRef.current = filterCategory ?? null;
    refreshArcsRef.current();
  }, [filterCategory]);

  // Controlled "high-risk only" filter (hide cleared corridors).
  useEffect(() => {
    highRiskRef.current = highRiskOnly ?? false;
    refreshArcsRef.current();
  }, [highRiskOnly]);

  // Controlled time-lapse reveal.
  useEffect(() => {
    timelapseStartRef.current = timelapse ? performance.now() / 1000 : null;
    if (!timelapse) arcFullRevealRef.current();
  }, [timelapse]);

  // Controlled region filter.
  useEffect(() => {
    regionFilterRef.current = filterRegion ?? null;
    applyRegionRef.current();
  }, [filterRegion]);

  // Controlled label visibility.
  useEffect(() => {
    showLabelsRef.current = showLabels ?? true;
    applyRegionRef.current();
  }, [showLabels]);

  // Controlled auto-rotate.
  useEffect(() => {
    setAutoRotateRef.current(autoRotate ?? true);
  }, [autoRotate]);

  // Controlled tour pacing.
  useEffect(() => {
    tourSpeedRef.current = tourSpeed;
  }, [tourSpeed]);

  // Controlled "what-if" stress test.
  useEffect(() => {
    whatIfRef.current = whatIf ?? false;
    applyWhatIfRef.current();
  }, [whatIf]);

  const downloadPng = () => {
    const canvas = ref.current?.querySelector(
      "canvas"
    ) as HTMLCanvasElement | null;
    if (!canvas) return;
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = "djac-global-regulatory-network.png";
    a.click();
  };

  const downloadReport = () => {
    const canvas = ref.current?.querySelector(
      "canvas"
    ) as HTMLCanvasElement | null;
    if (!canvas) return;
    const W = canvas.width;
    const H = canvas.height;
    const pad = Math.round(W * 0.06);
    const panelW = Math.round(W * 0.62);
    const out = document.createElement("canvas");
    out.width = W + panelW;
    out.height = H;
    const ctx = out.getContext("2d");
    if (!ctx) return;
    const bg = ctx.createLinearGradient(0, 0, out.width, out.height);
    bg.addColorStop(0, "#020a19");
    bg.addColorStop(1, "#04122b");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvas, 0, 0, W, H);
    const x = W + pad;
    let y = pad + Math.round(W * 0.04);
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#e6f2ff";
    ctx.font = `700 ${Math.round(W * 0.055)}px system-ui, sans-serif`;
    ctx.fillText("Global Regulatory Network", x, y);
    y += Math.round(W * 0.05);
    ctx.fillStyle = "#7f9dc0";
    ctx.font = `${Math.round(W * 0.03)}px system-ui, sans-serif`;
    ctx.fillText("DJAC · regulatory hubs & cross-border corridors", x, y);
    y += Math.round(W * 0.032);
    ctx.fillText(new Date().toISOString().slice(0, 10), x, y);
    y += Math.round(W * 0.075);
    const c = { cleared: 0, approval: 0, blocked: 0 };
    const reportList = reportArcs ?? arcs;
    for (const a of reportList) {
      const eff = whatIf && a.status === "approval" ? "blocked" : a.status;
      if (eff) c[eff as keyof typeof c]++;
    }
    const rows: Array<[string, string, string]> = [
      ["Regulatory hubs", String(markers.length), "#9bd6ff"],
      ["Cross-border corridors", String(reportList.length), "#9bd6ff"],
      ["Cleared", String(c.cleared), "#10b981"],
      ["Approval required", String(c.approval), "#f59e0b"],
      ["Blocked", String(c.blocked), "#ef4444"],
    ];
    ctx.font = `${Math.round(W * 0.034)}px system-ui, sans-serif`;
    for (const [label, val, color] of rows) {
      ctx.fillStyle = "#cfe3ff";
      ctx.fillText(label, x, y);
      ctx.fillStyle = color;
      ctx.textAlign = "right";
      ctx.fillText(val, out.width - pad, y);
      ctx.textAlign = "left";
      y += Math.round(W * 0.055);
    }
    const a = document.createElement("a");
    a.href = out.toDataURL("image/png");
    a.download = "djac-global-regulatory-network-report.png";
    a.click();
  };

  return (
    <div
      ref={ref}
      className={className}
      tabIndex={0}
      onKeyDown={e => {
        const step = 0.12;
        if (e.key === "ArrowLeft") {
          rotateRef.current(-step, 0);
          e.preventDefault();
        } else if (e.key === "ArrowRight") {
          rotateRef.current(step, 0);
          e.preventDefault();
        } else if (e.key === "ArrowUp") {
          rotateRef.current(0, -0.08);
          e.preventDefault();
        } else if (e.key === "ArrowDown") {
          rotateRef.current(0, 0.08);
          e.preventDefault();
        }
      }}
      style={{
        position: "relative",
        width: "100%",
        aspectRatio: "1 / 1",
        maxWidth: 520,
        margin: "0 auto",
        touchAction: "none",
        outline: "none",
      }}
    >
      {tip && (
        <div
          role="tooltip"
          style={{
            position: "absolute",
            left: Math.min(tip.x + 12, 360),
            top: Math.max(tip.y - 10, 4),
            pointerEvents: "none",
            background: "rgba(2,10,25,0.92)",
            border: "1px solid rgba(56,189,248,0.45)",
            borderRadius: 8,
            padding: "6px 10px",
            fontSize: 11,
            lineHeight: 1.5,
            color: "#c7e6ff",
            whiteSpace: "pre-line",
            maxWidth: 220,
          }}
        >
          {tip.text}
        </div>
      )}

      {/* Legend */}
      <div
        style={{
          position: "absolute",
          left: 8,
          bottom: 8,
          fontSize: 10,
          color: "#8fb4d6",
          lineHeight: 1.5,
          pointerEvents: "none",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span>few</span>
          <span
            style={{
              display: "inline-block",
              width: 54,
              height: 6,
              borderRadius: 3,
              background:
                "linear-gradient(90deg, hsl(188,90%,55%), hsl(173,90%,62%))",
            }}
          />
          <span>many</span>
        </div>
        <div>
          {t(
            "globe.hubLegend",
            "Hub size/colour = frameworks per jurisdiction"
          )}
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            marginTop: 3,
          }}
        >
          <span style={{ color: "#10b981" }}>●</span> cleared
          <span style={{ color: "#f59e0b" }}>●</span> approval
          <span style={{ color: "#ef4444" }}>●</span> blocked
        </div>
      </div>

      {/* Snapshot */}
      <button
        type="button"
        onClick={downloadPng}
        aria-label={t("globe.downloadPng", "Download globe as PNG")}
        style={{
          position: "absolute",
          right: 8,
          bottom: 8,
          background: "rgba(2,10,25,0.6)",
          border: "1px solid rgba(56,189,248,0.35)",
          borderRadius: 8,
          color: "#9bd6ff",
          fontSize: 11,
          padding: "4px 9px",
          cursor: "pointer",
        }}
      >
        PNG
      </button>

      {/* One-page report snapshot */}
      <button
        type="button"
        onClick={downloadReport}
        aria-label={`${t("globe.downloadReport", "Download one-page report")} · Report`}
        style={{
          position: "absolute",
          right: 8,
          bottom: 40,
          background: "rgba(2,10,25,0.6)",
          border: "1px solid rgba(56,189,248,0.35)",
          borderRadius: 8,
          color: "#9bd6ff",
          fontSize: 11,
          padding: "4px 9px",
          cursor: "pointer",
        }}
      >
        Report
      </button>

      {/* Reset view */}
      <button
        type="button"
        onClick={() => resetRef.current()}
        aria-label={t("globe.resetView", "Reset view")}
        style={{
          position: "absolute",
          left: 8,
          top: 8,
          background: "rgba(2,10,25,0.6)",
          border: "1px solid rgba(56,189,248,0.35)",
          borderRadius: 8,
          color: "#9bd6ff",
          fontSize: 12,
          padding: "3px 9px",
          cursor: "pointer",
        }}
      >
        ⟲
      </button>

      {/* Tour toggle */}
      <button
        type="button"
        onClick={() => {
          tourRef.current = !tourRef.current;
          setTouring(tourRef.current);
          if (!tourRef.current) setTourCaption(null);
        }}
        aria-pressed={touring}
        style={{
          position: "absolute",
          right: 8,
          top: 8,
          background: touring ? "rgba(0,210,255,0.2)" : "rgba(2,10,25,0.6)",
          border: "1px solid rgba(56,189,248,0.35)",
          borderRadius: 8,
          color: "#9bd6ff",
          fontSize: 11,
          padding: "4px 9px",
          cursor: "pointer",
        }}
      >
        {touring ? "■ Tour" : "▶ Tour"}
      </button>

      {/* Tour pacing */}
      <div
        style={{
          position: "absolute",
          right: 8,
          top: 44,
          display: "flex",
          gap: 2,
          background: "rgba(2,10,25,0.6)",
          border: "1px solid rgba(56,189,248,0.25)",
          borderRadius: 8,
          padding: 2,
        }}
        role="group"
        aria-label={t("globe.tourSpeed", "Tour speed")}
      >
        {[0.5, 1, 2].map(s => (
          <button
            key={s}
            type="button"
            aria-pressed={tourSpeed === s}
            onClick={() => setTourSpeed(s)}
            style={{
              fontSize: 10,
              padding: "2px 6px",
              borderRadius: 6,
              cursor: "pointer",
              border: "none",
              background:
                tourSpeed === s ? "rgba(0,210,255,0.25)" : "transparent",
              color: tourSpeed === s ? "#9bd6ff" : "#7f9dc0",
            }}
          >
            {s}×
          </button>
        ))}
      </div>

      {/* Tour caption */}
      {touring && tourCaption && (
        <div
          style={{
            position: "absolute",
            left: "50%",
            transform: "translateX(-50%)",
            bottom: 10,
            background: "rgba(2,10,25,0.82)",
            border: "1px solid rgba(56,189,248,0.35)",
            borderRadius: 8,
            padding: "5px 12px",
            color: "#cfe3ff",
            fontSize: 12,
            pointerEvents: "none",
            whiteSpace: "nowrap",
          }}
        >
          {tourCaption}
        </div>
      )}
    </div>
  );
}
