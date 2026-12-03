"use client";

import { useEffect, useRef } from "react";
import data from "./frames.json";
import { createHead3d, project, type Pose } from "./head3d";
import { createReveal, faceAlignment } from "./reveal-brush";

const FRAMES: number[] = data.frames;
const src = (set: "d" | "m", n: number) => `/seq/${set}/${String(n).padStart(4, "0")}.webp`;

const INTRO_END = 65; // dark -> lit plays by itself up to this source frame
const INTRO_MS = 2400;
const FACE = 144; // last frame before the helmet appears
const REVEAL_FROM = 250; // helmet is seated: the eraser can work

// Scroll progress -> source frame. The helmet drop gets the most travel.
const MAP: [number, number][] = [
  [0, INTRO_END],
  [0.22, FACE],
  [0.62, 200],
  [0.78, 300],
  [1, 300],
];

function scrollFrame(p: number) {
  let k = 1;
  while (k < MAP.length - 1 && p > MAP[k][0]) k++;
  const [p0, f0] = MAP[k - 1];
  const [p1, f1] = MAP[k];
  return f0 + (f1 - f0) * Math.min(1, Math.max(0, (p - p0) / (p1 - p0)));
}

function nearest(f: number) {
  let best = 0;
  for (let i = 1; i < FRAMES.length; i++) {
    if (Math.abs(FRAMES[i] - f) < Math.abs(FRAMES[best] - f)) best = i;
  }
  return best;
}

const FACE_INDEX = nearest(FACE);

