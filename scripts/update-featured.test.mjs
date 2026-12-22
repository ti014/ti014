import assert from "node:assert/strict";
import test from "node:test";
import { classifyRepo, fetchRepos, groupRepos, renderProject, updateReadme } from "./update-featured.mjs";

test("topics take priority; names and descriptions provide a fallback", () => {
  for (const [repo, expected] of [
    [{ name: "camera-detection", topics: ["esp32", "platformio"] }, "IoT & Embedded"],
    [{ name: "esp32-demo", topics: ["developer-tools"] }, "Tools & Apps"],
    [{ name: "tool", topics: ["machine-learning"] }, "AI / ML"],
    [{ name: "timewo-macropad" }, "IoT & Embedded"],
    [{ name: "Session_Based_RS_Project" }, "AI / ML"],
    [{ name: "vfl-splitnn-bancassurance" }, "AI / ML"],
    [{ name: "OCRLabeler" }, "AI / ML"],
    [{ name: "semantic_surveillance" }, "AI / ML"],
    [{ name: "bank-churn-statistical-analysis" }, "AI / ML"],
    [{ name: "tinasa-cmapss-rul-prediction" }, "AI / ML"],
    [{ name: "top-k-huim" }, "AI / ML"],
    [{ name: "YOLOv8" }, "AI / ML"],
    [{ name: "ImageProcessor", description: "Crop photos with face detection" }, "Tools & Apps"],
    [{ name: "document-analysis" }, "Other Projects"],
    [{ name: "translate-vn-extension-releases" }, "Tools & Apps"],
    [{ name: "IDM-Activator-Tool" }, "Tools & Apps"],
    [{ name: "demo", description: "ESP32 firmware" }, "IoT & Embedded"],
    [{ name: "chair" }, "Other Projects"],
    [{ name: "latex-report-template", topics: [] }, "Other Projects"],
  ]) assert.equal(classifyRepo(repo), expected, repo.name);
});

const NOW = Date.parse("2026-10-19T00:00:00Z");
const sourceRepo = (name, extra = {}) => ({
  name, language: "Python", size: 10, pushed_at: "2026-10-01T00:00:00Z", ...extra,
});

test("category limits are independent and unknown projects stay out", () => {
  const repos = Array.from({ length: 6 }, (_, i) => ({
    ...sourceRepo(`ml-${i}`), pushed_at: `2026-10-0${i + 1}T00:00:00Z`,
  }));
  const groups = groupRepos([
    ...repos,
    ...Array.from({ length: 3 }, (_, i) => sourceRepo(`esp32-${i}`)),
    ...Array.from({ length: 3 }, (_, i) => sourceRepo(`tool-${i}`)),
    sourceRepo("unclassified"),
  ], NOW);
  assert.deepEqual(groups.map(([name]) => name), ["AI / ML", "Tools & Apps", "IoT & Embedded"]);
  assert.deepEqual(groups[0][1].map((repo) => repo.name), ["ml-5", "ml-4", "ml-3", "ml-2"]);
  assert.equal(groups[1][1].length, 2);
  assert.equal(groups[2][1].length, 2);
  assert.equal(repos.length, 6);
  assert.equal(repos[0].name, "ml-0");
  assert.deepEqual(groupRepos([], NOW), []);
  assert.deepEqual(groupRepos([sourceRepo("unclassified")], NOW), []);
});

test("exclude unsuitable repos even when their topic matches", () => {
  const rejected = [
    ...["fork", "archived", "private", "is_template"].map((flag) => sourceRepo("ml-hidden", { [flag]: true })),
    ...["ti014", "ti014.github.io", "IDM-Activator-Tool", "ml-template", "MLTutorial", "ai-homework", "ai-exercise", "ai-HW1", "app-releases"].map((name) => sourceRepo(name, { topics: ["machine-learning"] })),
    sourceRepo("ml-empty", { size: 0 }),
    sourceRepo("ml-docs", { language: "TeX" }),
    sourceRepo("ml-binaries", { language: null }),
    sourceRepo("ml-old", { pushed_at: "2024-01-01T00:00:00Z", stargazers_count: 50 }),
    sourceRepo("ml-undated", { pushed_at: null }),
  ];
  assert.deepEqual(groupRepos(rejected, NOW), []);
});

