/**
 * DJACHero.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Full-page animated hero / landing screen for the DJAC Platform.
 *
 * Animations included:
 *   • Interactive particle-mesh canvas (mouse-repulsion + connecting lines)
 *   • Matrix-rain canvas (legal/math characters)
 *   • Animated hexagon-orbit shield (multi-ring with glowing nodes)
 *   • Typing-cursor headline animation
 *   • Animated gradient text (gradient-x keyframe)
 *   • Count-up stat cards with progress glow bar
 *   • glassmorphism feature cards with hover-reveal glow
 *   • Live-feed terminal with staggered entrance
 *   • SVG compliance-score arc gauge with tick marks
 *   • Scan-line sweep on CTA banner
 *   • Scroll-fade entrance via slide-up keyframe
 *
 * Design tokens from DJAC_DESIGN_SYSTEM.md are honoured:
 *   hsl(var(--background)), hsl(var(--card)), hsl(var(--border)),
 *   hsl(var(--muted-foreground)), Inter font, JetBrains Mono for monospace,
 *   OKLCH brand palette mapped to approximate sRGB for canvas / inline styles.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { useLocale } from "@/contexts/useLocale";
import { usePageTitle } from "@/hooks/usePageTitle";
import { trpc } from "@/lib/trpc";
import { COVERAGE } from "../../../shared/coverage-claims";
import {
  Shield,
  Globe2,
  Lock,
  Activity,
  ArrowRight,
  CheckCircle2,
  Scale,
  Building2,
  Eye,
  Bot,
} from "lucide-react";

// Theme-aware translucent tint helper (works with hex colors and CSS vars).
const alpha = (color: string, pct: number) =>
  `color-mix(in oklab, ${color} ${pct}%, transparent)`;

// ─── Keyframe injection ────────────────────────────────────────────────────────

const KEYFRAMES = `
  @keyframes spin-slow   { to { transform: rotate(360deg); } }
  @keyframes spin-rev    { to { transform: rotate(-360deg); } }
  @keyframes glow-pulse  {
    0%, 100% { box-shadow: 0 0 12px rgba(59,130,246,.35); }
    50%       { box-shadow: 0 0 32px rgba(59,130,246,.75); }
  }
  @keyframes glow-green  {
    0%, 100% { box-shadow: 0 0 8px rgba(74,222,128,.4); }
    50%       { box-shadow: 0 0 20px rgba(74,222,128,.9); }
  }
  @keyframes slide-up    {
    from { opacity: 0; transform: translateY(28px); }
    to   { opacity: 1; transform: translateY(0); }
  }
  @keyframes fade-in     { from { opacity: 0; } to { opacity: 1; } }
  @keyframes cursor-blink {
    0%, 100% { opacity: 1; }
    50%       { opacity: 0; }
  }
  @keyframes float {
    0%, 100% { transform: translateY(0px); }
    50%       { transform: translateY(-12px); }
  }
  @keyframes gradient-x  {
    0%, 100% { background-position:   0% 50%; }
    50%       { background-position: 100% 50%; }
  }
  @keyframes scan {
    0%   { top: -2px; opacity: 0; }
    5%   { opacity: 1; }
    95%  { opacity: 1; }
    100% { top: 100%; opacity: 0; }
  }
  @keyframes data-in     {
    from { opacity: 0; transform: translateX(-10px); }
    to   { opacity: 1; transform: translateX(0); }
  }
  @keyframes ring-appear {
    from { opacity: 0; transform: scale(.85); }
    to   { opacity: 1; transform: scale(1); }
  }
`;

// ─── Types ────────────────────────────────────────────────────────────────────

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  opacity: number;
}

// ─── useCountUp ────────────────────────────────────────────────────────────────

function useCountUp(target: number, duration = 2000, decimals = 0): number {
  const [count, setCount] = useState(0);
  const startRef = useRef<number | null>(null);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    startRef.current = null;
    const tick = (ts: number) => {
      if (!startRef.current) startRef.current = ts;
      const t = Math.min((ts - startRef.current) / duration, 1);
      const eased = 1 - Math.pow(1 - t, 3); // ease-out cubic
      setCount(parseFloat((eased * target).toFixed(decimals)));
      if (t < 1) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [target, duration, decimals]);

  return count;
}

// ─── useTyping ─────────────────────────────────────────────────────────────────

function useTyping(text: string, speed = 46, delay = 500): string {
  const [out, setOut] = useState("");
  useEffect(() => {
    let i = 0;
    let interval: ReturnType<typeof setInterval>;
    const timeout = setTimeout(() => {
      interval = setInterval(() => {
        i++;
        setOut(text.slice(0, i));
        if (i >= text.length) clearInterval(interval);
      }, speed);
    }, delay);
    return () => {
      clearTimeout(timeout);
      clearInterval(interval);
    };
  }, [text, speed, delay]);
  return out;
}

// ─── ParticleCanvas ─────────────────────────────────────────────────────────────

function ParticleCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ptRef = useRef<Particle[]>([]);
  const rafRef = useRef<number>(0);
  const mouseRef = useRef({ x: -9999, y: -9999 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const init = () => {
      canvas.width = canvas.offsetWidth;
      canvas.height = canvas.offsetHeight;
      const n = Math.min(
        Math.floor((canvas.width * canvas.height) / 7500),
        120
      );
      ptRef.current = Array.from({ length: n }, () => ({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        vx: (Math.random() - 0.5) * 0.45,
        vy: (Math.random() - 0.5) * 0.45,
        size: Math.random() * 1.8 + 0.4,
        opacity: Math.random() * 0.55 + 0.2,
      }));
    };

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const ps = ptRef.current;
      const w = canvas.width,
        h = canvas.height;

      for (let i = 0; i < ps.length; i++) {
        const p = ps[i];
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0) p.x = w;
        if (p.x > w) p.x = 0;
        if (p.y < 0) p.y = h;
        if (p.y > h) p.y = 0;

        // mouse repulsion
        const dx = p.x - mouseRef.current.x;
        const dy = p.y - mouseRef.current.y;
        const md = Math.sqrt(dx * dx + dy * dy);
        if (md < 90 && md > 0) {
          p.x += (dx / md) * 1.8;
          p.y += (dy / md) * 1.8;
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(99,157,255,${p.opacity})`;
        ctx.fill();

        for (let j = i + 1; j < ps.length; j++) {
          const q = ps[j];
          const lx = p.x - q.x,
            ly = p.y - q.y;
          const d = Math.sqrt(lx * lx + ly * ly);
          if (d < 130) {
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = `rgba(99,157,255,${(1 - d / 130) * 0.18})`;
            ctx.lineWidth = 0.5;
            ctx.stroke();
          }
        }
      }
      rafRef.current = requestAnimationFrame(draw);
    };

    const onMouse = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      mouseRef.current = { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    init();
    draw();
    window.addEventListener("resize", init);
    canvas.addEventListener("mousemove", onMouse);
    return () => {
      cancelAnimationFrame(rafRef.current);
      window.removeEventListener("resize", init);
      canvas.removeEventListener("mousemove", onMouse);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full"
      style={{ opacity: 0.55 }}
    />
  );
}

// ─── MatrixRain ────────────────────────────────────────────────────────────────

function MatrixRain({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      canvas.width = canvas.offsetWidth;
      canvas.height = canvas.offsetHeight;
    };
    resize();

    const cols = Math.floor(canvas.width / 18);
    const drops: number[] = Array(cols).fill(1);
    const chars = "01アイΑΒΓΔ∑∂∇∈∉≈≠≤≥±∫§ℕℤℝℂ§¶©®™⊕⊗∴∵⟨⟩⌘⌛";

    const draw = () => {
      ctx.fillStyle = "rgba(0,0,0,0.05)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#0f6";
      ctx.font = "12px 'JetBrains Mono', monospace";
      for (let i = 0; i < drops.length; i++) {
        ctx.fillText(
          chars[Math.floor(Math.random() * chars.length)],
          i * 18,
          drops[i] * 18
        );
        if (drops[i] * 18 > canvas.height && Math.random() > 0.975)
          drops[i] = 0;
        drops[i]++;
      }
    };

    window.addEventListener("resize", resize);
    const id = setInterval(draw, 38);
    return () => {
      clearInterval(id);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <canvas ref={canvasRef} className={className} style={{ opacity: 0.035 }} />
  );
}

// ─── HexagonOrbit ──────────────────────────────────────────────────────────────

function HexagonOrbit() {
  return (
    <div className="relative w-64 h-64 flex items-center justify-center">
      {/* Outer ring */}
      <div
        className="absolute inset-0 rounded-full"
        style={{
          border: `1px solid ${alpha("var(--djac-cyan)", 18)}`,
          animation: "spin-slow 14s linear infinite",
        }}
      >
        {[0, 60, 120, 180, 240, 300].map(deg => (
          <div
            key={deg}
            className="absolute w-3 h-3 rounded-full"
            style={{
              top: "50%",
              left: "50%",
              transform: `rotate(${deg}deg) translate(128px) translate(-50%,-50%)`,
              background: "var(--djac-cyan)",
              boxShadow: `0 0 10px 3px ${alpha("var(--djac-cyan)", 70)}`,
              animation: "glow-pulse 2.5s ease-in-out infinite",
              animationDelay: `${deg * 7}ms`,
            }}
          />
        ))}
      </div>

      {/* Mid ring */}
      <div
        className="absolute w-44 h-44 rounded-full"
        style={{
          border: `1px solid ${alpha("var(--djac-green)", 18)}`,
          animation: "spin-rev 9s linear infinite",
        }}
      >
        {[0, 90, 180, 270].map(deg => (
          <div
            key={deg}
            className="absolute w-2 h-2 rounded-full"
            style={{
              top: "50%",
              left: "50%",
              transform: `rotate(${deg}deg) translate(88px) translate(-50%,-50%)`,
              background: "var(--djac-green)",
              boxShadow: `0 0 8px 2px ${alpha("var(--djac-green)", 80)}`,
              animation: "glow-green 2s ease-in-out infinite",
              animationDelay: `${deg * 5}ms`,
            }}
          />
        ))}
      </div>

      {/* Inner ring */}
      <div
        className="absolute w-28 h-28 rounded-full"
        style={{
          border: `1px solid ${alpha("var(--djac-cyan)", 25)}`,
          animation: "spin-slow 6s linear infinite",
        }}
      />

      {/* Core shield */}
      <div
        className="relative z-10 w-[4.5rem] h-[4.5rem] rounded-2xl flex items-center justify-center"
        style={{
          background: `linear-gradient(135deg, ${alpha("var(--djac-cyan)", 18)}, ${alpha("var(--djac-green)", 14)})`,
          border: `1px solid ${alpha("var(--djac-cyan)", 45)}`,
          boxShadow: `0 0 36px ${alpha("var(--djac-cyan)", 35)}, inset 0 0 18px ${alpha("var(--djac-cyan)", 10)}`,
          animation: "glow-pulse 3s ease-in-out infinite",
        }}
      >
        <Shield size={32} color="var(--djac-cyan)" />
      </div>
    </div>
  );
}

