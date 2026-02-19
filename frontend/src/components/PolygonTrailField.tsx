import { useEffect, useRef } from 'react';

type TrailFrame = { x: number; y: number; rotation: number };
type ShapePoint = { angle: number; radius: number; jitterX: number; jitterY: number };

type MovingPolygon = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  contour: ShapePoint[];
  rotation: number;
  rotationSpeed: number;
  tone: number;
  trail: TrailFrame[];
};

const MAX_TRAIL = 18;

function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function createContour(): ShapePoint[] {
  // Five-sided "shard" contours: highly varied but always angular.
  const pointCount = 5;
  const apexIndex = Math.floor(Math.random() * pointCount);
  const brokenIndex = (apexIndex + 2 + Math.floor(Math.random() * 2)) % pointCount;
  const baseRotation = randomRange(-Math.PI, Math.PI);
  const points: ShapePoint[] = [];

  for (let i = 0; i < pointCount; i += 1) {
    const angle = baseRotation + (Math.PI * 2 * i) / pointCount + randomRange(-0.22, 0.22);
    let radius = randomRange(0.72, 1.06);

    if (i === apexIndex) radius = randomRange(1.18, 1.42); // one strong point
    if (i === brokenIndex) radius = randomRange(0.52, 0.78); // one carved side

    points.push({
      angle,
      radius,
      jitterX: randomRange(-0.18, 0.18),
      jitterY: randomRange(-0.18, 0.18),
    });
  }

  return points;
}

function drawAbstractShape(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  rotation: number,
  contour: ShapePoint[]
) {
  if (!contour.length) return;
  const points = contour.map((point) => {
    const theta = rotation + point.angle;
    const r = radius * point.radius;
    return {
      x: x + Math.cos(theta) * r + point.jitterX * radius * 0.4,
      y: y + Math.sin(theta) * r + point.jitterY * radius * 0.4,
    };
  });

  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  ctx.closePath();
}

export function PolygonTrailField() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const desiredCount = window.innerWidth < 900 ? 3 : 4;
    const polygons: MovingPolygon[] = [];

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let lastTs = 0;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const spawnPolygons = () => {
      polygons.length = 0;
      for (let i = 0; i < desiredCount; i += 1) {
        const angle = randomRange(0, Math.PI * 2);
        const speed = reducedMotion ? randomRange(6, 12) : randomRange(12, 22);
        polygons.push({
          x: randomRange(width * 0.15, width * 0.85),
          y: randomRange(height * 0.15, height * 0.85),
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: randomRange(54, 96),
          contour: createContour(),
          rotation: randomRange(0, Math.PI * 2),
          rotationSpeed: randomRange(-0.28, 0.28),
          tone: [235, 245, 255][Math.floor(Math.random() * 3)],
          trail: [],
        });
      }
    };

    const animate = (ts: number) => {
      if (!lastTs) lastTs = ts;
      const dt = Math.min((ts - lastTs) / 1000, 0.05);
      lastTs = ts;

      ctx.clearRect(0, 0, width, height);
      ctx.lineJoin = 'miter';

      for (const poly of polygons) {
        if (!reducedMotion && Math.random() < dt * 0.3) {
          const tweak = randomRange(-0.4, 0.4);
          const cos = Math.cos(tweak);
          const sin = Math.sin(tweak);
          const nx = poly.vx * cos - poly.vy * sin;
          const ny = poly.vx * sin + poly.vy * cos;
          poly.vx = nx;
          poly.vy = ny;
        }

        // Subtle live mutation keeps forms feeling less deterministic.
        if (!reducedMotion && Math.random() < dt * 0.55) {
          const idx = Math.floor(Math.random() * poly.contour.length);
          const point = poly.contour[idx];
          point.radius = Math.min(1.5, Math.max(0.45, point.radius + randomRange(-0.06, 0.06)));
          point.angle += randomRange(-0.025, 0.025);
        }

        poly.x += poly.vx * dt;
        poly.y += poly.vy * dt;
        poly.rotation += poly.rotationSpeed * dt;

        const margin = poly.size * 1.4;
        if (poly.x < -margin || poly.x > width + margin || poly.y < -margin || poly.y > height + margin) {
          // Re-enter with fresh geometry instead of simple wrapping.
          const side = Math.floor(Math.random() * 4);
          if (side === 0) {
            poly.x = -margin;
            poly.y = randomRange(0, height);
          } else if (side === 1) {
            poly.x = width + margin;
            poly.y = randomRange(0, height);
          } else if (side === 2) {
            poly.x = randomRange(0, width);
            poly.y = -margin;
          } else {
            poly.x = randomRange(0, width);
            poly.y = height + margin;
          }

          const angle = randomRange(0, Math.PI * 2);
          const speed = reducedMotion ? randomRange(6, 12) : randomRange(12, 24);
          poly.vx = Math.cos(angle) * speed;
          poly.vy = Math.sin(angle) * speed;
          poly.size = randomRange(52, 104);
          poly.contour = createContour();
          poly.rotation = randomRange(0, Math.PI * 2);
          poly.rotationSpeed = randomRange(-0.32, 0.32);
          poly.trail.length = 0;
        }

        poly.trail.unshift({ x: poly.x, y: poly.y, rotation: poly.rotation });
        if (poly.trail.length > MAX_TRAIL) poly.trail.pop();

        for (let i = poly.trail.length - 1; i >= 0; i -= 1) {
          if (i % 2 !== 0) continue; // segmented refresh-style ghost frames
          const frame = poly.trail[i];
          const age = i / MAX_TRAIL;
          const alpha = 0.08 + (1 - age) * 0.2;
          const radius = poly.size * (0.9 + age * 0.16);
          ctx.lineWidth = 1 + (1 - age) * 1.2;
          ctx.setLineDash([6 + i * 0.7, 12 + i * 1.5]);
          ctx.strokeStyle = `rgba(${poly.tone}, ${poly.tone}, ${poly.tone}, ${alpha})`;
          drawAbstractShape(ctx, frame.x, frame.y, radius, frame.rotation, poly.contour);
          ctx.stroke();
        }

        ctx.setLineDash([]);
        ctx.lineWidth = 1.9;
        ctx.strokeStyle = `rgba(${poly.tone}, ${poly.tone}, ${poly.tone}, 0.46)`;
        ctx.shadowBlur = 16;
        ctx.shadowColor = `rgba(255, 255, 255, 0.2)`;
        drawAbstractShape(ctx, poly.x, poly.y, poly.size, poly.rotation, poly.contour);
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      rafId = window.requestAnimationFrame(animate);
    };

    resize();
    spawnPolygons();
    rafId = window.requestAnimationFrame(animate);
    window.addEventListener('resize', resize);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="polygon-trail-field" aria-hidden="true" />;
}
