import { useEffect, useRef } from "react";
import "./orbit.css";

const tau = 2 * Math.PI;
const { cos, sin } = Math;

// Two dimensions of light. Dense, crossing strands cool toward white, but faint
// sparks stay saturated. The alpha channel leaves the dashboard beneath visible.
function spectrum() {
  const bytes = new Uint8ClampedArray(64 * 512 * 4);
  for (let h = 0; h < 64; h++) {
    const mint = Math.max(0, h / 31.5 - 1);
    const blue = Math.max(0, 1 - h / 31.5);
    for (let n = 0; n < 512; n++) {
      const i = (h * 512 + n) * 4;
      const white = n ** 2 / (n ** 2 + 342 ** 2);
      bytes[i] = 245 - (231 - 65 * blue - 79 * mint) * (1 - white);
      bytes[i + 1] = 255 - (21 + 145 * blue - 21 * mint) * (1 - white);
      bytes[i + 2] = 255 - 47 * mint * (1 - white);
      bytes[i + 3] = 255 * (1 - Math.exp(-n / 125));
    }
  }
  return new Uint32Array(bytes.buffer);
}
const colors = spectrum();

interface Pose {
  time: number;
  x: number;
  y: number;
  seed: number;
  power: number;
}

// The cross-section is an ellipse, wound through three half turns around a
// trefoil. Rotate its local frame once per slice, then populate it with
// threads. Orthographic projection keeps the silhouette stable while it turns.
function sculpture(image: ImageData, compact: boolean) {
  const { width: w, height: h } = image;
  const pixels = new Uint32Array(image.data.buffer);
  const light = new Float32Array(w * h);
  const hue = new Float32Array(w * h);
  const cuts = compact ? 648 : 1030;
  const threads = compact ? 55 : 82;
  const basis = new Float32Array(cuts * 8);
  const phases = new Float32Array(threads * 4);
  for (let i = 0; i < threads; i++) {
    const angle = (tau * i) / threads;
    phases[i * 4] = cos(angle);
    phases[i * 4 + 1] = sin(angle);
    phases[i * 4 + 2] = 0.25 + 0.49 * cos(angle * 7) ** 2 + 0.76 * cos(angle * 15) ** 8;
    phases[i * 4 + 3] = i % 13 === 0 ? 1.12 : 1;
  }

  // Sub-pixel energy distribution keeps slow movement free of aliasing.
  function point(x: number, y: number, energy: number, tone: number) {
    const ix = Math.floor(x),
      iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= w - 1 || iy >= h - 1) return;
    const a = x - ix,
      b = y - iy;
    const s = iy * w + ix;
    const nw = energy * (1 - a) * (1 - b),
      ne = energy * a * (1 - b),
      se = energy * a * b,
      sw = energy * (1 - a) * b;
    light[s] = light[s]! + nw;
    light[s + 1] = light[s + 1]! + ne;
    light[s + w] = light[s + w]! + sw;
    light[s + w + 1] = light[s + w + 1]! + se;
    hue[s] = hue[s]! + tone * nw;
    hue[s + 1] = hue[s + 1]! + tone * ne;
    hue[s + w] = hue[s + w]! + tone * sw;
    hue[s + w + 1] = hue[s + w + 1]! + tone * se;
  }

  return ({ time, x, y, seed, power }: Pose) => {
    light.fill(0);
    hue.fill(0);
    const phase = time * 0.23 + seed;
    const pitch = 0.99 + 0.1 * sin(phase) + y * 0.18;
    const tilt = -0.2 + 0.08 * sin(time * 0.17) + x * 0.16;
    const ct = cos(tilt),
      st = sin(tilt),
      cp = cos(pitch),
      sp = sin(pitch);
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (let j = 0; j < cuts; j++) {
      const u = (tau * j) / cuts;
      const a = 2 * u - 0.26 * sin(3 * u) + time * 0.092 + x * 0.2;
      const ca = cos(a),
        sa = sin(a);
      const wave = sin(3 * u + 0.47 * phase);
      const radius = 0.83 + 0.365 * cos(3 * u) + 0.025 * power;
      const center = 0.34 * sin(3 * u);
      const twist = 1.5 * u + 0.75 * phase + 0.31 * wave;
      const wide = 0.357 + 0.065 * wave,
        thin = 0.135 + 0.038 * cos(3 * u + phase);
      const drift = 1.5 * u - 0.64 * phase + 0.25 * cos(u * 2 + phase);
      const c = cos(drift),
        s = sin(drift),
        p = cos(twist) * wide,
        q = sin(twist) * thin;
      const r = sin(twist) * wide,
        t = cos(twist) * thin;
      const ru = p * c - q * s,
        rv = -p * s - q * c;
      const hu = r * c + t * s,
        hv = -r * s + t * c;
      const x0 = 1.3 * ca * ct - sa * sp * st,
        y0 = 1.3 * ca * st + sa * sp * ct;
      const k = j * 8;
      const ox = x0 * radius - center * cp * st,
        oy = y0 * radius + center * cp * ct;
      const ax = x0 * ru - hu * cp * st,
        bx = x0 * rv - hv * cp * st;
      const ay = y0 * ru + hu * cp * ct,
        by = y0 * rv + hv * cp * ct;
      const dx = Math.sqrt(ax * ax + bx * bx),
        dy = Math.sqrt(ay * ay + by * by);
      minX = Math.min(minX, ox - dx);
      maxX = Math.max(maxX, ox + dx);
      minY = Math.min(minY, oy - dy);
      maxY = Math.max(maxY, oy + dy);
      basis[k] = ox;
      basis[k + 1] = oy;
      basis[k + 2] = ax;
      basis[k + 3] = ay;
      basis[k + 4] = bx;
      basis[k + 5] = by;
      const flare = (0.5 + 0.5 * cos(a * 3 - time * 0.92)) ** 7;
      basis[k + 6] = (0.8 + 0.32 * sa + 0.46 * flare) * (1 + power * (0.18 + 0.7 * flare));
      basis[k + 7] = 0.44 + 0.43 * sin(2 * a - phase * 0.86) + 0.125 * sa;
    }

    const cx = (minX + maxX) * 0.5,
      cy = (minY + maxY) * 0.5;
    const scale =
      Math.min((0.89 * w) / (maxX - minX), (0.87 * h) / (maxY - minY)) * (1 + power * 0.025);
    const strength = 238 * (scale / (compact ? 160 : 250)) ** 1.35;
    for (let j = 0; j < cuts; j++) {
      const k = j * 8;
      const ox = (basis[k]! - cx) * scale + w / 2,
        oy = (basis[k + 1]! - cy) * scale + h / 2;
      const ax = basis[k + 2]! * scale,
        ay = basis[k + 3]! * scale,
        bx = basis[k + 4]! * scale,
        by = basis[k + 5]! * scale;
      const intensity = basis[k + 6]! * strength;
      for (let i = 0; i < threads; i++) {
        const m = i * 4;
        const a = phases[m]!,
          b = phases[m + 1]!,
          distance = phases[m + 3]!;
        const px = ox + distance * (a * ax + b * bx),
          py = oy + distance * (a * ay + b * by);
        const tint = Math.min(63, Math.max(0, 63 * (basis[k + 7]! + a * 0.12)));
        const e = intensity * phases[m + 2]!;
        point(px, py, e, tint);
        point(px + 0.81, py, e * 0.43, tint);
        point(px - 0.53, py - 0.78, e * 0.43, tint);
        point(px - 0.34, py + 0.68, e * 0.43, tint);
        // A sparse halo of motes follows the same 3D frame. Hashing the
        // strand indices avoids both an extra particle buffer and flicker.
        const hash = Math.imul(i * 1337 + j * 859, 2654435761) >>> 0;
        if (hash < 0x4500000) {
          const magnitude = hash / 0x4500000;
          const radius = 1 + magnitude * magnitude * 0.95;
          const dx = ox + radius * (a * ax + b * bx),
            dy = oy + radius * (a * ay + b * by);
          const sparkle =
            (0.09 + 0.4 * (1 - magnitude) + 1.3 * (0.5 + 0.5 * cos(hash + time * 1.25)) ** 6) *
            intensity;
          point(dx, dy, sparkle, tint);
          point(dx + 1, dy + 1, sparkle * 0.38, tint);
          point(dx - 1, dy - 1, sparkle * 0.38, tint);
          point(dx + 1, dy - 1, sparkle * 0.38, tint);
          point(dx - 1, dy + 1, sparkle * 0.38, tint);
        }
      }
    }
    for (let i = 0; i < pixels.length; i++) {
      const energy = light[i]!;
      pixels[i] =
        energy >= 1 ? colors[((hue[i]! / energy) | 0) * 512 + Math.min(511, energy | 0)]! : 0;
    }
  };
}

