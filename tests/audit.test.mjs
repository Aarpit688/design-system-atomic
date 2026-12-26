import { test } from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const audit = fileURLToPath(new URL("../skills/design-system-atomic/scripts/audit.mjs", import.meta.url));

// Runs the audit on one CSS page inside a temporary folder.
function runAudit(t, css, app = "src") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "src"));
  fs.writeFileSync(path.join(dir, "tokens.css"), ":root { --ink: #111; }\n");
  fs.writeFileSync(path.join(dir, "src", "page.css"), css);
  const r = spawnSync(process.execPath, [audit, "--tokens", "tokens.css", "--app", app, "--strict"], { cwd: dir, encoding: "utf8" });
  const count = r.stdout.match(/(\d+)\s+Hardcoded values outside tokens/);
  return { code: r.status, count: count && Number(count[1]), stdout: r.stdout };
}

function run(t, css, app = "src") {
  const { code, count } = runAudit(t, css, app);
  return { code, count };
}

test("a page using only tokens passes", (t) => {
  assert.deepStrictEqual(run(t, ".a { color: var(--ink); }"), { code: 0, count: 0 });
});

test("a raw px value fails in strict mode", (t) => {
  assert.deepStrictEqual(run(t, ".a { margin: 8px; }"), { code: 1, count: 1 });
});

test("uppercase and mixed-case px units are reported in lowercase", (t) => {
  const r = runAudit(t, ".a { width: 8PX; height: 8Px; max-width: 8px; }");
  assert.strictEqual(r.code, 1);
  assert.strictEqual(r.count, 3);
  assert.match(r.stdout, /dimensions \(width\/height\/max\/min\): 8px:3/);
  assert.doesNotMatch(r.stdout, /8P[Xx]/);
});

test("1PX borders count under 1px borders and 0PX is ignored", (t) => {
  const border = runAudit(t, ".a { border: 1PX solid var(--ink); }");
  assert.strictEqual(border.code, 0);
  assert.strictEqual(border.count, 0);
  assert.match(border.stdout, /\b1\s+1px borders/);

  assert.deepStrictEqual(run(t, ".a { margin: 0PX; padding: 0Px; }"), { code: 0, count: 0 });
});

test("rem values outside tokens are reported as review without failing strict mode", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "src"));
  fs.writeFileSync(path.join(dir, "tokens.css"), ":root { --ink: #111; --gap: 1rem; }\n.tok { margin: 2rem; }\n");
  fs.writeFileSync(
    path.join(dir, "src", "page.css"),
    "@media (min-width: 48rem) { .card { margin: 0.5rem; padding: 1.5rem; gap: var(--gap, 1rem); border-width: 0rem; } }\n",
  );
  const r = spawnSync(process.execPath, [audit, "--tokens", "tokens.css", "--app", "src", "--strict"], { cwd: dir, encoding: "utf8" });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\b0\s+Hardcoded values outside tokens/);
  assert.match(r.stdout, /\b2\s+rem values outside tokens\s+\[review\]/);
  assert.match(r.stdout, /margin\s+0\.5rem/);
  assert.match(r.stdout, /padding\s+1\.5rem/);
});

test("a missing app folder exits with 2", (t) => {
  assert.strictEqual(run(t, ".a {}", "nope").code, 2);
});

test("an unknown config key exits with 2", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "ds.config.json"), JSON.stringify({ max: 0 }));
  const r = spawnSync(process.execPath, [audit, "--config", "ds.config.json"], { cwd: dir, encoding: "utf8" });
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /Unknown key "max"/);
});


test("a .pcss file is scanned", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "src"));
  fs.writeFileSync(path.join(dir, "tokens.css"), ":root { --ink: #111; }");
  fs.writeFileSync(path.join(dir, "src", "page.pcss"), ".a { margin: 8px; }");
  const r = spawnSync(process.execPath, [audit, "--tokens", "tokens.css", "--app", "src", "--strict"], { cwd: dir, encoding: "utf8" });
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /1\s+Hardcoded values outside tokens/);
});


test("invalid --max and --icons exit with 2", () => {
  for (const flag of ["--max", "--icons"]) {
    const r = spawnSync(process.execPath, [audit, flag, "abc"], { encoding: "utf8" });
    assert.strictEqual(r.status, 2, flag);
    assert.match(r.stderr, new RegExp(`Invalid ${flag}`));
  }
});

// Runs the audit on one component and returns the colors it lists as written in code.
function codeColors(t, tsx) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "src"));
  fs.writeFileSync(path.join(dir, "tokens.css"), ":root { --ink: #111; }\n");
  fs.writeFileSync(path.join(dir, "src", "A.tsx"), tsx);
  const r = spawnSync(process.execPath, [audit, "--tokens", "tokens.css", "--app", "src", "--strict"], { cwd: dir, encoding: "utf8" });
  const count = r.stdout.match(/(\d+)\s+Colors written in code/);
  return { code: r.status, count: count && Number(count[1]), stdout: r.stdout };
}

test("lab(), lch() and color() in a component are reported", (t) => {
  const r = codeColors(t, 'export const A = () => <Box color="lch(50% 40 20)" bg="lab(50% -40 20 / 0.5)" edge="color(display-p3 1 0 0)" />;\n');
  assert.strictEqual(r.code, 1);
  assert.strictEqual(r.count, 3, r.stdout);
  assert.match(r.stdout, /src\/A\.tsx:1\s+color\(display-p3 1 0 0\)/);

  assert.strictEqual(codeColors(t, 'const a = ["COLOR(display-p3 1 0 0)", "LAB(none 40 20)", "Lch(.5 40 20)"];\n').count, 3);
});

test("text that only looks like lab(), lch() or color() in a component is not reported", (t) => {
  const r = codeColors(t, 'const a = ["my-color(1)", "Color(s)", "color(red)", "Lab(s)", "lab(from var(--ink) l a b)", "color(from var(--ink) srgb r g b)"];\n');
  assert.strictEqual(r.count, 0, r.stdout);
  assert.strictEqual(r.code, 0);
});
