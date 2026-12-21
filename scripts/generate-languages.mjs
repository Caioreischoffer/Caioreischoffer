// Generates assets/languages.svg: a language radar, a top-languages list and a stats row.
// It runs in GitHub Actions (see .github/workflows/languages.yml) with Node 20+.
//   GITHUB_TOKEN=... GH_USER=Caioreischoffer node scripts/generate-languages.mjs
// Local test with saved data instead of the API:
//   node scripts/generate-languages.mjs --fixture fixture.json
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";

const USER = process.env.GH_USER || "Caioreischoffer";
const TOKEN = process.env.GITHUB_TOKEN;
const IGNORE = new Set(["PLpgSQL", "Dockerfile", "Shell", "Batchfile"]); // noise, not "languages I code in"
const TOP = 6;
// GitHub's own language colors (from github-linguist)
const COLORS = {
  TypeScript: "#3178c6", JavaScript: "#f1e05a", HTML: "#e34c26", CSS: "#663399", Python: "#3572A5",
  Java: "#b07219", Jupyter: "#DA5B0B", "Jupyter Notebook": "#DA5B0B", Shell: "#89e051", Go: "#00ADD8",
  Rust: "#dea584", "C++": "#f34b7d", C: "#555555", "C#": "#178600", Kotlin: "#A97BFF", Swift: "#F05138",
  PHP: "#4F5D95", Ruby: "#701516", Dart: "#00B4AB", Lua: "#000080", Luau: "#00A2FF", SCSS: "#c6538c", Vue: "#41b883",
};
const FALLBACK = ["#d0d7de", "#a8b1bb", "#8b949e", "#6e7681", "#57606a", "#484f58"];
const colorOf = (name, i) => COLORS[name] || FALLBACK[i % FALLBACK.length];

async function gh(path) {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: { Authorization: `Bearer ${TOKEN}`, "User-Agent": USER, Accept: "application/vnd.github+json" },
  });
  if (!res.ok) throw new Error(`${path} -> ${res.status}`);
  return res.json();
}

async function ghql(query, variables) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "User-Agent": USER },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data;
}