export function Orbit({ active, seed }: { active: boolean; seed: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const input = useRef({ active, seed });
  const invalidate = useRef<() => void>(() => {});
  useEffect(() => {
    input.current = { active, seed };
    invalidate.current();
  }, [active, seed]);
  useEffect(() => {
    const canvas = ref.current;
    const box = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !box) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const pose: Pose = {
      time: 0,
      x: 0,
      y: 0,
      seed: Math.sin(input.current.seed * 0.21) * 0.28,
      power: 0,
    };
    let x = 0,
      y = 0,
      visible = true,
      frame = 0,
      last = 0;
    let draw: (() => void) | undefined;
    function paint(now: number) {
      frame = 0;
      if (!draw || !visible || document.hidden) return;
      // A slow orbit needs at most 30 updates per second on high-refresh displays.
      if (!reduced.matches && now - last < 31) {
        frame = requestAnimationFrame(paint);
        return;
      }
      const dt = Math.min(0.06, (now - last) / 1000);
      const follow = reduced.matches ? 1 : 1 - Math.exp(-dt * 4);
      last = now;
      if (!reduced.matches) pose.time += dt;
      pose.x += ((reduced.matches ? 0 : x) - pose.x) * follow;
      pose.y += ((reduced.matches ? 0 : y) - pose.y) * follow;
      pose.seed += (Math.sin(input.current.seed * 0.21) * 0.28 - pose.seed) * follow;
      pose.power += ((input.current.active ? 1 : 0) - pose.power) * follow;
      draw();
      if (!reduced.matches) frame = requestAnimationFrame(paint);
    }
    function refresh() {
      cancelAnimationFrame(frame);
      frame = 0;
      last = performance.now() - 34;
      if (visible && !document.hidden && draw) frame = requestAnimationFrame(paint);
    }
    function move(event: PointerEvent) {
      const bounds = box!.getBoundingClientRect();
      x = (2 * (event.clientX - bounds.left)) / bounds.width - 1;
      y = (2 * (event.clientY - bounds.top)) / bounds.height - 1;
    }
    function leave() {
      x = 0;
      y = 0;
    }
    const resize = new ResizeObserver(() => {
      const { width, height } = canvas.getBoundingClientRect();
      if (width < 1 || height < 1) {
        draw = undefined;
        refresh();
        return;
      }
      const compact = width < 410;
      const ratio = Math.min(2, Math.sqrt(790000 / (width * height)));
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      const buffer = ctx.createImageData(canvas.width, canvas.height);
      const render = sculpture(buffer, compact);
      draw = () => {
        render(pose);
        ctx.putImageData(buffer, 0, 0);
      };
      refresh();
    });
    const observer = new IntersectionObserver((entries) => {
      visible = entries[0]?.isIntersecting ?? false;
      refresh();
    });
    invalidate.current = refresh;
    observer.observe(canvas);
    resize.observe(canvas);
    reduced.addEventListener("change", refresh);
    document.addEventListener("visibilitychange", refresh);
    box.addEventListener("pointermove", move);
    box.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      resize.disconnect();
      reduced.removeEventListener("change", refresh);
      document.removeEventListener("visibilitychange", refresh);
      box.removeEventListener("pointermove", move);
      box.removeEventListener("pointerleave", leave);
      invalidate.current = () => {};
    };
  }, []);
  return <canvas inert ref={ref} data-active={active} className="writ-orbit" />;
}
