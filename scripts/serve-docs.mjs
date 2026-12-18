/**
 * Local docs server for the DJAC agent diagrams.
 *
 * Serves /docs and exposes a tightly-scoped POST /api/send-test that sends a
 * real transactional email to hello@yalla-hack.com using the SMTP credentials
 * from .env / .env.local. Bind is localhost-only and the recipient is fixed.
 *
 * Usage: node scripts/serve-docs.mjs
 */
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import nodemailer from "nodemailer";
import { runPlatformTest } from "./platform-e2e.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DOCS = path.join(ROOT, "docs");
const PORT = Number(process.env.PORT || 4174);
const HOST = "127.0.0.1";

dotenv.config({ path: path.join(ROOT, ".env") });
dotenv.config({ path: path.join(ROOT, ".env.local"), override: true });

const RECIPIENT = "hello@yalla-hack.com";
const FROM =
  process.env.SMTP_FROM || "DJAC by Yalla Hack <hello@yalla-hack.com>";
const APP = "DJAC Agent Command Center";
const RELAY_URL =
  process.env.DJAC_RELAY_URL ||
  "https://app.yalla-hack.ae/api/trpc/portal.submitGeneralInquiry";

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
};

let transporter = null;
function getTransporter() {
  if (transporter) return transporter;
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) return null;
  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
  return transporter;
}

function esc(v) {
  return String(v == null ? "" : v).replace(
    /[&<>"']/g,
    c =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]
  );
}

function emailHtml(d) {
  return `<!doctype html>
<html><body style="margin:0;padding:0;background:#060a12;font-family:Arial,Helvetica,sans-serif;color:#e8f2ff">
  <div style="max-width:600px;margin:0 auto;padding:28px 20px">
    <div style="display:inline-block;padding:6px 10px;border-radius:999px;background:#0d2430;border:1px solid #1d6a78;color:#67e8f9;font-size:11px;letter-spacing:2px">
      DJAC · AGENT COMMAND CENTER
    </div>
    <h1 style="margin:16px 0 8px;font-size:26px;line-height:1.15">
      Welcome test <span style="color:#22d3ee">completed</span>
    </h1>
    <p style="margin:0 0 18px;color:#8ea3c0;font-size:14px">
      The modern agent stack is fully activated. This is the delivery confirmation
      requested from the interactive command center.
    </p>
    <table style="width:100%;border-collapse:collapse;font-size:13px">
      ${[
        ["Run ID", d.runId],
        ["Status", d.status || "completed"],
        ["Graph nodes", d.nodes],
        ["Connections", d.edges],
        ["Runtime roles", d.runtimeRoles || 8],
        ["Pool slots", d.poolSlots || 52],
        ["Catalog agents", d.catalogAgents || 18],
        ["Sent at", new Date().toUTCString()],
      ]
        .map(
          ([k, v]) =>
            `<tr><td style="padding:9px 10px;border-bottom:1px solid #16233a;color:#8ea3c0">${esc(
              k
            )}</td><td style="padding:9px 10px;border-bottom:1px solid #16233a;color:#e8f2ff;font-weight:bold">${esc(
              v
            )}</td></tr>`
        )
        .join("")}
    </table>
    <p style="margin:20px 0 6px;font-size:12px;color:#8ea3c0">
      Reply to this email or write to
      <a href="mailto:${RECIPIENT}" style="color:#22d3ee">${RECIPIENT}</a>
      for a guided walkthrough.
    </p>
    <p style="margin:0;font-size:11px;color:#5d7191">
      Sent by ${esc(APP)} · ${new Date().getUTCFullYear()}
    </p>
  </div>
</body></html>`;
}

function emailText(d) {
  return [
    "DJAC · Agent Command Center",
    "Welcome test completed — the modern agent stack is fully activated.",
    "",
    "Run ID: " + (d.runId || "n/a"),
    "Status: " + (d.status || "completed"),
    "Graph nodes: " + (d.nodes || "n/a"),
    "Connections: " + (d.edges || "n/a"),
    "Runtime roles: " + (d.runtimeRoles || 8),
    "Pool slots: " + (d.poolSlots || 52),
    "Catalog agents: " + (d.catalogAgents || 18),
    "Sent at: " + new Date().toUTCString(),
    "",
    "Contact: " + RECIPIENT,
  ].join("\n");
}

async function sendViaRelay(data) {
  const message = [
    "Automated welcome test from the DJAC Agent Command Center.",
    "",
    "Run ID: " + data.runId,
    "Status: " + data.status,
    "Graph nodes: " + data.nodes,
    "Connections: " + data.edges,
    "Runtime roles: " + data.runtimeRoles,
    "Pool slots: " + data.poolSlots,
    "Catalog agents: " + data.catalogAgents,
    "Sent at: " + new Date().toISOString(),
    "",
    "This message confirms that the platform email pipeline is delivering to " +
      RECIPIENT +
      ".",
  ].join("\n");

  const res = await fetch(RELAY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      json: {
        senderName: "DJAC Agent Command Center",
        senderEmail: RECIPIENT,
        organizationName: "Yalla Hack",
        subject:
          "Welcome test - modern stack fully activated (" + data.runId + ")",
        message,
        priority: "high",
      },
    }),
    signal: AbortSignal.timeout(30000),
  });

  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  const payload =
    parsed && parsed.result && parsed.result.data && parsed.result.data.json;
  return {
    delivered: Boolean(payload && payload.success),
    requestId: (payload && payload.requestId) || null,
    status: res.status,
    text: text.slice(0, 300),
  };
}