export default function HeroSequence() {
  const root = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const figure = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const section = root.current;
    const box = stage.current;
    const fig = figure.current;
    const cv = canvas.current;
    const dot = cursor.current;
    const button = toggle.current;
    if (!section || !box || !fig || !cv || !dot || !button) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      section.dataset.beat = "red";
      return;
    }

    const set = matchMedia("(max-width: 860px)").matches ? "m" : "d";
    const finePointer = matchMedia("(pointer: fine)").matches;
    const abort = new AbortController();
    const blobs = new Map<number, Blob>();
    // Only frames near the playhead stay decoded, to keep memory low.
    const bitmaps = new Map<number, ImageBitmap>();
    const decoding = new Set<number>();
    const reveal = createReveal();
    // The GPU poses each frame in 3D and blends the eraser in.
    const size = { w: 1100, h: 1080 };
    let faceLoaded = false;
    const head = createHead3d(cv);
    if (!head) {
      // No WebGL: show the finished helmet frame as a still.
      const still = fig.querySelector("img");
      if (still) still.src = src("d", 300);
      section.dataset.beat = "red";
      return;
    }
    const place = { x: 0, w: 0, h: 0, aspect: 1100 / 1080 };
    let timer = 0;
    const nameEl = section.querySelector<HTMLElement>(".hero-name")!;
    // Touch the DOM only when a value really changes.
    const flag = (key: string, value: string) => {
      if (section.dataset[key] !== value) section.dataset[key] = value;
    };
    let alive = true;
    let raf = 0;
    let target = 0;
    let frame = 1; // current source frame
    let introStart = 0;
    let intro = 1;
    let p = 0;
    // Pointer position, -1..1 from the stage centre, with an eased follower.
    const aim = { x: 0, y: 0 };
    const tilt = { x: 0, y: 0 };
    let armed = false;
    let lastFrame = -1;

    const closest = () => {
      let best = -1;
      for (const i of bitmaps.keys()) {
        if (i === FACE_INDEX && Math.abs(target - FACE_INDEX) > 16) continue;
        if (best < 0 || Math.abs(i - target) < Math.abs(best - target)) best = i;
      }
      return best;
    };

    const pose = (): Pose => {
      const t = Math.min(1, Math.max(0, (frame - 150) / 45));
      return { tx: tilt.x, ty: tilt.y, helmet: t * t * (3 - 2 * t) };
    };

    const draw = (now: number) => {
      const best = closest();
      if (best < 0) return false;
      const img = bitmaps.get(best)!;
      if (best !== lastFrame) {
        head.frame(img);
        lastFrame = best;
        size.w = img.width;
        size.h = img.height;
      }
      const face = bitmaps.get(FACE_INDEX);
      if (face && !faceLoaded) {
        head.face(face);
        faceLoaded = true;
      }
      const revealing = armed && faceLoaded && reveal.update(now, size.w, size.h);
      head.brush(revealing ? reveal.mask(size.w, size.h, now) : null, faceAlignment(FRAMES[best]));
      place.aspect = size.w / size.h;
      // Frame top = canvas top (the helmet enters from it), bottom anchored.
      place.h = cv.height;
      place.w = cv.height * place.aspect;
      place.x = (cv.width - place.w) / 2;
      head.render(place.x, place.w, place.h, place.aspect, pose());
      flag("ready", "true");
      return revealing;
    };

    const decode = (i: number) => {
      const blob = blobs.get(i);
      if (!blob || bitmaps.has(i) || decoding.has(i) || decoding.size >= 2) return;
      decoding.add(i);
      createImageBitmap(blob, { premultiplyAlpha: "premultiply" }).then((bmp) => {
        decoding.delete(i);
        if (!alive) return bmp.close();
        bitmaps.set(i, bmp);
        wake();
      }, () => decoding.delete(i));
    };

    const decodeAround = () => {
      for (const [i, bmp] of bitmaps) {
        if (i !== FACE_INDEX && Math.abs(i - target) > 16) {
          bmp.close();
          bitmaps.delete(i);
        }
      }
      if (FRAMES[target] > 200) decode(FACE_INDEX);
      for (let d = 0; d <= 8; d++) {
        decode(target + d);
        decode(target - d);
      }
    };

    const tick = (now: number) => {
      raf = 0;
      const rect = section.getBoundingClientRect();
      if (rect.bottom <= 0) return;
      const travel = rect.height - window.innerHeight;
      p = travel > 0 ? Math.min(1, Math.max(0, -rect.top / travel)) : 0;

      if (introStart) {
        const t = Math.min(1, (now - introStart) / INTRO_MS);
        intro = 1 + (INTRO_END - 1) * t;
      }
      // Scroll adds on top of the intro, so scrolling early never jumps.
      frame = Math.min(300, intro + scrollFrame(p) - INTRO_END);
      target = nearest(frame);

      const wasArmed = armed;
      armed = frame >= REVEAL_FROM;
      if (armed && !wasArmed) reveal.arm(now);
      if (!armed && wasArmed) {
        reveal.reset();
        button.setAttribute("aria-pressed", "false");
      }

      flag("beat", p >= 0.7 ? "red" : p >= 0.3 ? "carbon" : intro > INTRO_END * 0.55 ? "papaya" : "dark");
      flag("lights", String(p >= 0.7 ? 0 : Math.min(5, Math.max(0, Math.floor((p - 0.25) / 0.07) + 1))));
      flag("armed", String(armed));

      tilt.x += (aim.x - tilt.x) * 0.12;
      tilt.y += (aim.y - tilt.y) * 0.12;
      if (Math.abs(aim.x - tilt.x) + Math.abs(aim.y - tilt.y) < 0.002) {
        tilt.x = aim.x;
        tilt.y = aim.y;
      }
      // Parallax on the name: a compositor-only transform.
      nameEl.style.transform = `translate3d(${(tilt.x * -18).toFixed(1)}px, ${(tilt.y * -8).toFixed(1)}px, 0) scale(${(1 - p * 0.05).toFixed(3)})`;

      decodeAround();
      const revealing = draw(now);

      const moving = aim.x !== tilt.x || aim.y !== tilt.y;
      const playing = introStart > 0 && intro < INTRO_END;
      if (moving || playing || revealing) wake();
      // Resting between automatic swipes: check back instead of spinning.
      else if (armed) {
        clearTimeout(timer);
        timer = window.setTimeout(wake, 150);
      }
    };
    const wake = () => {
      raf ||= requestAnimationFrame(tick);
    };

    // Pointer position in frame pixels: undo the 3D pose so the eraser
    // cuts exactly under the cursor.
    const toFrame = (e: PointerEvent) => {
      const r = box.getBoundingClientRect();
      const k = cv.width / fig.offsetWidth;
      const u = ((e.clientX - r.left - fig.offsetLeft) * k - place.x) / place.w;
      const v = ((e.clientY - r.top - fig.offsetTop) * k) / place.h;
      let su = u;
      let sv = v;
      for (let i = 0; i < 6; i++) {
        const [pu, pv] = project(su, sv, place.aspect, pose());
        su += (u - pu) * 0.8;
        sv += (v - pv) * 0.8;
      }
      return { x: su * size.w, y: sv * size.h };
    };
    const onMove = (e: PointerEvent) => {
      const r = box.getBoundingClientRect();
      aim.x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
      aim.y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
      dot.style.translate = `${e.clientX - r.left}px ${e.clientY - r.top}px`;
      const overControl = (e.target as Element).closest("a, button");
      dot.dataset.on = String(armed && finePointer && !overControl);
      if (armed && !overControl) {
        const c = toFrame(e);
        reveal.move(c.x, c.y, performance.now(), size.h);
      }
      wake();
    };
    const onDown = (e: PointerEvent) => {
      if (!armed || (e.target as Element).closest("a, button")) return;
      const c = toFrame(e);
      reveal.burst(c.x, c.y, performance.now(), size.h);
      wake();
    };
    const onLeave = () => {
      aim.x = 0;
      aim.y = 0;
      dot.dataset.on = "false";
      reveal.leave();
      wake();
    };
    const onToggle = () => {
      const on = button.getAttribute("aria-pressed") !== "true";
      button.setAttribute("aria-pressed", String(on));
      reveal.hold(on);
      wake();
    };

    const resize = () => {
      // Capped for integrated graphics: the frames are only 1080 px tall.
      const dpr = Math.min(window.devicePixelRatio || 1, 1080 / Math.max(1, cv.clientHeight));
      cv.width = Math.round(cv.clientWidth * dpr);
      cv.height = Math.round(cv.clientHeight * dpr);
      wake();
    };

    // Intro frames first, then a coarse pass over the rest, then fill in.
    const all = FRAMES.map((_, i) => i);
    const first = all.filter((i) => FRAMES[i] <= INTRO_END);
    const rest = all.filter((i) => FRAMES[i] > INTRO_END);
    const queue = [...first, ...rest.filter((i) => i % 8 === 0 || i === FACE_INDEX), ...rest.filter((i) => i % 8 !== 0 && i !== FACE_INDEX)];
    let introLeft = first.length;
    const worker = async () => {
      while (alive && queue.length) {
        const i = queue.shift()!;
        try {
          const res = await fetch(src(set, FRAMES[i]), { signal: abort.signal });
          if (res.ok) blobs.set(i, await res.blob());
        } catch {
          // A missing frame is covered by its nearest neighbour.
        }
        if (FRAMES[i] <= INTRO_END && --introLeft === 0) introStart = performance.now();
        wake();
      }
    };
    for (let n = 0; n < 6; n++) worker();

    const observer = new ResizeObserver(resize);
    observer.observe(cv);
    addEventListener("scroll", wake, { passive: true });
    box.addEventListener("pointermove", onMove);
    box.addEventListener("pointerdown", onDown);
    box.addEventListener("pointerleave", onLeave);
    button.addEventListener("click", onToggle);
    resize();

    return () => {
      alive = false;
      abort.abort();
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      observer.disconnect();
      removeEventListener("scroll", wake);
      box.removeEventListener("pointermove", onMove);
      box.removeEventListener("pointerdown", onDown);
      box.removeEventListener("pointerleave", onLeave);
      button.removeEventListener("click", onToggle);
      bitmaps.forEach((b) => b.close());
      delete section.dataset.ready;
    };
  }, []);

  return (
    <section ref={root} className="hero" data-beat="dark" data-lights="0" data-armed="false" aria-label="Bala Prasath, BP Racing">
      <div ref={stage} className="hero-stage">
        <header className="hero-top">
          <a className="brand" href="#top">BP Racing</a>
          <nav aria-label="Main">
            <a href="#driver">Driver</a>
            <a href="#season">2026 season</a>
            <a href="mailto:team@bpracing.example">Contact</a>
          </nav>
        </header>
        <h1 className="hero-name">
          <span>Bala</span> <span>Prasath</span>
        </h1>
        <div ref={figure} className="hero-figure">
          <picture>
            <source media="(prefers-reduced-motion: reduce), (scripting: none)" srcSet={src("d", 300)} />
            <img src={src("d", 1)} alt="Bala Prasath in a BP Racing suit" width={1100} height={1080} fetchPriority="high" />
          </picture>
          <canvas ref={canvas} aria-hidden="true" />
        </div>
        <div className="hero-foot">
          <div className="beats">
            <p data-for="intro">Racing driver for BP Racing.<span className="cue"> Scroll to start.</span></p>
            <p data-for="carbon">Helmet down. Visor shut. Five red lights.</p>
            <p data-for="red">
              Lights out. <span className="fine">Move across the helmet to see who is inside.</span>
              <span className="touch">Swipe across the helmet to see who is inside.</span>
            </p>
          </div>
          <div className="hero-act">
            <div className="gantry" aria-hidden="true">
              <i /><i /><i /><i /><i />
            </div>
            <button ref={toggle} type="button" className="peek" aria-pressed="false">Visor off</button>
            <a className="btn" href="mailto:team@bpracing.example?subject=Sponsoring%20Bala%20Prasath">Sponsor the season</a>
          </div>
        </div>
        <div ref={cursor} className="brush-dot" data-on="false" aria-hidden="true" />
      </div>
    </section>
  );
}