// ─── StatCard ──────────────────────────────────────────────────────────────────

interface StatCardProps {
  label: string;
  value: number;
  suffix?: string;
  prefix?: string;
  decimals?: number;
  icon: ReactNode;
  color: string;
  delay?: number;
}

function StatCard({
  label,
  value,
  suffix = "",
  prefix = "",
  decimals = 0,
  icon,
  color,
  delay = 0,
}: StatCardProps) {
  const [active, setActive] = useState(false);
  const count = useCountUp(active ? value : 0, 2400, decimals);

  useEffect(() => {
    const t = setTimeout(() => setActive(true), 200 + delay);
    return () => clearTimeout(t);
  }, [delay]);

  const [hov, setHov] = useState(false);

  return (
    <div
      className="relative overflow-hidden rounded-xl p-5 cursor-default"
      style={{
        background: hov
          ? `linear-gradient(135deg, ${alpha("var(--card)", 75)}, ${alpha(color, 4)})`
          : alpha("var(--card)", 60),
        border: `1px solid ${hov ? alpha(color, 27) : alpha("var(--border)", 45)}`,
        backdropFilter: "blur(14px)",
        transition: "all .35s ease",
        transform: hov ? "translateY(-5px)" : "translateY(0)",
        boxShadow: hov ? `0 18px 44px ${alpha(color, 13)}` : "none",
        animation: active ? `slide-up .65s ease ${delay}ms both` : "none",
      }}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
    >
      {/* Top accent line */}
      <div
        className="absolute inset-x-0 top-0 h-px transition-opacity duration-300"
        style={{
          background: `linear-gradient(90deg,transparent,${color},transparent)`,
          opacity: hov ? 1 : 0,
        }}
      />

      <div className="flex items-start justify-between mb-3">
        <div
          className="w-10 h-10 rounded-xl flex items-center justify-center"
          style={{
            background: alpha(color, 8),
            border: `1px solid ${alpha(color, 16)}`,
            boxShadow: hov ? `0 0 18px ${alpha(color, 21)}` : "none",
            transition: "box-shadow .35s",
          }}
        >
          {icon}
        </div>
        <Activity
          size={11}
          style={{ color: "var(--muted-foreground)", opacity: 0.5 }}
        />
      </div>

      <div
        className="text-[1.85rem] font-extrabold tracking-tight mb-1 font-[Inter]"
        style={{ color }}
      >
        {prefix}
        {decimals > 0 ? count.toFixed(decimals) : Math.round(count)}
        {suffix}
      </div>
      <div className="text-sm" style={{ color: "var(--muted-foreground)" }}>
        {label}
      </div>

      {/* Bottom progress bar */}
      <div
        className="absolute bottom-0 start-0 h-[2px] transition-[width] duration-[1800ms] ease-out"
        style={{
          width: active ? "100%" : "0%",
          background: `linear-gradient(90deg,transparent,${alpha(color, 50)},transparent)`,
          transitionDelay: `${delay + 500}ms`,
        }}
      />
    </div>
  );
}

