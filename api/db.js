// Saves journal notes, mood edits and text edits to notes.json on the "notes" branch of this repo.
// Needs a GITHUB_TOKEN env var (fine-grained, this repo only, Contents: read and write).
const REPO = 'lilmissdao/trading-journal', BRANCH = 'notes', FILE = 'notes.json';
const API = `https://api.github.com/repos/${REPO}/contents/${FILE}`;
const COLS = ['live', 'moods', 'texts', 'days'];
const gh = (url, opt = {}) => fetch(url, { ...opt, headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'trading-journal', ...(opt.headers || {}) } });

async function load() {
  const r = await gh(`${API}?ref=${BRANCH}`, { cache: 'no-store' });
  if (r.status === 404) return { data: Object.fromEntries(COLS.map(c => [c, {}])), sha: null };
  if (!r.ok) throw new Error('github_read_' + r.status);
  const j = await r.json();
  const data = JSON.parse(Buffer.from(j.content, 'base64').toString('utf8') || '{}');
  for (const c of COLS) data[c] ??= {};
  return { data, sha: j.sha };
}
async function save(data, sha, msg) {
  const body = { message: msg, branch: BRANCH, content: Buffer.from(JSON.stringify(data, null, 1)).toString('base64') };
  if (sha) body.sha = sha;
  return gh(API, { method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!process.env.GITHUB_TOKEN) return res.status(500).json({ error: 'no_token' });
  try {
    if (req.method === 'GET') return res.status(200).json((await load()).data);
    if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
    const { op, col, id, data } = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    if (!COLS.includes(col) || !/^[\w.:-]{1,80}$/.test(id || '') || !['set', 'update', 'delete'].includes(op)) return res.status(400).json({ error: 'bad_request' });
    if (op !== 'delete' && (typeof data !== 'object' || JSON.stringify(data).length > 8000)) return res.status(400).json({ error: 'bad_data' });
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: all, sha } = await load();
      if (op === 'delete') delete all[col][id];
      else all[col][id] = op === 'update' ? { ...(all[col][id] || {}), ...data } : data;
      const r = await save(all, sha, `${op} ${col}/${id}`);
      if (r.ok) return res.status(200).json({ ok: true, id });
      if (r.status !== 409 && r.status !== 422) return res.status(502).json({ error: 'github_write_' + r.status });
    }
    return res.status(409).json({ error: 'conflict' });
  } catch (e) {
    return res.status(502).json({ error: String(e.message || e) });
  }
}