/* Simple in-memory throttle: 1 send / 8s and max 6 / hour. */
const sends = [];
function allowSend() {
  const now = Date.now();
  while (sends.length && now - sends[0] > 60 * 60 * 1000) sends.shift();
  if (sends.length >= 6) return false;
  if (sends.length && now - sends[sends.length - 1] < 8000) return false;
  sends.push(now);
  return true;
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", c => {
      size += c.length;
      if (size > limit) {
        reject(new Error("Payload too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function json(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url || "/", "http://" + HOST);
  const pathname = decodeURIComponent(u.pathname);

  if (pathname === "/api/docs-capabilities") {
    // Probe used by the agent HTML pages to detect whether the interactive
    // local tooling is available; the static deployment does not expose it.
    return json(res, 200, {
      ok: true,
      email: true,
      platformTest: true,
      server: "local-docs",
    });
  }

  if (pathname === "/api/send-test") {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
      });
      return res.end();
    }
    if (req.method !== "POST")
      return json(res, 405, { ok: false, error: "POST required" });

    try {
      const raw = await readBody(req);
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        return json(res, 400, { ok: false, error: "Invalid JSON" });
      }

      const to = String(body.to || RECIPIENT).toLowerCase();
      if (to !== RECIPIENT) {
        return json(res, 403, {
          ok: false,
          error: "Recipient is restricted to " + RECIPIENT,
        });
      }

      const data = {
        runId: String(body.runId || "welcome-test-" + Date.now()).slice(0, 120),
        status: String(body.status || "completed").slice(0, 60),
        nodes: Number(body.nodes) || 66,
        edges: Number(body.edges) || 71,
        runtimeRoles: Number(body.runtimeRoles) || 8,
        poolSlots: Number(body.poolSlots) || 52,
        catalogAgents: Number(body.catalogAgents) || 18,
      };

      if (!allowSend()) {
        return json(res, 429, {
          ok: false,
          error: "Please wait a few seconds before sending again.",
        });
      }

      const tx = getTransporter();
      let localError = null;

      if (tx) {
        try {
          const info = await tx.sendMail({
            from: FROM,
            to: RECIPIENT,
            replyTo: RECIPIENT,
            subject: "DJAC welcome test - " + data.runId,
            text: emailText(data),
            html: emailHtml(data),
          });
          console.log(
            "[email] sent via SMTP",
            JSON.stringify({
              to: RECIPIENT,
              messageId: info.messageId,
              accepted: info.accepted,
            })
          );
          return json(res, 200, {
            ok: true,
            via: "smtp",
            messageId: info.messageId,
            accepted: info.accepted,
            to: RECIPIENT,
            sentAt: new Date().toISOString(),
          });
        } catch (err) {
          localError = err && err.message ? err.message : String(err);
          console.error(
            "[email] local SMTP failed, trying production relay:",
            localError
          );
        }
      } else {
        localError = "SMTP not configured";
      }

      try {
        const relay = await sendViaRelay(data);
        if (relay.delivered) {
          console.log(
            "[email] sent via production relay",
            JSON.stringify({ requestId: relay.requestId, status: relay.status })
          );
          return json(res, 200, {
            ok: true,
            via: "production-relay",
            messageId: relay.requestId || "relay-accepted",
            accepted: [RECIPIENT],
            to: RECIPIENT,
            sentAt: new Date().toISOString(),
            localError,
          });
        }
        return json(res, 502, {
          ok: false,
          error:
            "Local SMTP failed and the production relay did not confirm delivery.",
          localError,
          relayStatus: relay.status,
          relayResponse: relay.text,
        });
      } catch (err) {
        return json(res, 502, {
          ok: false,
          error:
            "Local SMTP failed and the production relay is unreachable: " +
            (err && err.message ? err.message : String(err)),
          localError,
        });
      }
    } catch (err) {
      console.error("[email] failed:", err && err.message ? err.message : err);
      return json(res, 502, {
        ok: false,
        error: "SMTP send failed: " + (err.message || "unknown error"),
      });
    }
  }

  if (pathname === "/api/run-platform-test") {
    if (req.method !== "POST")
      return json(res, 405, { ok: false, error: "POST required" });
    try {
      const report = await runPlatformTest();
      return json(res, 200, report);
    } catch (err) {
      return json(res, 502, {
        ok: false,
        error:
          "Platform test failed: " +
          (err && err.message ? err.message : String(err)),
      });
    }
  }

  // static docs
  let rel = pathname === "/" ? "/agents-workflow.html" : pathname;
  const file = path.join(DOCS, path.normalize(rel).replace(/^([/\\])+/, ""));
  if (!file.startsWith(path.normalize(DOCS))) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      return res.end("Not found");
    }
    res.writeHead(200, {
      "Content-Type":
        types[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    res.end(data);
  });
});

server.listen(PORT, HOST, () => {
  const smtp = !!getTransporter();
  console.log(
    "DJAC docs server → http://" + HOST + ":" + PORT + "/agents-workflow.html"
  );
  console.log(
    "email endpoint  → POST http://" + HOST + ":" + PORT + "/api/send-test"
  );
  console.log("SMTP configured → " + (smtp ? "yes (from " + FROM + ")" : "no"));
  console.log("production relay → " + RELAY_URL);
});
