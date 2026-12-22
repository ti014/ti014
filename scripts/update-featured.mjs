import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const USER = "ti014";
const README = "README.md";
const REPOS_API = `https://api.github.com/users/${USER}/repos?type=owner&sort=pushed&per_page=100`;
const CATEGORY_LIMITS = new Map([["AI / ML", 4], ["Tools & Apps", 2], ["IoT & Embedded", 2]]);
const EXCLUDE = new Set([USER, `${USER}.github.io`, "idm-activator-tool"]);
const DOCUMENT_LANGUAGES = new Set(["TeX", "Rich Text Format", "Markdown"]);
const PROJECT_DETAILS = new Map([
  ["top-k-huim", { title: "Top-k HUIM on Online Retail", description: "High-utility itemset mining on retail transactions, with Java experiments and a dashboard." }],
  ["tinasa-cmapss-rul-prediction", { title: "NASA C-MAPSS RUL Prediction", description: "Predictive maintenance and remaining useful life estimation on NASA turbofan data." }],
  ["ocrlabeler", { title: "OCRLabeler", description: "Image annotation app with VietOCR predictions." }],
  ["session_based_rs_project", { title: "Session-Based Recommendation System", description: "Next-item recommendation on Yoochoose click sessions using SKNN and GRU4Rec." }],
  ["vfl-splitnn-bancassurance", { title: "VFL with SplitNN for Bancassurance", description: "Vertical federated learning for life insurance lapse prediction." }],
  ["timewo-macropad", { title: "Timewo Macropad", description: "ESP32 BLE macropad firmware and a Windows configuration app.", demo: "https://ti014.github.io/timewo-macropad/" }],
]);

const CATEGORY_RULES = [
  ["IoT & Embedded", /\b(?:iot|esp32(?: ?[cs]\d)?|esp8266|arduino|platformio|embedded|firmware|microcontrollers?|macropad|raspberry ?pi)\b/i],
  ["AI / ML", /\b(?:ai|ml|machine learning|deep learning|computer vision|data science|data mining|itemset mining|huim|federat\w*|split ?nn|vfl|adversarial|surveillance|(?:anomaly|face|fall|object) detect\w*|yol ?o\w*|tensor ?rt|onnx|recommend\w*|session based rs|churn|statistical analysis|ocr\w*|ll ?ms?|rag|gpt\w*|regression|classification|clustering|nlp|bert|hugging ?face|rul|c ?mapss|predictive maintenance)\b/i],
  ["Tools & Apps", /\b(?:developer tools|tools?|utility|utilities|cli|scripts?|extensions?|browsers?|apps?|bots?|web|vue|react|frontend|tkinter|linux|kindle|lucky draw|image processor|box labeler)\b/i],
];

const splitWords = (text) => text
  .replace(/[-_]+/g, " ")
  .replace(/([a-z\d])([A-Z])/g, "$1 $2")
  .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
  .trim();

export const classifyRepo = (repo) => {
  const topics = (repo.topics ?? []).map(splitWords);
  const name = splitWords(repo.name);
  const description = splitWords(repo.description ?? "");
  return CATEGORY_RULES.find(([, rule]) => topics.some((topic) => rule.test(topic)))?.[0]
    ?? CATEGORY_RULES.find(([, rule]) => rule.test(name))?.[0]
    ?? CATEGORY_RULES.find(([, rule]) => rule.test(description))?.[0]
    ?? "Other Projects";
};

const isCandidate = (repo, now) => {
  const cutoff = now - 730 * 24 * 60 * 60 * 1000;
  return !repo.fork && !repo.archived && !repo.private && !repo.is_template
    && !EXCLUDE.has(repo.name.toLowerCase()) && repo.size > 0 && Boolean(repo.language)
    && Date.parse(repo.pushed_at) >= cutoff
    && !/template|tutorial|homework|exercise|(?:^|[-_])(?:hw\d*|releases?)(?:$|[-_])/i.test(repo.name);
};

const additionalSourceLanguage = (repo) => Object.entries(repo.languages ?? {})
  .find(([language, bytes]) => bytes > 0 && !DOCUMENT_LANGUAGES.has(language))?.[0];

export const groupRepos = (repos, now = Date.now()) => {
  const eligible = repos
    .filter((repo) => isCandidate(repo, now)
      && (!DOCUMENT_LANGUAGES.has(repo.language) || additionalSourceLanguage(repo)))
    .sort((a, b) => Date.parse(b.pushed_at) - Date.parse(a.pushed_at)
      || Number(Boolean(b.description?.trim())) - Number(Boolean(a.description?.trim()))
      || (b.stargazers_count ?? 0) - (a.stargazers_count ?? 0)
      || a.name.localeCompare(b.name));
  const groups = new Map([...CATEGORY_LIMITS.keys()].map((category) => [category, []]));
  for (const repo of eligible) {
    const category = classifyRepo(repo);
    const group = groups.get(category);
    if (group && group.length < CATEGORY_LIMITS.get(category)) group.push(repo);
  }
  return [...groups].filter(([, repos]) => repos.length > 0);
};

