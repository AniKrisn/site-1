import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { attachDodgeText, detachDodgeText, setObstacles } from "./dodge";
import { drawRectD } from "./sketch";
import { Landscape } from "./Landscape";
import { Birds } from "./Birds";
import { Stars } from "./Stars";
import { Flow } from "./Flow";
import { useWide } from "./wide";

const STROKE_WIDTH = 4;
/* More words than this in the tree's way and it bows out instead of parting them. */
const CROWDED = 12;
const ROUNDNESS = 24;

/* A tldraw draw-style rectangle border: measures its own box and renders the
   double-pass inky path. When given a clipId it also emits a clipPath of the
   first pass, so the element underneath can be clipped to the same wobbly
   outline instead of leaking past it. Positioned by the .sketch-* classes. */
function SketchBorder({
  seed,
  className,
  clipId,
}: {
  seed: string;
  className: string;
  clipId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  // measured before paint, otherwise the first frame is a bare square card
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setSize({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ w: width, h: height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const opts = { strokeWidth: STROKE_WIDTH, seed, roundness: ROUNDNESS };

  return (
    <div ref={ref} className={`sketch ${className}`} aria-hidden="true">
      {size && (
        <svg>
          {clipId && (
            <clipPath id={clipId}>
              <path d={`${drawRectD(size.w, size.h, { ...opts, passes: 1 })}Z`} />
            </clipPath>
          )}
          <path d={drawRectD(size.w, size.h, opts)} />
        </svg>
      )}
    </div>
  );
}

const CELL = 14;
const DISSOLVE_MS = 700;
const INK = "#111113";

/* The beetle behind a black sheet that breaks up cell by cell once it has
   loaded. The canvas holds one pixel per cell and is scaled up unsmoothed. */
function Beetle() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [done, setDone] = useState(false);

  // filled before paint, otherwise the beetle's blank page shows through
  useLayoutEffect(() => {
    const cv = ref.current;
    const box = cv?.parentElement;
    if (!cv || !box) return;
    cv.width = Math.ceil(box.clientWidth / CELL);
    cv.height = Math.ceil(box.clientHeight / CELL);
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = INK;
    ctx.fillRect(0, 0, cv.width, cv.height);
  }, []);

  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!loaded || !cv || !ctx) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDone(true);
      return;
    }
    const cells = Array.from({ length: cv.width * cv.height }, (_, i) => i);
    for (let i = cells.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cells[i], cells[j]] = [cells[j], cells[i]];
    }
    let cleared = 0;
    let id = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const upTo = Math.min(1, (now - t0) / DISSOLVE_MS) * cells.length;
      for (; cleared < upTo; cleared++) {
        const c = cells[cleared];
        ctx.clearRect(c % cv.width, Math.floor(c / cv.width), 1, 1);
      }
      if (cleared < cells.length) id = requestAnimationFrame(step);
      else setDone(true);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [loaded]);

  return (
    <>
      <iframe
        className="beetle-bg"
        src="/beetle/index.html?embed"
        title="Beetle"
        tabIndex={-1}
        onLoad={() => setLoaded(true)}
      />
      {!done && <canvas ref={ref} className="beetle-veil" />}
    </>
  );
}

/* Site-wide chrome: the live Beetle canvas is a back-card drop shadow behind
   the content card; both get hand-drawn tldraw-style borders and are clipped
   to them. */
export function Frame() {
  const cardRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const wide = useWide();

  /* After each navigation, split the page's text into word spans that slide
     aside when a bird or the tree crown overlaps them. */
  useEffect(() => {
    const card = cardRef.current;
    // phones have no scene to make way for
    if (!card || !wide) return;
    let id = 0;
    const target = () =>
      card.querySelector<HTMLElement>("article, .sections");
    /* Where a few words meet the tree they part round it: its crown is
       handed to the word-dodging as a pile of circles, each as wide as the
       ink at that height, read off the drawing itself. A long post that
       runs right down into the tree is another matter: rather than push
       whole paragraphs about, the tree bows out. */
    const updateTree = () => {
      const frame = frameRef.current;
      const crown = card.querySelector<SVGPathElement>(".landscape-art .crown path");
      const t = target();
      if (!frame || !crown) return;
      const m = crown.getScreenCTM();
      const length = crown.getTotalLength();
      if (!m || !length) return;
      const BAND = 12;
      const bands = new Map<number, [number, number]>();
      for (let i = 0; i <= 600; i++) {
        const p = crown.getPointAtLength((length * i) / 600);
        const x = m.a * p.x + m.c * p.y + m.e;
        const y = m.b * p.x + m.d * p.y + m.f;
        const k = Math.round(y / BAND);
        const at = bands.get(k);
        bands.set(k, at ? [Math.min(at[0], x), Math.max(at[1], x)] : [x, x]);
      }
      const circles = [...bands].map(([k, [left, right]]) => ({
        x: (left + right) / 2,
        y: k * BAND,
        r: Math.max(4, (right - left) / 2),
      }));
      let hits = 0;
      if (t) {
        for (const wEl of t.querySelectorAll(".dodge-word")) {
          const r = wEl.getBoundingClientRect();
          for (const c of circles) {
            const nx = Math.max(r.left, Math.min(c.x, r.right));
            const ny = Math.max(r.top, Math.min(c.y, r.bottom));
            if (Math.hypot(nx - c.x, ny - c.y) < c.r) {
              hits++;
              break;
            }
          }
        }
      }
      const bowsOut = hits >= CROWDED;
      frame.classList.toggle("tree-hidden", bowsOut);
      setObstacles("tree", bowsOut ? [] : circles.map((c) => ({ ...c, hard: true })));
    };
    id = requestAnimationFrame(() => {
      const t = target();
      if (t) attachDodgeText(t, card);
      updateTree();
    });
    window.addEventListener("resize", updateTree);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("resize", updateTree);
      frameRef.current?.classList.remove("tree-hidden");
      setObstacles("tree", []);
      detachDodgeText();
    };
  }, [location.pathname, wide]);

  return (
    <div className="frame" ref={frameRef}>
      <div className="stage" aria-hidden="true">
        {wide && <Beetle />}
      </div>
      <SketchBorder seed="stage" className="sketch-stage" clipId="stage-clip" />
      <div className="frame-card" ref={cardRef}>
        {wide && (
          <div className="scene" aria-hidden="true">
            <Flow />
            <Landscape />
            <Birds />
            <Stars />
          </div>
        )}
        <Outlet />
      </div>
      <SketchBorder seed="card" className="sketch-card" clipId="card-clip" />
    </div>
  );
}
