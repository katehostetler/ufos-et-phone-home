import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Globe from "react-globe.gl";
import type { GlobeMethods } from "react-globe.gl";
import * as THREE from "three";
import RecordModal from "./RecordModal";
import QueuePanel from "./QueuePanel";
import PinRail from "./PinRail";
import LunarMoon from "./LunarMoon";
import { makePushpin, pushpinHitAltitude, PUSHPIN } from "@/lib/pushpin";
import { applyCityLightShimmer } from "@/lib/globeShimmer";
import { releaseNumbers, releaseCounts, pad2 } from "@/lib/releases";
import FloatingUfos from "./FloatingUfos";
import type { Record, MediaType } from "@/types/record";

const COLORS: Record<MediaType, string> = {
  vid: "#ff3b3b",
  img: "#5ad7ff",
  pdf: "#b56cff", // violet — was gold, but it blended into the globe's amber city lights
};

// Glyphs for the hover tooltip (mirrors the dock chips: video ▶, photo ⊡, document ▤)
const PIN_GLYPHS: Record<MediaType, string> = {
  vid: "▶",
  img: "⊡",
  pdf: "▤",
};

// When one location holds a mix of record types, the pin takes the dominant
// type's colour; this breaks ties (document > photo > video — so a 1-pdf/1-vid
// spot like "Low Earth Orbit" reads as a gold document pin).
const TYPE_PRIORITY: Record<MediaType, number> = { pdf: 3, img: 2, vid: 1 };

/** Highlight colour for the pin you've selected (or the PinRail is flying you
 *  to) — the HUD green, deliberately not one of the media-type pin colours. */
const PIN_HIGHLIGHT = 0x6affc8;
const PIN_HIGHLIGHT_EMISSIVE = 0x2f7d5d;

type QueueType = MediaType | "noloc";

interface Props {
  records: Record[];
}