test("recent pushes rank first, with descriptions and stars breaking ties", () => {
  const groups = groupRepos([
    sourceRepo("ml-recent", { pushed_at: "2026-10-18T00:00:00Z" }),
    sourceRepo("ml-described", { description: "Image classifier" }),
    sourceRepo("ml-starred", { stargazers_count: 2 }),
    sourceRepo("ml-other"),
  ], NOW);
  assert.deepEqual(groups[0][1].map((repo) => repo.name), ["ml-recent", "ml-described", "ml-starred", "ml-other"]);
});

test("render a compact link, escape metadata and fall back to language", () => {
  assert.equal(renderProject(sourceRepo("esp32-board")), "- **[ESP32 Board](https://github.com/ti014/esp32-board)** — Python");
  const line = renderProject(sourceRepo("tool", { description: "<script>\n[link](https://example.com) *bold*" }));
  assert.ok(!line.includes("<script>"));
  assert.ok(!line.includes("\n"));
  assert.ok(line.includes("\\[link\\]"));
  assert.ok(line.includes("\\*bold\\*"));
  assert.ok(renderProject(sourceRepo("tool", { description: "word ".repeat(100) })).endsWith("..."));
  assert.match(renderProject(sourceRepo("timewo-macropad")), /\[Live demo\]\(https:\/\/ti014\.github\.io\/timewo-macropad\/\)$/);
});

test("fetch all pages and verify whether TeX-heavy projects contain source code", async () => {
  const next = "https://api.github.com/users/ti014/repos?page=2";
  const requests = [];
  const repos = await fetchRepos(async (url) => {
    requests.push(url.toString());
    if (url.searchParams.get("page") === "2") {
      return Response.json([sourceRepo("top-k-huim", { language: "TeX" }), sourceRepo("ml-report", { language: "TeX" })]);
    }
    if (url.pathname.endsWith("/top-k-huim/languages")) return Response.json({ TeX: 1000, Python: 800 });
    if (url.pathname.endsWith("/ml-report/languages")) return Response.json({ TeX: 1000 });
    return Response.json([sourceRepo("LuckyDraw")], { headers: { Link: `<${next}>; rel="next"` } });
  }, NOW);
  assert.equal(requests.length, 4);
  assert.equal(requests[1], next);
  assert.deepEqual(groupRepos(repos, NOW).map(([category, projects]) => [category, projects.map((repo) => repo.name)]), [
    ["AI / ML", ["top-k-huim"]],
    ["Tools & Apps", ["LuckyDraw"]],
  ]);
});

test("a failed repository request fails the refresh", async () => {
  await assert.rejects(fetchRepos(async () => new Response(null, { status: 503 }), NOW), /GitHub API 503/);
  await assert.rejects(fetchRepos(async () => Response.json([]), NOW), /no public repositories/);
});

test("only replace the featured block and preserve Markdown spacing and CRLF", () => {
  const readme = "# Profile\r\n\r\n<!-- FEATURED:START -->\r\nOld content\r\n<!-- FEATURED:END -->\r\n\r\n## Activity\r\n";
  const groups = groupRepos([sourceRepo("timewo-macropad")], NOW);
  const updated = updateReadme(readme, groups);
  assert.ok(updated.startsWith("# Profile\r\n\r\n<!-- FEATURED:START -->\r\n\r\n### IoT & Embedded\r\n\r\n"));
  assert.ok(updated.endsWith("\r\n\r\n<!-- FEATURED:END -->\r\n\r\n## Activity\r\n"));
  assert.equal(updateReadme(updated, groups), updated);
  assert.match(updateReadme(readme, []), /No public projects currently match/);
  assert.throws(() => updateReadme(`${readme}<!-- FEATURED:END -->`, groups), /Invalid FEATURED markers/);
});