// ─── FeatureCard ───────────────────────────────────────────────────────────────

interface FeatureCardProps {
  icon: ReactNode;
  title: string;
  description: string;
  accent: string;
  items: string[];
  delay?: number;
}

function FeatureCard({
  icon,
  title,
  description,
  accent,
  items,
  delay = 0,
}: FeatureCardProps) {
  const [hov, setHov] = useState(false);

  return (
    <div
      className="relative rounded-2xl p-6 overflow-hidden cursor-default"
      style={{
        background: hov
          ? `linear-gradient(150deg, ${alpha("var(--card)", 85)}, ${alpha(accent, 4)})`
          : alpha("var(--card)", 60),
        border: `1px solid ${hov ? alpha(accent, 26) : alpha("var(--border)", 45)}`,
        backdropFilter: "blur(14px)",
        transition: "all .4s ease",
        boxShadow: hov
          ? `0 12px 40px ${alpha(accent, 12)}, inset 0 0 28px ${alpha(accent, 2)}`
          : "none",
        animation: `slide-up .7s ease ${delay}ms both`,
      }}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
    >
      {/* Corner radial */}
      <div
        className="absolute top-0 right-0 w-28 h-28 rounded-es-full pointer-events-none"
        style={{
          background: `radial-gradient(circle at top right, ${alpha(accent, 9)}, transparent)`,
          opacity: hov ? 1 : 0.4,
          transition: "opacity .4s",
        }}
      />

      {/* Icon */}
      <div
        className="w-12 h-12 rounded-xl flex items-center justify-center mb-5"
        style={{
          background: alpha(accent, 8),
          border: `1px solid ${alpha(accent, 16)}`,
          boxShadow: hov ? `0 0 22px ${alpha(accent, 21)}` : "none",
          transition: "box-shadow .4s",
        }}
      >
        {icon}
      </div>

      <h3 className="font-bold text-base mb-2">{title}</h3>
      <p
        className="text-sm leading-relaxed mb-5"
        style={{ color: "var(--muted-foreground)" }}
      >
        {description}
      </p>

      <ul className="space-y-2">
        {items.map((item, i) => (
          <li
            className="flex items-start gap-2 text-xs"
            key={i}
            style={{ color: "var(--muted-foreground)" }}
          >
            <CheckCircle2
              size={12}
              style={{ color: accent, flexShrink: 0, marginTop: 2 }}
            />
            {item}
          </li>
        ))}
      </ul>

      {/* Bottom glow */}
      <div
        className="absolute bottom-0 left-0 right-0 h-px pointer-events-none"
        style={{
          background: `linear-gradient(90deg,transparent,${accent},transparent)`,
          opacity: hov ? 1 : 0,
          transition: "opacity .4s",
        }}
      />
    </div>
  );
}