export default function GlobeApp({ records }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const globeRef = useRef<GlobeMethods | undefined>(undefined);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [isTouch, setIsTouch] = useState(false);
  const [modalRecords, setModalRecords] = useState<Record[] | null>(null);
  const [queueType, setQueueType] = useState<QueueType | null>(null);
  // which media type's pin-rail (slim left list) is open, if any
  const [pinRailType, setPinRailType] = useState<MediaType | null>(null);
  // release filter (null = all): dims the pins NOT in the chosen war.gov drop
  const [releaseFilter, setReleaseFilter] = useState<number | null>(null);
  // Saved camera position so we can restore the user's view after they close
  // a modal opened by clicking a pin.
  const savedPovRef = useRef<{ lat: number; lng: number; altitude: number } | null>(null);
  // pushpin meshes keyed by record id, so we can highlight the one the PinRail
  // is currently flying you to
  const pinMeshesRef = useRef<Map<string, any>>(new Map());
  const railHighlightedIdRef = useRef<string | null>(null);
  // OrbitControls handle — kept on a ref so the moon-click handler can pause
  // auto-rotation and modal-close can resume it.
  const controlsRef = useRef<any>(null);
  // lat/lng on the globe that currently points at the orbiting Moon (LunarMoon
  // updates this each frame) — so we can fly the camera "toward the Moon" when a
  // lunar record is picked from a rail.
  const moonDirRef = useRef<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    setIsTouch(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setIsTouch(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // listen for the dock chips' "open-queue" event from index.astro
  useEffect(() => {
    function onOpen(e: Event) {
      const detail = (e as CustomEvent<QueueType>).detail;
      if (detail) setQueueType(detail);
    }
    window.addEventListener("open-queue", onOpen);
    return () => window.removeEventListener("open-queue", onOpen);
  }, []);

  // listen for "open-record" CustomEvents dispatched by HallOfFameOverlay card
  // clicks. detail = record id. Look up the record, fly the globe to its pin
  // (if it has a location), and open the existing RecordModal. Mirrors the
  // pin-click flow so closing the modal restores the prior camera POV.
  useEffect(() => {
    function onOpenRecord(e: Event) {
      const id = (e as CustomEvent<string>).detail;
      if (!id) return;
      const rec = records.find((r) => r.id === id);
      if (!rec) return;
      if (rec.hasLocation && rec.location && globeRef.current) {
        savedPovRef.current = (globeRef.current as any).pointOfView() ?? null;
        globeRef.current.pointOfView(
          { lat: rec.location.lat, lng: rec.location.lng, altitude: 1.7 },
          1000,
        );
      }
      setModalRecords([rec]);
    }
    window.addEventListener("open-record", onOpenRecord);
    return () => window.removeEventListener("open-record", onOpenRecord);
  }, [records]);

  // Highlight (white beacon, grown) the pin the PinRail / queue is currently
  // flying you to, and restore the previously-highlighted one — so when several
  // pins are nearby you can tell which one it just moved you to. Pass null to
  // clear (e.g. when the rail closes). Pins are keyed by location name.
  const highlightPin = useCallback((rec: Record | null) => {
    const restore = (key: string) => {
      const m = pinMeshesRef.current.get(key);
      if (!m) return;
      m.scale.setScalar(1);
      const bead = m.userData?.bead;
      if (bead) {
        bead.material.color.copy(m.userData.defaultColor);
        bead.material.emissive.copy(m.userData.defaultEmissive);
      }
      if (m.userData?.halo) m.userData.halo.material.color.copy(m.userData.defaultHaloColor);
    };
    const key = rec?.location?.name ?? null;
    const prev = railHighlightedIdRef.current;
    if (prev === key) return;
    if (prev) restore(prev);
    railHighlightedIdRef.current = key;
    if (key) {
      const m = pinMeshesRef.current.get(key);
      if (m) {
        // Pump the active pin up hard — extra hard on touch, where the bottom
        // sheet eats the lower half of the screen and a subtle cue would be
        // lost. Green bead + green halo + scale = unmistakably "this one".
        m.scale.setScalar(isTouch ? 2.8 : 1.8);
        const bead = m.userData?.bead;
        if (bead) {
          bead.material.color.setHex(PIN_HIGHLIGHT);
          bead.material.emissive.setHex(PIN_HIGHLIGHT_EMISSIVE);
        }
        if (m.userData?.halo) m.userData.halo.material.color.setHex(PIN_HIGHLIGHT);
      }
    }
  }, [isTouch]);

  // Clear the pin beacon whenever the PinRail closes (by ✕, by clicking the
  // globe, or by toggling its chip off).
  useEffect(() => {
    if (!pinRailType) highlightPin(null);
  }, [pinRailType, highlightPin]);

  // resize globe to container
  useEffect(() => {
    if (!containerRef.current) return;
    const fit = () => {
      const r = containerRef.current!.getBoundingClientRect();
      setSize({ w: r.width, h: r.height });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(containerRef.current);
    window.addEventListener("resize", fit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, []);

  // start orbit + initial pose + add 3D star background
  useEffect(() => {
    if (!globeRef.current) return;
    const controls = globeRef.current.controls() as any;
    controlsRef.current = controls;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.45;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onStart = () => {
      controls.autoRotate = false;
      if (timer) clearTimeout(timer);
    };
    const onEnd = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => (controls.autoRotate = true), 4000);
    };
    controls.addEventListener("start", onStart);
    controls.addEventListener("end", onEnd);

    // Don't burn GPU spinning the globe when the tab is hidden. (The globe.gl
    // RAF still runs, but with autoRotate off + nothing else moving the scene
    // it costs almost nothing per frame.) Restore on return.
    let wasAutoRotating = true;
    const onVisibility = () => {
      if (document.hidden) {
        wasAutoRotating = controls.autoRotate;
        controls.autoRotate = false;
      } else if (wasAutoRotating) {
        controls.autoRotate = true;
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    globeRef.current.pointOfView({ lat: 28, lng: 50, altitude: 2.4 }, 0);

    // 3D starfield: three layers of points at different distances for parallax
    // depth. They're rendered FIRST (renderOrder -1) with depthTest off, so the
    // opaque globe always paints over them — i.e. stars only ever show in the
    // black space *around* the globe, never on it, regardless of zoom. And
    // sizeAttenuation is off, so they stay a fixed pixel size and never balloon
    // into big squares when the camera moves.
    const scene = globeRef.current.scene();
    const stars: THREE.Points[] = [];

    const makeStarLayer = (count: number, radius: number, sizePx: number, brightness: number) => {
      const positions = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        // uniformly distributed points on a sphere (Marsaglia method)
        let x: number, y: number, z: number, len: number;
        do {
          x = Math.random() * 2 - 1;
          y = Math.random() * 2 - 1;
          z = Math.random() * 2 - 1;
          len = x * x + y * y + z * z;
        } while (len > 1 || len === 0);
        const norm = radius / Math.sqrt(len);
        positions[i * 3] = x * norm;
        positions[i * 3 + 1] = y * norm;
        positions[i * 3 + 2] = z * norm;
        // subtle colour variation: mostly white, a few warm/cool — scaled by the
        // layer's brightness so the far layers read dimmer (opaque points, so we
        // bake the "opacity" into the colour rather than blending).
        const tint = Math.random();
        let r: number, g: number, b: number;
        if (tint > 0.95) { r = 1.0; g = 0.78; b = 0.65; }       // warm
        else if (tint > 0.88) { r = 0.78; g = 0.85; b = 1.0; }  // cool
        else { const k = 0.82 + Math.random() * 0.18; r = k; g = k; b = k; }
        colors[i * 3] = r * brightness;
        colors[i * 3 + 1] = g * brightness;
        colors[i * 3 + 2] = b * brightness;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      const mat = new THREE.PointsMaterial({
        size: sizePx,
        sizeAttenuation: false, // fixed pixel size — never balloons when zooming
        vertexColors: true,
        transparent: false,
        depthTest: false,
        depthWrite: false,
      });
      const points = new THREE.Points(geo, mat);
      points.renderOrder = -1; // draw before the (opaque) globe so it paints over them
      points.frustumCulled = false;
      scene.add(points);
      stars.push(points);
      return { geo, mat };
    };

    // Star counts kept modest — three THREE.Points layers cost 3 draw calls
    // regardless, but fewer verts = a little less to build at startup and to
    // transform each frame. ~2k total still reads as a dense starfield.
    const layers = [
      makeStarLayer(650, 600, 2.3, 1.0),   // bright near layer
      makeStarLayer(1000, 1000, 1.5, 0.62), // medium
      makeStarLayer(550, 1500, 1.0, 0.4),   // distant haze
    ];

    // Crisp up the earth texture: max anisotropic filtering keeps it sharp at
    // glancing angles and when zoomed in, instead of going blurry.
    const globeMat = (globeRef.current as any).globeMaterial?.();
    const renderer = (globeRef.current as any).renderer?.();
    // Cap the device-pixel-ratio: a Retina/4K screen otherwise renders 4–9×
    // the pixels of a 1× display, which is the single biggest FPS lever. 1.5 is
    // a sweet spot — still crisp, ~half the fill cost of a full 2× render.
    if (renderer?.setPixelRatio) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    }
    if (globeMat && renderer?.capabilities?.getMaxAnisotropy) {
      const maxAniso = renderer.capabilities.getMaxAnisotropy();
      for (const m of [globeMat.map, globeMat.bumpMap, globeMat.specularMap, globeMat.emissiveMap]) {
        if (m) {
          m.anisotropy = maxAniso;
          m.needsUpdate = true;
        }
      }
    }

    // Subtly twinkle the night-earth city lights via a fragment-shader patch.
    // Respect prefers-reduced-motion: skip if the user has it enabled.
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let stopShimmer: (() => void) | null = null;
    if (!reduceMotion && globeMat) {
      stopShimmer = applyCityLightShimmer(globeMat, { intensity: 0.45, rate: 1.1 });
    }

    return () => {
      controls.removeEventListener("start", onStart);
      controls.removeEventListener("end", onEnd);
      document.removeEventListener("visibilitychange", onVisibility);
      if (timer) clearTimeout(timer);
      for (const s of stars) scene.remove(s);
      for (const l of layers) {
        l.geo.dispose();
        l.mat.dispose();
      }
      if (stopShimmer) stopShimmer();
    };
  }, []);

  // lunar records (Apollo 12 / 17) — these get a marker ON the orbiting Moon
  // instead of a misleading pin on the Earth globe.
  const moonRecords = useMemo(
    () =>
      records
        .filter((r) => r.location?.name === "Moon")
        .slice()
        .sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.id.localeCompare(b.id)),
    [records],
  );

  // Globe pins — ONE pin per location, all the SAME size; what changes with the
  // record count is the PULSE RING around it (`_ringRadius` below) — a busy spot
  // throws off a big ring, a lone record a small one. (Scattering co-located
  // records over an area was a worse idea — the geocoder only knows the place
  // name, e.g. "Western United States", not 25 distinct coords. Scaling the pin
  // itself looked like a lollipop.) The pin is coloured by the dominant media
  // type (ties: document > photo > video). Clicking it pulls up *every* record
  // at that location.
  const points = useMemo(() => {
    const byLoc = new Map<string, Record[]>();
    for (const r of records) {
      if (!r.hasLocation || !r.location || r.location.name === "Moon") continue;
      const arr = byLoc.get(r.location.name);
      if (arr) arr.push(r);
      else byLoc.set(r.location.name, [r]);
    }
    type PinEntry = Record & {
      _pinLat: number;
      _pinLng: number;
      _pinType: MediaType;
      _count: number;
      _ring: boolean;
      _ringRadius: number;
      _hasNew: boolean;
      _releases: Set<number>;
    };
    const out: PinEntry[] = [];
    for (const recs of byLoc.values()) {
      const loc = recs[0].location!;
      const n = recs.length;
      const counts: Record<MediaType, number> = { vid: 0, img: 0, pdf: 0 };
      for (const r of recs) counts[r.mediaType]++;
      let best: MediaType = "pdf";
      for (const t of ["vid", "img", "pdf"] as MediaType[]) {
        if (counts[t] > counts[best] || (counts[t] === counts[best] && TYPE_PRIORITY[t] > TYPE_PRIORITY[best])) best = t;
      }
      const rep = recs.find((r) => r.mediaType === best) ?? recs[0];
      out.push({
        ...rep,
        _pinLat: loc.lat,
        _pinLng: loc.lng,
        _pinType: best,
        _count: n,
        _ring: true,
        // the "spot circle" — grows with the record count, capped so it doesn't
        // swallow a continent
        _ringRadius: Math.min(2 + (n - 1) * 0.35, 8),
        // any record here from a release after the first → subtle "new" cue
        _hasNew: recs.some((r) => r.release >= 2),
        // which release(s) this location's records belong to — for the filter
        _releases: new Set(recs.map((r) => r.release)),
      });
    }
    return out;
  }, [records]);

  // every pin pulses; the ring size carries the record-count signal
  const rings = useMemo(() => points.filter((p) => p._ring), [points]);

  // Distinct releases present + per-release counts — for the globe release filter
  const releaseChips = useMemo(() => releaseNumbers(records), [records]);
  const relCounts = useMemo(() => releaseCounts(records), [records]);
  // The newest drop — the "NEW: RELEASE NN" shortcut filters straight to it.
  const latestRel = releaseChips.length ? releaseChips[releaseChips.length - 1] : 1;

  // when the queue's active record changes, fly the globe to that location and
  // light its pin up (white beacon) so it's obvious which one you were moved to
  const onQueueActiveChange = useCallback(
    (rec: Record) => {
      if (!rec.location || !globeRef.current) return;
      if (rec.location.name === "Moon") {
        // lunar record — swing the camera toward the orbiting Moon (it ends up
        // roughly centred, in front of the Earth) instead of just zooming out
        const d = moonDirRef.current;
        globeRef.current.pointOfView(
          d ? { lat: d.lat, lng: d.lng, altitude: 3.0 } : { altitude: 3.2 },
          900,
        );
        highlightPin(null); // lunar records aren't Earth pins
        return;
      }
      globeRef.current.pointOfView(
        { lat: rec.location.lat, lng: rec.location.lng, altitude: 1.7 },
        900,
      );
      highlightPin(rec);
    },
    [highlightPin],
  );

  const openLocationModal = useCallback(
    (p: Record) => {
      if (!p.location) return;
      const same = records.filter(
        (r) => r.hasLocation && r.location?.name === p.location?.name,
      );
      if (same.length === 0) return;
      // Snapshot the user's current view so we can return them here on close.
      if (globeRef.current) {
        savedPovRef.current = (globeRef.current as any).pointOfView() ?? null;
        // On touch the bottom sheet covers the lower ~half of the screen, so a
        // pin tapped down there is hidden — you can't see which one you picked.
        // Recenter on it (the saved POV is restored on close). Desktop's panel
        // docks to the left with plenty of globe still showing, so leave the
        // camera be there — just light the pin up.
        if (isTouch && p.location.name !== "Moon") {
          globeRef.current.pointOfView(
            { lat: p.location.lat, lng: p.location.lng, altitude: 1.7 },
            800,
          );
        }
      }
      highlightPin(p);
      setModalRecords(same);
    },
    [records, isTouch, highlightPin],
  );

  const closeModalPreservingView = useCallback(() => {
    setModalRecords(null);
    // Drop the "this is the pin you opened" highlight — unless a rail/queue is
    // still open, in which case that surface owns the highlight (its active item).
    if (!pinRailType && !queueType) highlightPin(null);
    // Resume auto-rotation (the Moon click pauses it while you read its reports).
    if (controlsRef.current) controlsRef.current.autoRotate = true;
    // Restore the camera position the user was at before they clicked.
    if (globeRef.current && savedPovRef.current) {
      (globeRef.current as any).pointOfView(savedPovRef.current, 700);
      savedPovRef.current = null;
    }
  }, [highlightPin, pinRailType, queueType]);

  // A single tap/click on a pin opens the record (a bottom sheet on mobile, the
  // left-docked panel on desktop) and lights that pin up so it's obvious which
  // one you picked. On touch we also recenter the camera on it (the sheet hides
  // half the screen); on desktop the camera stays put. Either way the prior
  // view is restored when the modal closes.
  const onPointClick = useCallback(
    (point: object) => {
      openLocationModal(point as Record);
    },
    [openLocationModal],
  );

  // ── memoized Globe accessor props ──────────────────────────────────────────
  // react-globe.gl re-applies a prop (and re-runs the underlying layer setup)
  // whenever its identity changes — so an inline arrow here would rebuild every
  // pushpin mesh on every GlobeApp re-render (e.g. opening a modal). Keep them
  // stable; only `isTouch` actually affects them.
  const pointLat = useCallback((d: any) => d._pinLat ?? d.location.lat, []);
  const pointLng = useCallback((d: any) => d._pinLng ?? d.location.lng, []);
  // All pins the same size, so the hit-target is uniform too (just generous —
  // much bigger than the bead, extra fat on touch). The cylinder is tall enough
  // to fully enclose the visible marker so a click on the bead always lands in
  // it, even with the pin near the globe's limb.
  const pointAltitude = useCallback(() => pushpinHitAltitude({ touch: isTouch }), [isTouch]);
  const pointRadius = useCallback(() => PUSHPIN.beadRadius * (isTouch ? 9 : 3.5), [isTouch]);
  const pointLabel = useCallback(
    (d: any) => {
      // Hover tooltip — desktop (fine-pointer) only. Touch devices get the
      // bottom-sheet preview instead, so suppress the floating label there.
      // Outlined in the (dominant) file-type colour with the file-type glyph.
      // Multi-record locations get a big bright "N RECORDS" badge up top.
      if (isTouch) return "";
      const t: MediaType = d._pinType ?? d.mediaType;
      const n: number = d._count ?? 1;
      const countBadge = n > 1 ? `<span class="pt-count">${n} RECORDS</span>` : "";
      const newBadge = d._hasNew ? `<span class="pt-new">NEW</span>` : "";
      const meta = n > 1 ? "CLICK TO BROWSE ALL" : escapeHtml(d.agency) + (d.year ? " · " + d.year : "");
      return `<div class="pin-tooltip ${t}">
            <div class="loc"><span class="pt-icon">${PIN_GLYPHS[t] ?? ""}</span>${escapeHtml(d.location.name)}${countBadge}${newBadge}</div>
            <div class="ttl">${escapeHtml(truncate(d.title, 60))}</div>
            <div class="meta">${meta}</div>
          </div>`;
    },
    [isTouch],
  );
  // (No hover-"jump" — toggling a clustered pin's scale as the raycaster flipped
  // between neighbours made pins flicker. Hover feedback is the tooltip; the
  // beacon highlight is reserved for the PinRail "you're being flown here" cue.)
  const customThreeObject = useCallback(
    (d: any) => {
      const dim = releaseFilter != null && !(d._releases as Set<number> | undefined)?.has(releaseFilter);
      const m = makePushpin({
        color: COLORS[(d._pinType ?? d.mediaType) as MediaType],
        touch: isTouch,
        newAccent: !!d._hasNew,
        dim,
      });
      // The visible pushpin must be invisible to the raycaster: clicks/hovers
      // belong to the transparent pointsData hit-cylinder under it. Otherwise the
      // bead — which sits closer to the camera than the cylinder — is the nearest
      // ray hit, so globe.gl treats the click as a "custom layer" hit (which we
      // don't handle) and onPointClick never fires. Disable raycast on the whole
      // group + every child.
      m.traverse((o: THREE.Object3D) => {
        o.raycast = () => {};
      });
      pinMeshesRef.current.set(d.location.name, m);
      return m;
    },
    [isTouch, releaseFilter],
  );
  const customThreeObjectUpdate = useCallback((obj: any, d: any) => {
    if (!globeRef.current) return;
    const surf = (globeRef.current as any).getCoords(d._pinLat ?? d.location.lat, d._pinLng ?? d.location.lng, 0);
    obj.position.set(surf.x, surf.y, surf.z);
    // After lookAt + rotateX(-90°), local +Y points radially outward — matching
    // the pushpin geometry built from y=0 (surface) upward.
    obj.lookAt(0, 0, 0);
    obj.rotateX(-Math.PI / 2);
  }, []);
  // ring pulse coloured by the pin's type, fading out as it expands. When a
  // release filter is active, the off-release rings fade to a faint grey.
  const ringColor = useCallback(
    (d: any) => {
      const dim = releaseFilter != null && !(d._releases as Set<number> | undefined)?.has(releaseFilter);
      if (dim) return (t: number) => `rgba(140,150,160, ${(1 - t) * 0.1})`;
      const rgb =
        d._pinType === "vid" ? "255,59,59" : d._pinType === "img" ? "90,215,255" : "181,108,255";
      return (t: number) => `rgba(${rgb}, ${(1 - t) * 0.7})`;
    },
    [releaseFilter],
  );
  const ringMaxRadius = useCallback((d: any) => d._ringRadius ?? 3.5, []);

  return (
    <>
      {/* "NEW: RELEASE NN" shortcut — a prominent main-page CTA that filters the
          globe straight to the newest war.gov drop (dims the older pins, like the
          REL filter). Unlike that terse top-right filter it stays visible on
          mobile too. Shown only once a second drop exists. */}
      {releaseChips.length > 1 && (
        <button
          type="button"
          className={`new-release-shortcut${releaseFilter === latestRel ? " active" : ""}`}
          onClick={() => setReleaseFilter((cur) => (cur === latestRel ? null : latestRel))}
          aria-pressed={releaseFilter === latestRel}
          title={`Filter the globe to the newest drop — Release ${pad2(latestRel)} (${relCounts[latestRel]} records)`}
        >
          <span className="nrs-dot" aria-hidden="true" />
          NEW: RELEASE {pad2(latestRel)}
        </button>
      )}

      {/* Release filter — sits just under the TRACKING ticker (top-right). Lets
          a returning visitor focus the new drop: picking a release dims the
          pins of the other release(s) (dim, don't hide) so the chosen drop pops.
          Hidden until more than one release is present. */}
      {releaseChips.length > 1 && (
        <div className="release-filter" role="group" aria-label="Filter the globe by war.gov release">
          <button
            type="button"
            className={`rel-btn ${releaseFilter === null ? "active" : ""}`}
            onClick={() => setReleaseFilter(null)}
            title="Show all releases"
          >
            ALL
          </button>
          {releaseChips.map((n) => (
            <button
              key={n}
              type="button"
              className={`rel-btn ${releaseFilter === n ? "active" : ""}`}
              onClick={() => setReleaseFilter((cur) => (cur === n ? null : n))}
              title={`Show only Release ${pad2(n)} (${relCounts[n]} records)`}
            >
              REL {pad2(n)}
            </button>
          ))}
        </div>
      )}

      {/* Type chips — open the slim PinRail browser for that media type. These
          count records that HAVE a mappable location (so vid+img+pdf here sums to
          114, not 161); the trailing "LOCATION UNKNOWN" chip carries the other 47
          (records the files give no location for) and links to the /no-location
          page. 114 + 47 = 161. (No "BROWSE PINS" label — the coloured chips read
          as a pin browser on their own.) */}
      <div className="filterbar">
        {(["vid", "img", "pdf"] as MediaType[]).map((t) => {
          const labels = { vid: "VIDEO", img: "PHOTO", pdf: "DOCUMENT" } as const;
          const counts = {
            vid: records.filter((r) => r.mediaType === "vid" && r.hasLocation).length,
            img: records.filter((r) => r.mediaType === "img" && r.hasLocation).length,
            pdf: records.filter((r) => r.mediaType === "pdf" && r.hasLocation).length,
          };
          return (
            <span
              key={t}
              role="button"
              tabIndex={0}
              className={`chip ${t} active ${pinRailType === t ? "open" : ""}`}
              onClick={() => setPinRailType((cur) => (cur === t ? null : t))}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setPinRailType((cur) => (cur === t ? null : t));
                }
              }}
              title={`Browse ${labels[t].toLowerCase()} pins`}
            >
              <span className="swatch"></span>
              {labels[t]} · {counts[t]}
            </span>
          );
        })}
        {(() => {
          const noLocCount = records.filter((r) => !r.hasLocation).length;
          return (
            <a
              href="/no-location"
              className="chip noloc active"
              title={`Browse the ${noLocCount} records whose files give no location — they can't be pinned to the globe`}
            >
              <span className="swatch"></span>
              <span className="noloc-full">LOCATION UNKNOWN</span>
              <span className="noloc-short">NO LOCATION</span>
              {" · "}
              {noLocCount}
            </a>
          );
        })()}
      </div>

      {/* slim left-docked pin browser */}
      <PinRail
        type={pinRailType}
        allRecords={records}
        onClose={() => setPinRailType(null)}
        onActiveChange={onQueueActiveChange}
        onSelect={(rec) => {
          // snapshot the rail's current view so closing the modal returns here
          if (globeRef.current) {
            savedPovRef.current = (globeRef.current as any).pointOfView() ?? null;
          }
          setModalRecords([rec]);
        }}
      />

      {/* globe stage */}
      <div ref={containerRef} className="globe-stage">
        <Globe
          ref={globeRef}
          width={size.w}
          height={size.h}
          backgroundColor="rgba(0,0,0,0)"
          globeImageUrl="/textures/earth-night.jpg"
          bumpImageUrl="https://unpkg.com/three-globe@2.27.2/example/img/earth-topology.png"
          showAtmosphere={true}
          atmosphereColor="#5ab4ff"
          atmosphereAltitude={0.28}
          /* The pushpin's clickable hit-target. We keep pointsData (it owns
             native hover/click) but render it transparent — the visible pin is
             the customLayer group below. The hit volume sits roughly where the
             bead is, so clicking the bead always registers. */
          pointsData={points}
          pointLat={pointLat}
          pointLng={pointLng}
          pointAltitude={pointAltitude}
          pointRadius={pointRadius}
          /* These point cylinders are the invisible (transparent) hit-volumes —
             never seen, so they don't need many radial segments. 6 is plenty
             for a raycast target and halves their vertex count. */
          pointResolution={6}
          pointColor={() => "rgba(0,0,0,0)"}
          pointLabel={pointLabel}
          onPointClick={onPointClick}
          /* The visible pushpin — a customLayer group (chrome needle + glossy
             colored bead). Built once with the right dimensions; the update
             function only positions and orients it so local +Y points radially
             outward from the surface. */
          customLayerData={points}
          customThreeObject={customThreeObject}
          customThreeObjectUpdate={customThreeObjectUpdate}
          ringsData={rings}
          ringLat={pointLat}
          ringLng={pointLng}
          ringColor={ringColor}
          ringMaxRadius={ringMaxRadius}
          ringPropagationSpeed={2.4}
          ringRepeatPeriod={1600}
        />
        {/* Floating UFOs easter egg — Three.js meshes injected into the same scene */}
        <FloatingUfos globeRef={globeRef} isTouch={isTouch} />
        {/* Orbiting Moon — hosts the lunar (Apollo) records instead of Earth pins */}
        {moonRecords.length > 0 && (
          <LunarMoon
            globeRef={globeRef}
            records={moonRecords}
            dirRef={moonDirRef}
            onSelect={(recs) => {
              savedPovRef.current = (globeRef.current as any)?.pointOfView() ?? null;
              // Clicking the Moon pauses the globe's spin while you read its
              // reports; closing the modal resumes it (see closeModalPreservingView).
              if (controlsRef.current) controlsRef.current.autoRotate = false;
              setModalRecords(recs);
            }}
          />
        )}
      </div>

      {/* modal — bottom sheet on mobile, left-docked panel on desktop */}
      {modalRecords && (
        <RecordModal records={modalRecords} onClose={closeModalPreservingView} closeLabel="BACK TO GLOBE" />
      )}

      {/* queue / coverflow browser */}
      {queueType && (
        <QueuePanel
          type={queueType}
          allRecords={records}
          onClose={() => {
            setQueueType(null);
            highlightPin(null);
          }}
          onActiveChange={onQueueActiveChange}
        />
      )}
    </>
  );
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

/**
 * Build a single 3D location-pin mesh.
 * - cone body that tapers from a sharp tip (touching surface) up to a wider top
 * - spherical head sitting on top, slightly larger than the cone
 * - small white specular highlight on the head for that "shiny" look
 *
 * Materials are MeshPhongMaterial so they pick up globe.gl's directional
 * lighting and look photorealistic instead of flat.
 *
 * Local frame: tip at y=0, head centered at y≈3. After we lookAt(0,0,0) +
 * rotateX(π/2) in the update fn, +Y becomes radially outward, so the tip
 * lands on the surface and the head floats above.
 */
function makePin3D(colorHex: string): THREE.Group {
  const color = new THREE.Color(colorHex);
  const group = new THREE.Group();

  // Cone body — thin tip at bottom (y=0), wide top (y=2.2)
  const bodyGeo = new THREE.CylinderGeometry(0.7, 0.06, 2.2, 18, 1, false);
  const bodyMat = new THREE.MeshPhongMaterial({
    color,
    shininess: 60,
    specular: new THREE.Color(0x444444),
    emissive: color.clone().multiplyScalar(0.12),
  });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = 1.1; // tip at y=0
  group.add(body);

  // Sphere head sits just above the wide end of the cone
  const headGeo = new THREE.SphereGeometry(0.85, 22, 22);
  const headMat = new THREE.MeshPhongMaterial({
    color: color.clone().offsetHSL(0, 0, 0.05),
    shininess: 110,
    specular: new THREE.Color(0x666666),
    emissive: color.clone().multiplyScalar(0.22),
  });
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.y = 2.85;
  group.add(head);

  // Specular highlight — small offset white sphere makes the head feel polished
  const dotGeo = new THREE.SphereGeometry(0.22, 10, 10);
  const dotMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const dot = new THREE.Mesh(dotGeo, dotMat);
  dot.position.set(0.32, 3.2, 0.32);
  group.add(dot);

  return group;
}