async function collect() {
  const repos = (await gh(`/users/${USER}/repos?per_page=100&type=owner`)).filter((r) => !r.fork);
  const bytes = {};
  for (const r of repos) {
    const langs = await gh(`/repos/${USER}/${r.name}/languages`);
    for (const [lang, n] of Object.entries(langs)) bytes[lang] = (bytes[lang] || 0) + n;
  }
  const stars = repos.reduce((s, r) => s + r.stargazers_count, 0);
  const data = await ghql(
    `query($login:String!){ user(login:$login){ contributionsCollection{ totalCommitContributions totalPullRequestContributions } } }`,
    { login: USER }
  );
  const c = data.user.contributionsCollection;
  return { bytes, repos: repos.length, commits: c.totalCommitContributions, prs: c.totalPullRequestContributions, stars };
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

export function render({ bytes, repos, commits, prs, stars }, updated = new Date()) {
  const entries = Object.entries(bytes).filter(([l]) => !IGNORE.has(l)).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((s, [, n]) => s + n, 0) || 1;
  const top = entries.slice(0, TOP).map(([name, n]) => ({ name, pct: (n / total) * 100 }));

  const W = 860, H = 430;
  const font = `font-family="'Segoe UI',Helvetica,Arial,sans-serif"`;
  let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${font}>
<rect width="${W}" height="${H}" rx="12" fill="#0d1117"/>`;

  // Card 1: radar (square-root scale, so small languages are still visible)
  out += `<rect x="12" y="12" width="410" height="300" rx="10" fill="#0d1117" stroke="#e6edf3" stroke-opacity=".85"/>
<text x="32" y="44" fill="#ffffff" font-size="15" font-weight="600">Language radar</text>`;
  const cx = 217, cy = 166, R = 84, n = Math.max(top.length, 3);
  const maxSqrt = Math.sqrt(top[0]?.pct || 1);
  const pt = (i, r) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  };
  for (const f of [0.25, 0.5, 0.75, 1]) {
    const ring = Array.from({ length: n }, (_, i) => pt(i, R * f).map((v) => v.toFixed(1)).join(",")).join(" ");
    out += `<polygon points="${ring}" fill="none" stroke="#30363d"/>`;
  }
  const shape = top.map((l, i) => pt(i, R * Math.max(0.06, Math.sqrt(l.pct) / maxSqrt)));
  top.forEach((l, i) => {
    const [x, y] = pt(i, R);
    out += `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#30363d"/>`;
    const [lx, ly] = pt(i, R + 22);
    const anchor = Math.abs(lx - cx) < 8 ? "middle" : lx > cx ? "start" : "end";
    out += `<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="${anchor}" fill="${colorOf(l.name, i)}" font-size="12" font-weight="600">${esc(l.name)}</text>`;
  });
  out += `<polygon points="${shape.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ")}" fill="#ffffff" fill-opacity=".18" stroke="#ffffff" stroke-width="2"/>`;
  shape.forEach(([x, y], i) => { out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="${colorOf(top[i].name, i)}" stroke="#0d1117" stroke-width="1.5"/>`; });
  out += `<text x="32" y="298" fill="#8b949e" font-size="11">Share of code by language, square-root scale</text>`;

  // Card 2: top languages
  out += `<rect x="438" y="12" width="410" height="300" rx="10" fill="#0d1117" stroke="#e6edf3" stroke-opacity=".85"/>
<text x="458" y="44" fill="#ffffff" font-size="15" font-weight="600">Top languages</text>`;
  const shades = top.map((l, i) => colorOf(l.name, i));
  let sx = 458;
  top.forEach((l, i) => {
    const w = (370 * l.pct) / 100;
    out += `<rect x="${sx.toFixed(1)}" y="60" width="${Math.max(w, 1.5).toFixed(1)}" height="8" fill="${shades[i]}"/>`;
    sx += w;
  });
  top.forEach((l, i) => {
    const y = 98 + i * 32;
    out += `<circle cx="464" cy="${y - 4}" r="5" fill="${shades[i]}"/>
<text x="478" y="${y}" fill="#e6edf3" font-size="13">${esc(l.name)}</text>
<text x="828" y="${y}" text-anchor="end" fill="#ffffff" font-size="13" font-weight="600">${l.pct.toFixed(1)}%</text>
<rect x="478" y="${y + 7}" width="350" height="3" rx="1.5" fill="#21262d"/>
<rect x="478" y="${y + 7}" width="${Math.max((350 * l.pct) / 100, 3).toFixed(1)}" height="3" rx="1.5" fill="${shades[i]}"/>`;
  });
  const d = updated.toISOString().slice(0, 10);
  out += `<text x="458" y="298" fill="#8b949e" font-size="11">updated ${d}</text>`;

  // Card 3: stats row
  out += `<rect x="12" y="326" width="836" height="92" rx="10" fill="#0d1117" stroke="#e6edf3" stroke-opacity=".85"/>`;
  const stats = [["Repositories", repos], ["Commits this year", commits], ["Pull requests", prs], ["Stars earned", stars]];
  stats.forEach(([label, v], i) => {
    const x = 32 + i * 209;
    if (i) out += `<line x1="${x - 14}" y1="346" x2="${x - 14}" y2="398" stroke="#30363d"/>`;
    out += `<text x="${x}" y="356" fill="#c9d1d9" font-size="12">${label}</text>
<text x="${x}" y="396" fill="#ffffff" font-size="28" font-weight="300">${v}</text>`;
  });
  return out + `</svg>\n`;
}

const fixtureArg = process.argv.indexOf("--fixture");
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const data = fixtureArg > -1 ? JSON.parse(readFileSync(process.argv[fixtureArg + 1], "utf8")) : await collect();
  mkdirSync("assets", { recursive: true });
  writeFileSync("assets/languages.svg", render(data));
  console.log("assets/languages.svg written");
}