// ─── DataFeed terminal ────────────────────────────────────────────────────────

const FEED: {
  time: string;
  key: string;
  fallback: string;
  s: "ok" | "warn" | "err";
}[] = [
  {
    time: "00:00:01",
    key: "hero.feed.msg1",
    fallback: "GDPR Art. 32 compliance scan — 0 critical gaps",
    s: "ok",
  },
  {
    time: "00:00:03",
    key: "hero.feed.msg2",
    fallback: "GDPR Art. 27: representative appointment verified ✓",
    s: "ok",
  },
  {
    time: "00:00:06",
    key: "hero.feed.msg3",
    fallback: "Vendor risk update: Acme Corp → score 87 / 100",
    s: "warn",
  },
  {
    time: "00:00:09",
    key: "hero.feed.msg4",
    fallback: "AI pipeline: 12 frameworks processed in 4.1 s",
    s: "ok",
  },
  {
    time: "00:00:12",
    key: "hero.feed.msg5",
    fallback: "Transfer check: EU→US data flow — SCCs required ⚠",
    s: "warn",
  },
  {
    time: "00:00:15",
    key: "hero.feed.msg6",
    fallback: "PDPA (TH) conformity: 94 % — above threshold",
    s: "ok",
  },
  {
    time: "00:00:18",
    key: "hero.feed.msg7",
    fallback: "Audit log sealed: 247 policy events recorded",
    s: "ok",
  },
  {
    time: "00:00:21",
    key: "hero.feed.msg8",
    fallback: "Incident register: 1 low-severity event opened",
    s: "err",
  },
  {
    time: "00:00:24",
    key: "hero.feed.msg9",
    fallback: "ISO 27001 gap scan: 2 controls remain open",
    s: "warn",
  },
  {
    time: "00:00:27",
    key: "hero.feed.msg10",
    fallback: "Smart-contract processor flagged for DPA review",
    s: "err",
  },
];

function DataFeed() {
  const { t } = useLocale();
  const [shown, setShown] = useState<number[]>([]);

  useEffect(() => {
    FEED.forEach((_, i) => {
      setTimeout(() => setShown(prev => [...prev, i]), 700 + i * 340);
    });
  }, []);

  const sColor = {
    ok: "var(--djac-green)",
    warn: "var(--djac-orange)",
    err: "var(--djac-red)",
  };
  const sGlyph = { ok: "✓", warn: "⚠", err: "✗" };

  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{
        background: alpha("var(--card)", 55),
        border: `1px solid ${alpha("var(--border)", 50)}`,
        backdropFilter: "blur(12px)",
      }}
    >
      {/* Titlebar */}
      <div
        className="flex items-center gap-3 px-4 py-2.5 border-b"
        style={{ borderColor: alpha("var(--border)", 40) }}
      >
        <div className="flex gap-1.5">
          {["#ef4444", "#f59e0b", "#10b981"].map(c => (
            <div
              key={c}
              className="w-2.5 h-2.5 rounded-full"
              style={{ background: c, opacity: 0.7 }}
            />
          ))}
        </div>
        <span
          className="text-xs font-mono ms-1"
          style={{ color: "var(--muted-foreground)" }}
        >
          {t("hero.feed.titlebar", "djac-compliance-engine — live feed")}
        </span>
        <div className="ms-auto flex items-center gap-1.5">
          <div
            className="w-1.5 h-1.5 rounded-full bg-green-400"
            style={{ animation: "glow-green 1.6s ease-in-out infinite" }}
          />
          <span
            className="text-xs font-mono"
            style={{ color: "var(--djac-green)" }}
          >
            {t("hero.statusActive", "ACTIVE")}
          </span>
        </div>
      </div>

      {/* Lines */}
      <div className="p-4 font-mono text-xs space-y-1.5 max-h-60 overflow-hidden">
        {FEED.map((item, i) => (
          <div
            key={i}
            className="flex items-start gap-3"
            style={{
              opacity: shown.includes(i) ? 1 : 0,
              transform: shown.includes(i)
                ? "translateX(0)"
                : "translateX(-10px)",
              transition: "opacity .45s ease, transform .45s ease",
            }}
          >
            <span
              style={{
                color: "var(--muted-foreground)",
                flexShrink: 0,
              }}
            >
              +{item.time}
            </span>
            <span style={{ color: sColor[item.s], flexShrink: 0 }}>
              {sGlyph[item.s]}
            </span>
            <span style={{ color: "var(--muted-foreground)", lineHeight: 1.5 }}>
              {t(item.key, item.fallback)}
            </span>
          </div>
        ))}

        {/* Blinking cursor */}
        <div
          className="flex items-center gap-1.5 mt-1"
          style={{ color: "var(--muted-foreground)" }}
        >
          <span>›</span>
          <span style={{ animation: "cursor-blink 1.1s step-end infinite" }}>
            _
          </span>
        </div>
      </div>
    </div>
  );
}

// ─── ScoreGauge ────────────────────────────────────────────────────────────────

