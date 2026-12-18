/**
 * Platform A–Z Test Agent.
 *
 * Acts as an external company auditor (outsider persona) and tests every
 * discovered link/subdomain of the DJAC platform app (app.yalla-hack.ae)
 * and the docs site (docs.app.yalla-hack.ae).
 *
 * Exported for the docs server: POST /api/run-platform-test
 * Runnable standalone: node scripts/platform-e2e.mjs
 */
import { chromium } from "@playwright/test";
import { pathToFileURL } from "url";

/* ------------------------------------------------------------------ */
/* Persona: the agent pretends to be an external company auditor.    */
/* ------------------------------------------------------------------ */
const PERSONA = {
  name: "External QA Auditor",
  company: "External Compliance Testing Co.",
  origin: "External (outsider)",
};

const APP = "https://app.yalla-hack.ae";
const DOCS = "https://docs.app.yalla-hack.ae";

/**
 * Every reachable app/docs link found in the repo.
 * kind: "page" -> checked in a headless browser (title/console checks)
 *       "api"  -> checked with fetch (status + content-type)
 */
const CHECKS = [
  { url: APP + "/", kind: "page" },
  { url: APP + "/login", kind: "page" },
  { url: APP + "/signup", kind: "page" },
  { url: APP + "/pricing", kind: "page" },
  { url: APP + "/docs", kind: "page" },
  { url: APP + "/global-registry", kind: "page" },
  { url: APP + "/yalla-admin/login", kind: "page" },
  { url: APP + "/yalla-hack-owners-console/login", kind: "page" },
  { url: APP + "/yalla-hack-owners-console", kind: "page" },
  { url: APP + "/privacy", kind: "page" },
  { url: APP + "/terms", kind: "page" },
  { url: APP + "/operations", kind: "page" },
  { url: APP + "/health", kind: "api" },
  { url: APP + "/readyz", kind: "api" },
  { url: APP + "/api/status", kind: "api" },
  { url: APP + "/sitemap.xml", kind: "api" },
  { url: APP + "/.well-known/security.txt", kind: "api" },
  { url: DOCS + "/", kind: "page" },
  { url: DOCS + "/getting-started/welcome", kind: "page" },
];

/* ------------------------------------------------------------------ */
/* API check: status code + content-type                               */
/* ------------------------------------------------------------------ */
async function checkApiUrl(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, redirect: "follow" });
    const status = res.status;
    const contentType = res.headers.get("content-type") || "";
    return {
      ok: status >= 200 && status < 300,
      status,
      contentType,
      detail: "status=" + status + " content-type=" + (contentType || "none"),
    };
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ */
/* Page check: load in headless Chromium, capture console/page errors  */
/* ------------------------------------------------------------------ */
async function checkPageUrl(url, page) {
  const consoleErrors = [];
  const pageErrors = [];
  page.on("console", msg => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", err =>
    pageErrors.push(String(err && err.message ? err.message : err))
  );
  try {
    const resp = await page.goto(url, { waitUntil: "load", timeout: 25000 });
    const status = resp ? resp.status() : 0;
    // wait for a non-empty title
    try {
      await page.waitForFunction(() => document.title.length > 0, null, {
        timeout: 5000,
      });
    } catch {
      /* title may be empty; still record */
    }
    const title = await page.title();
    // SPA fallback returns 200 for unknown paths; NotFound sets this title.
    const isNotFound = /page not found/i.test(title);
    return {
      ok:
        status >= 200 &&
        status < 300 &&
        consoleErrors.length === 0 &&
        pageErrors.length === 0 &&
        title.length > 0 &&
        !isNotFound,
      status,
      title,
      consoleErrors,
      pageErrors,
      detail:
        "status=" +
        status +
        ' title="' +
        title +
        '"' +
        (consoleErrors.length
          ? " consoleErrors=" + JSON.stringify(consoleErrors.slice(0, 3))
          : "") +
        (pageErrors.length
          ? " pageErrors=" + JSON.stringify(pageErrors.slice(0, 3))
          : ""),
    };
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
}

/* ------------------------------------------------------------------ */
/* Orchestrator: run every check, produce a report                   */
/* ------------------------------------------------------------------ */
export async function runPlatformTest() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const results = [];
  for (const check of CHECKS) {
    if (check.kind === "api") {
      const r = await checkApiUrl(check.url);
      r.url = check.url;
      r.kind = "api";
      results.push(r);
    } else {
      const r = await checkPageUrl(check.url, page);
      r.url = check.url;
      r.kind = "page";
      results.push(r);
    }
  }
  await browser.close();

  const passed = results.filter(r => r.ok).length;
  const failed = results.filter(r => !r.ok);
  return {
    ok: true,
    persona: PERSONA,
    total: results.length,
    passed,
    failed: failed.length,
    summary: {
      passed,
      failed: failed.length,
      total: results.length,
    },
    checks: results,
  };
}

/* ------------------------------------------------------------------ */
/* CLI entry                                                          */
/* ------------------------------------------------------------------ */
const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const report = await runPlatformTest();
  console.log(JSON.stringify(report, null, 2));
}
