/**
 * FoundersLayout — persistent sidebar shell for every /yalla-hack-owners-console
 * page (except login). Provides navigation, active-route highlighting, session
 * guard, and logout. Content is rendered by the routed page inside <main>.
 */
import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { useLocale } from "@/contexts/useLocale";
import {
  LayoutDashboard,
  Users,
  Building2,
  CreditCard,
  BarChart3,
  Shield,
  ScrollText,
  Activity,
  Radar,
  Sparkles,
  FileBarChart,
  Radio,
  LogOut,
  Menu,
  X,
} from "lucide-react";

const BASE = "/yalla-hack-owners-console";

const NAV_ITEMS = [
  { path: `${BASE}/dashboard`, label: "Dashboard", icon: LayoutDashboard },
  { path: `${BASE}/users`, label: "Users", icon: Users },
  { path: `${BASE}/organizations`, label: "Organizations", icon: Building2 },
  { path: `${BASE}/subscriptions`, label: "Subscriptions", icon: CreditCard },
  { path: `${BASE}/analytics`, label: "Analytics", icon: BarChart3 },
  { path: `${BASE}/insights`, label: "Engagement", icon: Radar },
  { path: `${BASE}/onboarding`, label: "Onboarding", icon: Sparkles },
  { path: `${BASE}/reports`, label: "Reports", icon: FileBarChart },
  { path: `${BASE}/live`, label: "Live & Alerts", icon: Radio },
  { path: `${BASE}/monitor`, label: "Platform Monitor", icon: Activity },
  { path: `${BASE}/security`, label: "Security", icon: Shield },
  { path: `${BASE}/audit`, label: "Audit Log", icon: ScrollText },
];

