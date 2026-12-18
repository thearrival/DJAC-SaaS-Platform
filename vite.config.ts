import { jsxLocPlugin } from "@builder.io/vite-plugin-jsx-loc";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "path";
import { defineConfig, type Plugin } from "vite";
import { vitePluginManusRuntime } from "vite-plugin-manus-runtime";

const workspaceRoot = process.cwd();

/**
 * Copies the standalone agent architecture/workflow HTML documents from
 * `docs/` into the built static output (`dist/public/docs/`) so they are
 * reachable on the deployed hosts (`/docs/agents-workflow.html`, …) without
 * duplicating the source files in the repository.
 */
function agentDocsPlugin(): Plugin {
  return {
    name: "djac-agent-docs",
    apply: "build",
    closeBundle() {
      const outDir = path.resolve(workspaceRoot, "dist", "public", "docs");
      fs.mkdirSync(outDir, { recursive: true });
      for (const file of ["agents-architecture.html", "agents-workflow.html"]) {
        const src = path.resolve(workspaceRoot, "docs", file);
        if (fs.existsSync(src)) {
          fs.copyFileSync(src, path.join(outDir, file));
        }
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const isProductionBuild = mode === "production";

  const enableManusRuntime =
    !isProductionBuild &&
    (process.env.ENABLE_MANUS_RUNTIME === "true" ||
      process.env.VITE_ENABLE_MANUS_RUNTIME === "true");

  const enableJsxLoc =
    !isProductionBuild &&
    (process.env.ENABLE_JSX_LOC === "true" ||
      process.env.VITE_ENABLE_JSX_LOC === "true");

  const plugins = [
    react(),
    tailwindcss(),
    agentDocsPlugin(),
    ...(enableJsxLoc ? [jsxLocPlugin()] : []),
    ...(enableManusRuntime ? [vitePluginManusRuntime()] : []),
  ];

  return {
    plugins,
    resolve: {
      alias: {
        "@": path.resolve(workspaceRoot, "client", "src"),
        "@shared": path.resolve(workspaceRoot, "shared"),
      },
    },
    envDir: workspaceRoot,
    root: path.resolve(workspaceRoot, "client"),
    publicDir: path.resolve(workspaceRoot, "client", "public"),
    build: {
      outDir: path.resolve(workspaceRoot, "dist/public"),
      emptyOutDir: true,
      sourcemap: false,
      // Use a broadly compatible baseline for public/mobile browsers and in-app webviews.
      // This avoids silent blank screens caused by shipping esnext-only syntax.
      target: "es2020",
      // Skip the gzip/brotli size report during build — saves ~5-10s in CI.
      reportCompressedSize: false,
      // Marketing/public chunks are separate from the SPA bundle and don't
      // meaningfully benefit from warning at 500 kB.
      chunkSizeWarningLimit: 600,
      // Ensure React is always resolved to a single copy so that Radix UI,
      // framer-motion and any other packages calling React.forwardRef at
      // module-init time never receive `undefined`.
      dedupe: ["react", "react-dom"],
      rollupOptions: {
        output: {
          manualChunks(id) {
            // Bundle the always-loaded English catalog + supplemental locale
            // dictionaries into their own cacheable chunk instead of inflating
            // the entry chunk. Non-English locale files remain dynamically
            // imported per-locale chunks.
            const norm = id.replace(/\\/g, "/");
            if (
              /\/client\/src\/locales\/en\.ts$/.test(norm) ||
              /\/client\/src\/contexts\/(localeExtras|localeExtras2|localeSupplement|localeNav|onboardingStrings)\.ts$/.test(
                norm
              )
            ) {
              return "locale-data";
            }

            if (!id.includes("node_modules")) {
              return;
            }

            // Specific matches first — the broad "react" substring match below
            // must never capture @radix-ui/react-*, react-markdown, etc.

            if (id.includes("recharts")) {
              return "charts";
            }

            if (
              id.includes("react-markdown") ||
              id.includes("remark") ||
              id.includes("rehype") ||
              id.includes("mdast") ||
              id.includes("unified") ||
              id.includes("micromark")
            ) {
              return "markdown-render";
            }

            // React core ONLY — everything else imports this chunk, it imports
            // nothing, so it can never participate in a chunk cycle.
            if (
              /[\\/]node_modules\/(react|react-dom|scheduler)[\\/]/.test(id)
            ) {
              return "react-vendor";
            }

            // React-adjacent libraries that call React APIs at module-init time.
            // They import react (→ react-vendor) and nothing else, keeping the
            // chunk free of cycles.
            if (
              id.includes("wouter") ||
              id.includes("next-themes") ||
              id.includes("use-sync-external-store") ||
              id.includes("mitt") ||
              id.includes("regexparam")
            ) {
              return "react-vendor";
            }

            if (
              id.includes("@radix-ui") ||
              id.includes("framer-motion") ||
              id.includes("sonner") ||
              id.includes("cmdk") ||
              id.includes("vaul") ||
              id.includes("input-otp") ||
              id.includes("react-resizable-panels") ||
              id.includes("embla-carousel") ||
              id.includes("react-day-picker") ||
              id.includes("react-hook-form") ||
              id.includes("@hookform")
            ) {
              return "ui-primitives";
            }

            if (
              id.includes("@tanstack/react-query") ||
              id.includes("@trpc") ||
              id.includes("superjson")
            ) {
              return "data-layer";
            }

            if (id.includes("lucide-react")) {
              return "icons";
            }

            // Form validation — loaded only on forms (signup, settings, etc.)
            if (id.includes("zod") && !id.includes("react")) {
              return "form-libs";
            }

            // Date handling — loaded only on pages with date pickers
            if (id.includes("date-fns") || id.includes("dayjs")) {
              return "date-libs";
            }

            // Stripe SDK is large and only needed on billing pages.
            if (id.includes("stripe")) {
              return "stripe-sdk";
            }

            // PDF/report generation is rarely executed — keep separate.
            if (
              id.includes("pdf-lib") ||
              id.includes("fontkit") ||
              id.includes("pizzip")
            ) {
              return "pdf-vendor";
            }

            // jose (JWT) — crypto lib, only needed for auth
            if (id.includes("jose")) {
              return "crypto-libs";
            }

            // three.js (3D globe) — large; only loaded on the Pro-Intelligence page.
            if (id.includes("node_modules/three")) {
              return "three";
            }

            // Catch-all: generic vendor chunk, separate from React-critical
            return "vendor";
          },
        },
      },
    },
    // Only drop debugger in production — keep console.warn/error for runtime error reporting.
    esbuild: {
      drop: isProductionBuild ? ["debugger"] : [],
    },
    server: {
      host: true,
      allowedHosts: [
        ".manuspre.computer",
        ".manus.computer",
        ".manus-asia.computer",
        ".manuscomputer.ai",
        ".manusvm.computer",
        "localhost",
        "127.0.0.1",
      ],
      fs: {
        strict: true,
        deny: ["**/.*"],
      },
    },
  };
});
