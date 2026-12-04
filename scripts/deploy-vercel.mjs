// Deploy Make my ad to Vercel via the connector CLI (project is NOT Git-linked).
// Uploads text files inline, then creates a production deployment.
// First run creates the project (projectSettings framework null); the
// returned projectId is saved to scripts/.vercel-project.json for later runs.
// Usage: node scripts/deploy-vercel.mjs
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const TEAM_ID = "team_RioNrdga3Q1JDQxnbYBPW1HM";
const VERCEL_CLI = "/opt/hatch/bin/vercel";
const STATE_FILE = path.join(ROOT, "scripts", ".vercel-project.json");

const EXCLUDE_DIRS = new Set(["node_modules", ".git", "tests"]);
const EXCLUDE_FILES = new Set(["scripts/deploy-vercel.mjs", "scripts/.vercel-project.json"]);

function listFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue; // e.g. node_modules -> CRM checkout
    const full = path.join(dir, entry.name);
    const rel = path.relative(ROOT, full);
    if (entry.isDirectory()) {
      if (!EXCLUDE_DIRS.has(entry.name)) listFiles(full, out);
    } else if (!EXCLUDE_FILES.has(rel)) {
      out.push(rel);
    }
  }
  return out;
}

function callTool(name, args) {
  return new Promise((resolve, reject) => {
    execFile(
      VERCEL_CLI,
      ["call-tool", "--name", name, "--arguments-json", JSON.stringify(args)],
      { maxBuffer: 64 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) return reject(new Error(`${name} failed: ${stderr || err.message}`));
        try {
          const outer = JSON.parse(stdout);
          const text = outer?.content?.[0]?.text;
          resolve(text ? JSON.parse(text) : outer);
        } catch (e) {
          reject(new Error(`${name} unparsable output: ${stdout.slice(0, 500)}`));
        }
      }
    );
  });
}

let projectId = null;
try { projectId = JSON.parse(fs.readFileSync(STATE_FILE, "utf-8")).projectId || null; } catch {}

const files = listFiles(ROOT).sort();
console.log(`Uploading ${files.length} files...`);
const deploymentFiles = files.map((rel) => {
  const buf = fs.readFileSync(path.join(ROOT, rel));
  return { file: rel, data: buf.toString("utf-8"), encoding: "utf-8" };
});

console.log("Creating production deployment...");
const body = { name: "ad-maker", target: "production", files: deploymentFiles };
if (projectId) body.project = projectId;
else body.projectSettings = { framework: null };
const dep = await callTool("create_deployment", { teamId: TEAM_ID, requestBody: body });
console.log(JSON.stringify(dep, null, 2));
const d = dep?.result?.deployment || dep;
const pid = d?.project?.id || dep?.projectId;
if (pid && pid !== projectId) {
  fs.writeFileSync(STATE_FILE, JSON.stringify({ projectId: pid }, null, 2));
  console.log("Saved projectId:", pid);
}
if (d?.url) console.log("Live URL: https://" + d.url);
console.log("Deployment id:", d?.id, "state:", d?.readyState || d?.state);