export default function FoundersLayout({ children }: { children: ReactNode }) {
  const { t, direction } = useLocale();
  const [location, navigate] = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [username, setUsername] = useState<string | null>(null);
  const [alertCount, setAlertCount] = useState(0);

  // Session guard: bounce to login when the cookie is missing/expired
  useEffect(() => {
    let cancelled = false;
    fetch("/api/yalla-admin/me", { credentials: "include" })
      .then(res => (res.ok ? res.json() : { authenticated: false }))
      .then(data => {
        if (cancelled) return;
        if (data.authenticated) {
          setUsername(data.username ?? "founder");
        } else {
          navigate(`${BASE}/login`, { replace: true });
        }
      })
      .catch(() => {
        /* network blip — page-level guards will handle it */
      });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  // Poll operational alert count for the Live & Alerts badge
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      fetch("/api/admin-dashboard/alerts", { credentials: "include" })
        .then(res => (res.ok ? res.json() : []))
        .then((data: unknown) => {
          if (cancelled) return;
          setAlertCount(Array.isArray(data) ? data.length : 0);
        })
        .catch(() => {
          /* ignore network blips */
        });
    };
    load();
    const timer = setInterval(load, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  // Close the mobile drawer on navigation
  useEffect(() => {
    setMenuOpen(false);
  }, [location]);

  async function handleLogout() {
    try {
      await fetch("/api/yalla-admin/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: "{}",
      });
    } catch {
      /* ignore — cookie may already be gone */
    }
    navigate(`${BASE}/login`);
  }

  const isActive = (path: string) =>
    location === path || location.startsWith(`${path}/`);

  const sidebar = (
    <div
      style={{
        width: 236,
        height: "100%",
        display: "flex",
        flexDirection: "column",
        background: "var(--djac-bg-deep)",
        borderInlineEnd: "1px solid var(--djac-border)",
      }}
    >
      {/* Brand */}
      <div
        style={{
          padding: "20px 18px 16px",
          borderBottom: "1px solid var(--djac-border)",
        }}
      >
        <div
          style={{
            fontSize: 11,
            fontWeight: 800,
            letterSpacing: 2,
            background: "linear-gradient(90deg,#d900ff,#00d2ff)",
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
          }}
        >
          YALLA HACK
        </div>
        <div
          style={{ fontSize: 12.5, color: "var(--djac-text)", marginTop: 4 }}
        >
          Founders Console
        </div>
      </div>

      {/* Nav */}
      <nav
        style={{
          flex: 1,
          padding: "12px 10px",
          display: "flex",
          flexDirection: "column",
          gap: 2,
          overflowY: "auto",
        }}
      >
        {NAV_ITEMS.map(item => {
          const Icon = item.icon;
          const active = isActive(item.path);
          return (
            <button
              key={item.path}
              onClick={() => navigate(item.path)}
              aria-current={active ? "page" : undefined}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                width: "100%",
                padding: "9px 12px",
                borderRadius: 8,
                border: "none",
                borderInlineStart: active
                  ? "2px solid #d900ff"
                  : "2px solid transparent",
                background: active ? "rgba(217,0,255,0.10)" : "transparent",
                color: active ? "#f0abfc" : "#94a3b8",
                fontSize: 13.5,
                fontWeight: active ? 600 : 500,
                cursor: "pointer",
                textAlign: "start",
                transition: "background 120ms, color 120ms",
              }}
              onMouseEnter={e => {
                if (!active) e.currentTarget.style.background = "#111119";
              }}
              onMouseLeave={e => {
                if (!active) e.currentTarget.style.background = "transparent";
              }}
            >
              <Icon size={16} style={{ flexShrink: 0 }} />
              {item.label}
              {item.path === `${BASE}/live` && alertCount > 0 && (
                <span
                  style={{
                    marginInlineStart: "auto",
                    minWidth: 18,
                    height: 18,
                    padding: "0 5px",
                    borderRadius: 9,
                    background: "#ef4444",
                    color: "var(--djac-text)",
                    fontSize: 10,
                    fontWeight: 700,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    lineHeight: 1,
                  }}
                  aria-label={`${alertCount} active alerts`}
                >
                  {alertCount > 99 ? "99+" : alertCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer: user + logout */}
      <div
        style={{
          padding: "14px 14px 16px",
          borderTop: "1px solid var(--djac-border)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            marginBottom: 10,
          }}
        >
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: "50%",
              background: "linear-gradient(135deg,#d900ff,#7c3aed)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 12,
              fontWeight: 700,
              color: "var(--djac-text)",
              flexShrink: 0,
            }}
          >
            {(username ?? "F").slice(0, 1).toUpperCase()}
          </div>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 12.5,
                color: "var(--djac-text)",
                fontWeight: 600,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {username ?? "…"}
            </div>
            <div style={{ fontSize: 10.5, color: "var(--djac-muted)" }}>
              Founder
            </div>
          </div>
        </div>
        <button
          onClick={handleLogout}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            width: "100%",
            padding: "8px 12px",
            borderRadius: 8,
            background: "rgba(239,68,68,0.10)",
            border: "1px solid rgba(239,68,68,0.30)",
            color: "#f87171",
            fontSize: 12.5,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          <LogOut size={14} />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div
      dir={direction}
      style={{ minHeight: "100vh", background: "var(--djac-bg)" }}
    >
      {/* Desktop sidebar */}
      <aside
        className="hidden lg:block"
        style={{
          position: "fixed",
          top: 0,
          insetInlineStart: 0,
          bottom: 0,
          zIndex: 30,
        }}
      >
        {sidebar}
      </aside>

      {/* Mobile drawer */}
      {menuOpen && (
        <div
          className="lg:hidden"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 40,
            background: "rgba(0,0,0,0.6)",
          }}
          onClick={() => setMenuOpen(false)}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              position: "absolute",
              top: 0,
              insetInlineStart: 0,
              bottom: 0,
              zIndex: 41,
            }}
          >
            {sidebar}
          </div>
        </div>
      )}

      {/* Content column */}
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
        }}
        className="lg:ps-[236px]"
      >
        {/* Mobile top bar */}
        <header
          className="lg:hidden"
          style={{
            position: "sticky",
            top: 0,
            zIndex: 20,
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "10px 14px",
            background: "rgba(5,5,8,0.92)",
            backdropFilter: "blur(8px)",
            borderBottom: "1px solid var(--djac-border)",
          }}
        >
          <button
            onClick={() => setMenuOpen(true)}
            aria-label={t("founders.openNavigation", "Open navigation")}
            style={{
              background: "none",
              border: "none",
              color: "var(--djac-text)",
              cursor: "pointer",
              padding: 4,
            }}
          >
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <span
            style={{ fontSize: 13, fontWeight: 600, color: "var(--djac-text)" }}
          >
            Founders Console
          </span>
        </header>

        <main style={{ flex: 1, minWidth: 0 }}>{children}</main>
      </div>
    </div>
  );
}