function ScoreGauge({ value, max }: { value: number; max: number }) {
  const { t } = useLocale();
  const R = 90;
  const C = 2 * Math.PI * R;
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const offset = C * (1 - pct / 100);

  return (
    <div
      className="relative flex items-center justify-center"
      style={{ animation: "ring-appear .9s ease .4s both" }}
    >
      <svg width={240} height={240} viewBox="0 0 240 240">
        {/* Background track */}
        <circle
          cx={120}
          cy={120}
          r={R}
          fill="none"
          stroke={alpha("var(--djac-cyan)", 12)}
          strokeWidth={15}
        />

        {/* Progress arc */}
        <circle
          cx={120}
          cy={120}
          r={R}
          fill="none"
          stroke="url(#djac-arc)"
          strokeWidth={15}
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={offset}
          transform="rotate(-90 120 120)"
          style={{
            transition: "stroke-dashoffset 2.2s cubic-bezier(.4,0,.2,1)",
          }}
        />

        <defs>
          <linearGradient id="djac-arc" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="var(--djac-cyan)" />
            <stop offset="100%" stopColor="var(--djac-green)" />
          </linearGradient>
        </defs>

        {/* Tick marks */}
        {Array.from({ length: 30 }, (_, i) => {
          const a = (i / 30) * 2 * Math.PI - Math.PI / 2;
          const major = i % 5 === 0;
          const r1 = major ? 72 : 76;
          return (
            <line
              key={i}
              x1={120 + r1 * Math.cos(a)}
              y1={120 + r1 * Math.sin(a)}
              x2={120 + 84 * Math.cos(a)}
              y2={120 + 84 * Math.sin(a)}
              stroke={alpha("var(--djac-cyan)", 30)}
              strokeWidth={major ? 2 : 1}
            />
          );
        })}

        {/* Label */}
        <text
          x={120}
          y={108}
          textAnchor="middle"
          fill="var(--foreground)"
          fontSize={34}
          fontWeight={800}
          fontFamily="Inter"
        >
          {value}
        </text>
        <text
          x={120}
          y={128}
          textAnchor="middle"
          fill="var(--muted-foreground)"
          fontSize={11}
          fontFamily="Inter"
        >
          {t("hero.gauge.line1", "CONTROL-LEVEL")}
        </text>
        <text
          x={120}
          y={144}
          textAnchor="middle"
          fill="var(--muted-foreground)"
          fontSize={11}
          fontFamily="Inter"
        >
          {t("hero.gauge.line2", "FRAMEWORKS")}
        </text>
      </svg>

      {/* Glow bloom */}
      <div
        className="absolute inset-0 rounded-full -z-10"
        style={{ boxShadow: `0 0 70px ${alpha("var(--djac-cyan)", 20)}` }}
      />
    </div>
  );
}

// ─── Main hero page ────────────────────────────────────────────────────────────

