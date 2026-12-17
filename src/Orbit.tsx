import { useEffect, useRef } from "react";

// Sample a torus knot in 3D, then draw the nearer strands over the distant ones.
// No network textures, wallet state or bid values enter the canvas.
type Point = [number, number, number];
const tau = Math.PI * 2;
const { sin, cos } = Math;
// Identical art on every tab. Keep only the pixels, never a mounted element.
let art: HTMLCanvasElement | undefined;
function centre(t: number): Point {
  const r = 1.93 + 0.81 * cos(t * 3);
  const x = r * cos(2 * t + 0.26),
    y = r * sin(2 * t + 0.26),
    z = 1.25 * sin(3 * t);
  return [
    x * 0.92 + z * 0.39,
    y * 0.86 - z * 0.47 + x * 0.18,
    z * 0.78 + y * 0.47 - x * 0.34,
  ];
}
function unit([x, y, z]: Point): Point {
  const n = Math.hypot(x, y, z);
  return [x / n, y / n, z / n];
}
function cross([x, y, z]: Point, [a, b, c]: Point): Point {
  return [y * c - z * b, z * a - x * c, x * b - y * a];
}
export default function Orbit() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!.getContext("2d");
    if (!c) return;
    if (art) {
      c.drawImage(art, 0, 0);
      return;
    }
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.clearRect(0, 0, 660, 345);
    let seed = 234;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 470; i++) {
      const u = random() * 660,
        v = random() * 345,
        s = random() ** 4 * 1.7 + 0.35;
      c.fillStyle = "rgba(154,255,236," + random() * 0.73 + ")";
      c.fillRect(u, v, s, s);
    }
    c.translate(345, 171);
    c.rotate(-0.3);
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.ellipse(0, 0, 245 + i * 34, 98 + i * 15, 0, 0, tau);
      c.strokeStyle = "rgba(113,232,201,.23)";
      c.lineWidth = 0.65;
      c.stroke();
      const t = [3.59, 0.25, 2.45][i];
      const x = (245 + i * 34) * cos(t),
        y = (98 + i * 15) * sin(t);
      c.fillStyle = "#bdffed";
      c.shadowColor = "#1affba";
      c.shadowBlur = 12;
      c.beginPath();
      c.arc(x, y, i === 0 ? 2.8 : 1.9, 0, tau);
      c.fill();
      c.shadowBlur = 0;
    }
    c.rotate(0.3);
    const steps = 535,
      lines = 58;
    const rings = Array.from({ length: steps }, (_, i) => {
      const t = (i / steps) * tau,
        o = centre(t),
        n = centre(t + 0.0001);
      const v = unit([n[0] - o[0], n[1] - o[1], n[2] - o[2]]);
      const a = unit(cross(v, [0, 0, 1])),
        b = cross(a, v);
      const points = Array.from({ length: lines }, (_, j) => {
        const f = (j * tau) / lines + t * 2;
        const [x, y, z] = a.map((d, k) => d * cos(f) + b[k] * sin(f));
        const radius = 0.61 + 0.055 * cos(f * 7 - 5 * t);
        const light = Math.min(
          1,
          0.12 +
            0.72 * Math.max(0, -0.42 * x - 0.64 * y + 0.62 * z) ** 3 +
            0.55 * Math.abs(z) ** 0.4 +
            0.17 * cos(3 * f + t),
        );
        return {
          x: (o[0] + x * radius) * 69,
          y: (o[1] + y * radius) * 53 + 7,
          z,
          light,
        };
      });
      return { points, depth: o[2], i };
    });
    const path = [...rings].sort((a, b) => a.depth - b.depth);
    for (const { i, points, depth } of path) {
      const next = rings[(i + 1) % steps].points;
      const shade = Math.max(0.14, Math.min(1, 0.64 + depth * 0.23));
      for (let j = 0; j < lines; j++) {
        const p = points[j],
          q = next[j],
          k = (j + 1) % lines;
        if (p.z < -0.13) continue;
        const l = Math.max(0, Math.min(1, p.light * shade));
        const r = 6 + 183 * l ** 3,
          g = 31 + l * 226,
          b = 42 + 184 * l;
        c.beginPath();
        c.moveTo(p.x, p.y);
        c.lineTo(q.x, q.y);
        c.lineTo(next[k].x, next[k].y);
        c.lineTo(points[k].x, points[k].y);
        c.closePath();
        c.fillStyle = "rgb(" + r * 0.22 + "," + g * 0.35 + "," + b * 0.48 + ")";
        c.fill();
        c.lineWidth = 0.55;
        c.strokeStyle = "rgba(" + r + "," + g + "," + b + ",.48)";
        c.stroke();
        c.beginPath();
        c.moveTo(p.x, p.y);
        c.lineTo(q.x, q.y);
        c.strokeStyle = "rgb(" + r + "," + g + "," + b + ")";
        c.lineWidth = j % 6 === 0 ? 1.75 : 1.05;
        c.stroke();
      }
    }
    const cache = document.createElement("canvas");
    cache.width = c.canvas.width;
    cache.height = c.canvas.height;
    const copy = cache.getContext("2d");
    if (copy) {
      copy.drawImage(c.canvas, 0, 0);
      art = cache;
    }
  }, []);
  return <canvas width={1320} height={690} ref={ref} aria-hidden="true" />;
}