const ACRONYMS = new Set([
  "vfl", "nn", "rs", "ocr", "idm", "ml", "ai", "nlp", "rag", "llm",
  "gpu", "api", "sql", "dl", "cv", "rl", "gan", "vae", "cnn", "rnn",
  "lstm", "bert", "gpt", "onnx", "tensorrt", "ui", "ux", "iot", "esp32",
  "tts", "stt", "asr", "yolo", "vit", "mlp", "svm", "knn", "pca",
]);
const LOWERCASE = new Set(["of", "for", "and", "the", "to", "in", "on", "with", "a", "an", "at", "by", "from", "or", "as", "is"]);

const prettifyName = (slug) => {
  const name = splitWords(slug);
  if (!name) return slug;
  return name.split(/\s+/).map((word, index) => {
    const lower = word.toLowerCase();
    if (ACRONYMS.has(lower)) return lower.toUpperCase();
    if (index !== 0 && LOWERCASE.has(lower)) return lower;
    return lower[0].toUpperCase() + lower.slice(1);
  }).join(" ");
};

export const fetchRepos = async (fetchPage = fetch, now = Date.now()) => {
  const headers = { "User-Agent": "ti014-readme-bot", Accept: "application/vnd.github+json" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const request = async (url) => {
    const response = await fetchPage(url, { headers, signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`GitHub API ${response.status} for ${url.pathname}`);
    return response;
  };

  const repos = [];
  const api = new URL(REPOS_API);
  let url = api;
  while (url) {
    const response = await request(url);
    const page = await response.json();
    if (!Array.isArray(page)) throw new Error("Unexpected GitHub repository list");
    repos.push(...page);
    const next = response.headers.get("link")?.match(/<([^>]+)>;\s*rel="next"/i)?.[1];
    url = next ? new URL(next) : null;
    if (url && url.origin !== api.origin) throw new Error("Unexpected GitHub pagination URL");
  }
  if (repos.length === 0) throw new Error("GitHub returned no public repositories");

  for (const repo of repos) {
    if (!DOCUMENT_LANGUAGES.has(repo.language) || !isCandidate(repo, now)
      || !CATEGORY_LIMITS.has(classifyRepo(repo))) continue;
    const response = await request(new URL(`/repos/${USER}/${encodeURIComponent(repo.name)}/languages`, api));
    const languages = await response.json();
    if (!languages || typeof languages !== "object" || Array.isArray(languages)) {
      throw new Error(`Unexpected GitHub language data for ${repo.name}`);
    }
    repo.languages = languages;
  }
  return repos;
};

const escapeMarkdown = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/[\\`*_[\]{}~]/g, "\\$&");

export const renderProject = (repo) => {
  const project = PROJECT_DETAILS.get(repo.name.toLowerCase());
  const title = escapeMarkdown(project?.title ?? prettifyName(repo.name));
  const url = `https://github.com/${USER}/${encodeURIComponent(repo.name)}`;
  const summary = (project?.description ?? repo.description?.trim()) || additionalSourceLanguage(repo) || repo.language || "";
  let detail = summary.replace(/\s+/g, " ");
  const characters = Array.from(detail);
  if (characters.length > 140) {
    const shortened = characters.slice(0, 137).join("");
    detail = `${shortened.replace(/\s+\S*$/, "") || shortened}...`;
  }
  const demo = project?.demo ? ` [Live demo](${project.demo})` : "";
  return `- **[${title}](${url})**${detail ? ` — ${escapeMarkdown(detail)}` : ""}${demo}`;
};

export const updateReadme = (readme, groups) => {
  const markers = [...readme.matchAll(/^<!-- FEATURED:(START|END) -->(?=\r?$)/gm)];
  const [start, end] = markers;
  if (markers.length !== 2 || start[1] !== "START" || end[1] !== "END") {
    throw new Error("Invalid FEATURED markers in README");
  }
  const startEnd = start.index + start[0].length;
  const eol = readme.startsWith("\r\n", startEnd) ? "\r\n" : "\n";
  const sections = groups.map(([category, repos]) => [
    `### ${category}`, "", ...repos.map(renderProject),
  ].join(eol));
  const featured = sections.join(eol + eol) || "No public projects currently match the featured categories.";
  return `${readme.slice(0, startEnd)}${eol}${eol}${featured}${eol}${eol}${readme.slice(end.index)}`;
};

const main = async () => {
  const now = Date.now();
  const readme = readFileSync(README, "utf8");
  const all = await fetchRepos(fetch, now);
  const groups = groupRepos(all, now);
  const next = updateReadme(readme, groups);
  if (next === readme) {
    console.log("No changes.");
    return;
  }

  writeFileSync(README, next);
  console.log(`Updated README with ${groups.reduce((count, [, repos]) => count + repos.length, 0)} repos across ${groups.length} categories.`);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
};