export default function DJACHero() {
  const { t } = useLocale();
  const [, setLocation] = useLocation();
  usePageTitle(
    t("hero.pageTitle", "DJAC Platform — AI-Native Compliance Engine")
  );
  const summary = trpc.compliance.globalRegistrySummary.useQuery().data;
  const frameworks = summary?.frameworks ?? COVERAGE.frameworkPacks;
  const jurisdictions = summary?.jurisdictions ?? COVERAGE.jurisdictions;
  // Fallbacks match GLOBAL_INDUSTRY_EDITIONS / GLOBAL_AI_AGENTS in the registry.
  const editions = summary?.editions ?? 13;
  const agents = summary?.agents ?? 18;
  const headline = useTyping(
    t("hero.headline", "Enterprise Compliance,\nRedefined by AI."),
    48,
    500
  );

  return (
    <>
      {/* Inject keyframes into document head once */}
      <style>{KEYFRAMES}</style>

      <div
        className="djac-page relative min-h-screen overflow-x-hidden"
        style={{ paddingBottom: 0, gap: 0 }}
      >
        {/* ═══ FIXED BACKGROUND ═══════════════════════════════════════════ */}
        <div className="fixed inset-0 -z-10">
          <ParticleCanvas />
          <MatrixRain className="absolute inset-0 w-full h-full" />

          {/* Radial colour blobs */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                `radial-gradient(ellipse 80% 55% at 50% -5%, ${alpha("var(--djac-cyan)", 9)} 0%, transparent 70%),` +
                `radial-gradient(ellipse 55% 40% at 85% 85%, ${alpha("var(--djac-green)", 7)} 0%, transparent 65%)`,
            }}
          />

          {/* Fine grid */}
          <div
            className="absolute inset-0 opacity-[.022] pointer-events-none"
            style={{
              backgroundImage:
                "linear-gradient(var(--foreground) 1px,transparent 1px)," +
                "linear-gradient(90deg,var(--foreground) 1px,transparent 1px)",
              backgroundSize: "64px 64px",
            }}
          />
        </div>

        {/* ═══ SECTION 1 · HERO ═══════════════════════════════════════════ */}
        <section className="relative min-h-screen flex flex-col items-center justify-center px-6 py-28 text-center">
          {/* Live badge */}
          <div
            className="inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-medium mb-8 border"
            style={{
              background: alpha("var(--djac-cyan)", 8),
              borderColor: alpha("var(--djac-cyan)", 28),
              color: "var(--djac-cyan)",
              animation: "slide-up .5s ease .1s both",
            }}
          >
            <div
              className="w-1.5 h-1.5 rounded-full bg-green-400"
              style={{ animation: "glow-green 1.5s ease-in-out infinite" }}
            />
            {t(
              "hero.badge",
              "DJAC Platform v2 · AI-Native Compliance Engine — live"
            )}
          </div>

          {/* Orbit */}
          <div style={{ animation: "float 5.5s ease-in-out infinite" }}>
            <HexagonOrbit />
          </div>

          {/* Typing headline */}
          <h1
            className="mt-8 text-5xl md:text-[4.25rem] font-extrabold tracking-tight leading-[1.1] whitespace-pre-line"
            style={{
              background:
                "linear-gradient(135deg, var(--foreground) 0%, var(--djac-cyan) 48%, var(--djac-green) 100%)",
              backgroundSize: "200% 200%",
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
              backgroundClip: "text",
              animation: "gradient-x 7s ease infinite",
              minHeight: "7.5rem",
            }}
          >
            {headline}
            <span
              className="inline-block w-[3px] ms-1 align-middle"
              style={{
                height: "0.85em",
                background: "var(--djac-cyan)",
                animation: "cursor-blink 1s step-end infinite",
              }}
            />
          </h1>

          {/* Subtitle */}
          <p
            className="mt-6 max-w-2xl text-lg leading-relaxed"
            style={{
              color: "var(--muted-foreground)",
              animation: "slide-up .7s ease 1.3s both",
            }}
          >
            {t(
              "hero.subtitle",
              "Unify GDPR, CCPA, LGPD, PIPL, PDPL, and {{frameworkPacks}} global framework packs across {{jurisdictions}} jurisdictions into one intelligent workspace — powered by a multi-model AI orchestration engine."
            )}
          </p>

          {/* CTA buttons */}
          <div
            className="mt-10 flex flex-wrap gap-4 justify-center"
            style={{ animation: "slide-up .7s ease 1.5s both" }}
          >
            <button
              type="button"
              onClick={() => setLocation("/dashboard")}
              className="group inline-flex items-center gap-2 px-7 py-3 rounded-xl text-sm font-semibold text-white"
              style={{
                background:
                  "linear-gradient(135deg, var(--djac-cyan), var(--djac-green))",
                boxShadow: `0 0 28px ${alpha("var(--djac-cyan)", 45)}`,
                border: "none",
                cursor: "pointer",
                transition: "box-shadow .3s,transform .2s",
              }}
              onMouseEnter={e => {
                const el = e.currentTarget as HTMLElement;
                el.style.transform = "scale(1.05)";
                el.style.boxShadow = `0 0 48px ${alpha("var(--djac-cyan)", 75)}`;
              }}
              onMouseLeave={e => {
                const el = e.currentTarget as HTMLElement;
                el.style.transform = "scale(1)";
                el.style.boxShadow = `0 0 28px ${alpha("var(--djac-cyan)", 45)}`;
              }}
            >
              {t("hero.cta.launch", "Launch Dashboard")}
              <ArrowRight
                size={16}
                className="rtl:rotate-180 transition-transform group-hover:translate-x-1 rtl:group-hover:-translate-x-1"
              />
            </button>

            <button
              type="button"
              onClick={() => setLocation("/docs")}
              className="inline-flex items-center gap-2 px-7 py-3 rounded-xl text-sm font-semibold"
              style={{
                color: "var(--foreground)",
                background: alpha("var(--foreground)", 4),
                border: `1px solid ${alpha("var(--foreground)", 14)}`,
                cursor: "pointer",
                backdropFilter: "blur(10px)",
                transition: "background .3s,border-color .3s",
              }}
              onMouseEnter={e => {
                const el = e.currentTarget as HTMLElement;
                el.style.background = alpha("var(--foreground)", 9);
                el.style.borderColor = alpha("var(--foreground)", 28);
              }}
              onMouseLeave={e => {
                const el = e.currentTarget as HTMLElement;
                el.style.background = alpha("var(--foreground)", 4);
                el.style.borderColor = alpha("var(--foreground)", 14);
              }}
            >
              <Eye size={16} />
              {t("hero.cta.docs", "View Docs")}
            </button>
          </div>

          {/* Scroll cue */}
          <div
            className="absolute bottom-10 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2"
            style={{ animation: "float 2.6s ease-in-out 2.5s infinite" }}
          >
            <span
              className="text-[10px] font-mono tracking-[.25em] uppercase"
              style={{ color: "var(--muted-foreground)" }}
            >
              {t("hero.scroll", "scroll")}
            </span>
            <div
              className="w-px h-8"
              style={{
                background: `linear-gradient(to bottom, ${alpha("var(--djac-cyan)", 55)}, transparent)`,
              }}
            />
          </div>
        </section>

        {/* ═══ SECTION 2 · METRICS ════════════════════════════════════════ */}
        <section className="relative px-6 py-24">
          <div className="max-w-6xl mx-auto">
            <div
              className="text-center mb-14"
              style={{ animation: "slide-up .6s ease both" }}
            >
              <div
                className="inline-flex items-center gap-2 text-xs font-mono mb-3"
                style={{ color: "var(--muted-foreground)" }}
              >
                <div className="h-px w-8 bg-current" />
                {t("hero.metrics.eyebrow", "LIVE PLATFORM METRICS")}
                <div className="h-px w-8 bg-current" />
              </div>
              <h2 className="text-3xl md:text-4xl font-bold tracking-tight">
                {t("hero.metrics.title", "Built for Scale.")}{" "}
                <span
                  style={{
                    background:
                      "linear-gradient(90deg, var(--djac-cyan), var(--djac-green))",
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                    backgroundClip: "text",
                  }}
                >
                  {t(
                    "hero.metrics.titleHighlight",
                    "Engineered for Compliance."
                  )}
                </span>
              </h2>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <StatCard
                label={t("hero.stats.frameworks", "Framework Packs")}
                value={frameworks}
                icon={<Globe2 size={20} color="var(--djac-cyan)" />}
                color="var(--djac-cyan)"
                delay={100}
              />
              <StatCard
                label={t("hero.stats.jurisdictions", "Jurisdictions")}
                value={jurisdictions}
                icon={<Scale size={20} color="var(--djac-green)" />}
                color="var(--djac-green)"
                delay={260}
              />
              <StatCard
                label={t("hero.stats.editions", "Industry Editions")}
                value={editions}
                icon={<Building2 size={20} color="var(--djac-purple)" />}
                color="var(--djac-purple)"
                delay={420}
              />
              <StatCard
                label={t("hero.stats.agents", "AI Agents")}
                value={agents}
                icon={<Bot size={20} color="var(--djac-orange)" />}
                color="var(--djac-orange)"
                delay={580}
              />
            </div>
          </div>
        </section>

        {/* ═══ SECTION 3 · FEATURES ═══════════════════════════════════════ */}
        <section className="relative px-6 py-24">
          <div className="max-w-6xl mx-auto">
            <div className="text-center mb-14">
              <div
                className="inline-flex items-center gap-2 text-xs font-mono mb-3"
                style={{ color: "var(--muted-foreground)" }}
              >
                <div className="h-px w-8 bg-current" />
                {t("hero.coreCapabilities", "CORE CAPABILITIES")}
                <div className="h-px w-8 bg-current" />
              </div>
              <h2 className="text-3xl md:text-4xl font-bold tracking-tight">
                {t(
                  "hero.sectionTitle",
                  "Every module your compliance team needs"
                )}
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <FeatureCard
                icon={<Shield size={24} color="var(--djac-cyan)" />}
                title={t("hero.card.ai.title", "AI Assessment Engine")}
                description={t(
                  "hero.card.ai.desc",
                  "Multi-model orchestration across DeepSeek, Gemini, and Claude. Parallel framework analysis with automatic gap detection and remediation scoring."
                )}
                accent="var(--djac-cyan)"
                items={[
                  t(
                    "hero.card.ai.item1",
                    "GDPR · CCPA · LGPD · PIPL simultaneous scan"
                  ),
                  t(
                    "hero.card.ai.item2",
                    "Automated control gap scoring 0–100"
                  ),
                  t("hero.card.ai.item3", "AI-generated remediation roadmaps"),
                  t(
                    "hero.card.ai.item4",
                    "Framework-to-framework control mapping"
                  ),
                ]}
                delay={100}
              />
              <FeatureCard
                icon={<Scale size={24} color="var(--djac-green)" />}
                title={t("hero.card.jur.title", "Jurisdiction Intelligence")}
                description={t(
                  "hero.card.jur.desc",
                  "Real-time legal knowledge graph covering {{count}} jurisdictions. Cross-border transfer risk scoring and proactive regulatory change alerts."
                ).replace("{{count}}", String(COVERAGE.jurisdictions))}
                accent="var(--djac-green)"
                items={[
                  t(
                    "hero.card.jur.item1",
                    "{{count}} jurisdictions · live regulatory updates"
                  ).replace("{{count}}", String(COVERAGE.jurisdictions)),
                  t("hero.card.jur.item2", "GDPR SCCs / BCRs adequacy checks"),
                  t(
                    "hero.card.jur.item3",
                    "Transfer risk calculator EU→US, EU→SA"
                  ),
                  t(
                    "hero.card.jur.item4",
                    "Law library with AI-powered search"
                  ),
                ]}
                delay={250}
              />
              <FeatureCard
                icon={<Lock size={24} color="var(--djac-purple)" />}
                title={t("hero.card.rbac.title", "Enterprise RBAC")}
                description={t(
                  "hero.card.rbac.desc",
                  "Multi-layer role architecture with fine-grained per-module permissions, onboarding gates, vendor sharing tokens, and regulator oversight."
                )}
                accent="var(--djac-purple)"
                items={[
                  t("hero.card.rbac.item1", "7 platform roles · 4 org roles"),
                  t("hero.card.rbac.item2", "Per-module permission overrides"),
                  t("hero.card.rbac.item3", "Vendor share tokens with expiry"),
                  t(
                    "hero.card.rbac.item4",
                    "Regulator oversight relationships"
                  ),
                ]}
                delay={400}
              />
            </div>
          </div>
        </section>

        {/* ═══ SECTION 4 · LIVE FEED + GAUGE ═════════════════════════════ */}
        <section className="relative px-6 py-24">
          <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
            {/* Left — live feed */}
            <div style={{ animation: "slide-up .7s ease both" }}>
              <div
                className="inline-flex items-center gap-2 text-xs font-mono mb-4"
                style={{ color: "var(--muted-foreground)" }}
              >
                <div className="h-px w-8 bg-current" />
                {t("hero.feed.eyebrow", "REAL-TIME COMPLIANCE EVENTS")}
              </div>
              <h2 className="text-3xl md:text-4xl font-bold tracking-tight mb-4">
                {t("hero.feed.heading1", "Always-on compliance")}
                <br />
                <span style={{ color: "var(--djac-green)" }}>
                  {t("hero.feed.heading2", "monitoring engine")}
                </span>
              </h2>
              <p
                className="text-sm leading-relaxed mb-7"
                style={{ color: "var(--muted-foreground)" }}
              >
                {t(
                  "hero.feed.desc",
                  "Stream live audit events, AI decisions, risk scoring updates, and cross-border transfer flags — all in one immutable, timestamped compliance feed."
                )}
              </p>
              <DataFeed />
            </div>

            {/* Right — gauge + mini stats */}
            <div className="flex flex-col items-center gap-8">
              <ScoreGauge value={COVERAGE.controlFrameworks} max={frameworks} />

              <div className="grid grid-cols-2 gap-3 w-full max-w-xs">
                {[
                  {
                    label: t("hero.mini.frameworks", "Framework Packs"),
                    value: String(frameworks),
                    color: "var(--djac-cyan)",
                  },
                  {
                    label: t("hero.mini.jurisdictions", "Jurisdictions"),
                    value: String(jurisdictions),
                    color: "var(--djac-green)",
                  },
                  {
                    label: t("hero.mini.editions", "Industry Editions"),
                    value: String(editions),
                    color: "var(--djac-orange)",
                  },
                  {
                    label: t("hero.mini.agents", "AI Agents"),
                    value: String(agents),
                    color: "var(--djac-purple)",
                  },
                ].map(({ label, value, color }) => (
                  <div
                    key={label}
                    className="rounded-xl px-3 py-3 text-center"
                    style={{
                      background: alpha(color, 4),
                      border: `1px solid ${alpha(color, 14)}`,
                    }}
                  >
                    <div className="font-bold text-base" style={{ color }}>
                      {value}
                    </div>
                    <div
                      className="text-xs mt-0.5"
                      style={{ color: "var(--muted-foreground)" }}
                    >
                      {label}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ═══ SECTION 5 · TECH STACK BANNER ═════════════════════════════ */}
        <section className="relative px-6 py-24">
          <div className="max-w-6xl mx-auto">
            <div
              className="relative rounded-2xl p-10 md:p-14 overflow-hidden text-center"
              style={{
                background: `linear-gradient(135deg, ${alpha("var(--djac-cyan)", 7)} 0%, ${alpha("var(--djac-green)", 5)} 100%)`,
                border: `1px solid ${alpha("var(--djac-cyan)", 20)}`,
                boxShadow: `0 0 90px ${alpha("var(--djac-cyan)", 7)}`,
              }}
            >
              {/* Scan line sweep */}
              <div
                className="absolute left-0 right-0 h-[2px] pointer-events-none"
                style={{
                  background: `linear-gradient(90deg, transparent 0%, ${alpha("var(--djac-cyan)", 65)} 50%, transparent 100%)`,
                  animation: "scan 5s linear infinite",
                }}
              />

              <div
                className="inline-flex items-center gap-2 text-xs font-mono mb-6"
                style={{ color: "var(--muted-foreground)" }}
              >
                <div className="h-px w-8 bg-current" />
                {t("hero.stack.eyebrow", "ENTERPRISE TECH STACK")}
                <div className="h-px w-8 bg-current" />
              </div>

              <h2 className="text-3xl md:text-4xl font-bold tracking-tight mb-4">
                {t("hero.stack.title1", "Engineered on a")}{" "}
                <span
                  style={{
                    background:
                      "linear-gradient(90deg, var(--djac-cyan), var(--djac-green), var(--djac-purple))",
                    backgroundSize: "200%",
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                    backgroundClip: "text",
                    animation: "gradient-x 4.5s ease infinite",
                  }}
                >
                  {t("hero.stack.highlight", "production-grade")}
                </span>{" "}
                {t("hero.stack.title2", "foundation")}
              </h2>

              <p
                className="max-w-xl mx-auto mb-10 text-sm leading-relaxed"
                style={{ color: "var(--muted-foreground)" }}
              >
                {t(
                  "hero.stack.desc",
                  "React 19 · TypeScript strict · tRPC 11 · Drizzle ORM · MariaDB · Express 4 · Tailwind CSS 4 · shadcn/ui · Wouter · Sonner"
                )}
              </p>

              <div className="flex flex-wrap justify-center gap-3">
                {[
                  { label: "React 19", color: "var(--djac-cyan)" },
                  { label: "TypeScript", color: "var(--djac-cyan)" },
                  { label: "tRPC 11", color: "var(--djac-cyan)" },
                  { label: "Drizzle ORM", color: "var(--djac-green)" },
                  { label: "Tailwind v4", color: "var(--djac-cyan)" },
                  { label: "Express 4", color: "var(--djac-green)" },
                  { label: "shadcn/ui", color: "var(--djac-purple)" },
                  { label: "Wouter", color: "var(--djac-orange)" },
                  { label: "Sonner", color: "var(--djac-orange)" },
                  { label: "MariaDB", color: "var(--djac-cyan)" },
                  { label: "Lucide React", color: "var(--djac-purple)" },
                  { label: "Recharts", color: "var(--djac-purple)" },
                ].map(({ label, color }) => (
                  <span
                    key={label}
                    className="px-3 py-1.5 rounded-full text-xs font-mono font-medium"
                    style={{
                      background: alpha(color, 6),
                      border: `1px solid ${alpha(color, 16)}`,
                      color,
                    }}
                  >
                    {label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ═══ FOOTER ══════════════════════════════════════════════════════ */}
        <footer
          className="relative px-6 py-10 border-t"
          style={{ borderColor: alpha("var(--border)", 35) }}
        >
          <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-5">
            {/* Brand */}
            <div className="flex items-center gap-3">
              <div
                className="w-8 h-8 rounded-xl flex items-center justify-center"
                style={{
                  background:
                    "linear-gradient(135deg, var(--djac-cyan), var(--djac-green))",
                  boxShadow: `0 0 18px ${alpha("var(--djac-cyan)", 45)}`,
                }}
              >
                <Shield size={16} color="white" />
              </div>
              <span className="font-bold text-sm">
                {t("hero.brandName", "DJAC Platform")}
              </span>
              <span
                className="text-xs font-mono"
                style={{ color: "var(--muted-foreground)" }}
              >
                v2.0
              </span>
            </div>

            <p
              className="text-xs text-center"
              style={{ color: "var(--muted-foreground)" }}
            >
              {t(
                "hero.footer.copyright",
                "© 2026 Yalla-Hack · Compliance data is jurisdiction-specific and subject to local law."
              )}
            </p>

            {/* Status */}
            <div
              className="flex items-center gap-1.5 text-xs font-mono"
              style={{ color: "var(--muted-foreground)" }}
            >
              <div
                className="w-1.5 h-1.5 rounded-full bg-green-400"
                style={{ animation: "glow-green 1.6s ease-in-out infinite" }}
              />
              {t("hero.footer.status", "All systems operational")}
            </div>
          </div>
        </footer>
      </div>
    </>
  );
}
