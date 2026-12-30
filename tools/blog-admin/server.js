'use strict';

/*
 * wenyangblog 本地文章管理面板 —— 后端
 * 仅监听 127.0.0.1，使用 Node 内置模块，无外部依赖。
 * 复用项目已安装的 js-yaml 解析/生成 Hexo 文章 front-matter。
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const jsYaml = require('js-yaml');

const HOST = '127.0.0.1';
const PORT = 3080;

const ROOT = path.resolve(__dirname, '..', '..');
const POSTS_DIR = path.join(ROOT, 'source', '_posts');
const DRAFTS_DIR = path.join(ROOT, 'source', '_drafts');
const PUBLIC_DIR = path.join(__dirname, 'static');
const HEXO_BIN = path.join(ROOT, 'node_modules', 'hexo', 'bin', 'hexo');
const NODE_EXE = path.join(ROOT, '.tools', 'node-v24.16.0-win-x64', 'node.exe');

// 面板通过双击 .cmd 启动时，Windows 默认 PATH 可能不含 git，而部署需要 git。
// 这里显式定位 git 并加入 PATH，保证「部署发布」按钮可用。
const GIT_DIR = (() => {
  const candidates = [
    'C:\\Program Files\\Git\\cmd',
    'C:\\Program Files\\Git\\bin',
    'C:\\Program Files (x86)\\Git\\cmd',
    'C:\\Program Files (x86)\\Git\\bin'
  ];
  for (const d of candidates) {
    if (fs.existsSync(path.join(d, 'git.exe'))) return d;
  }
  return null;
})();

if (GIT_DIR) {
  const parts = (process.env.PATH || '').split(path.delimiter);
  if (!parts.includes(GIT_DIR)) {
    process.env.PATH = GIT_DIR + path.delimiter + process.env.PATH;
  }
}

ensureDraftsDir();

// ---------- 工具函数 ----------

function toArray(v) {
  if (v == null) return [];
  return Array.isArray(v) ? v : [v];
}

function nowLocal() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function stripAnsi(s) {
  return String(s).replace(/\x1b\[[0-9;]*m/g, '');
}

// 把文件内容切分为 front-matter 与正文
function splitFrontMatter(content) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  if (lines[0] !== '---') return { fmText: '', body: content };
  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === '---') { end = i; break; }
  }
  if (end === -1) return { fmText: '', body: content };
  return {
    fmText: lines.slice(1, end).join('\n'),
    body: lines.slice(end + 1).join('\n')
  };
}

// 用 JSON_SCHEMA 解析，保证 date 保持字符串而非时间戳对象
function parseFrontMatter(fmText) {
  if (!fmText.trim()) return {};
  try {
    return jsYaml.load(fmText, { schema: jsYaml.JSON_SCHEMA }) || {};
  } catch (e) {
    return {};
  }
}

// 组装完整文章文件内容
function buildFileContent(post) {
  const fm = {
    title: post.title || '未命名文章',
    date: post.date || nowLocal(),
    tags: toArray(post.tags),
    categories: toArray(post.categories)
  };
  const header = jsYaml.dump(fm, { schema: jsYaml.JSON_SCHEMA, lineWidth: -1, noRefs: true });
  return '---\n' + header + '---\n\n' + (post.content || '');
}

// slug 只允许字母数字、下划线、连字符，防止路径穿越
function sanitizeSlug(slug) {
  let s = String(slug || '').trim().replace(/\.md$/i, '');
  if (!/^[a-zA-Z0-9_-]+$/.test(s)) return null;
  return s;
}

// ---------- 文章 CRUD ----------

// 私密文章放在 Hexo 草稿目录 _drafts。Hexo 默认 render_drafts:false，
// 草稿不会进入生成的站点，也就不会被部署到线上，互联网访客无法看到。
function ensureDraftsDir() {
  if (!fs.existsSync(DRAFTS_DIR)) fs.mkdirSync(DRAFTS_DIR, { recursive: true });
}

function resolvePostFile(slug) {
  const pub = path.join(POSTS_DIR, slug + '.md');
  if (fs.existsSync(pub)) return { file: pub, isDraft: false };
  const draft = path.join(DRAFTS_DIR, slug + '.md');
  if (fs.existsSync(draft)) return { file: draft, isDraft: true };
  return null;
}

function slugExists(slug) {
  return !!resolvePostFile(slug);
}

function listPosts() {
  const result = [];
  const sources = [[POSTS_DIR, false], [DRAFTS_DIR, true]];
  for (const [dir, isDraft] of sources) {
    if (!fs.existsSync(dir)) continue;
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
    for (const f of files) {
      const slug = f.slice(0, -3);
      const raw = fs.readFileSync(path.join(dir, f), 'utf8');
      const { fmText } = splitFrontMatter(raw);
      const fm = parseFrontMatter(fmText);
      result.push({
        slug,
        title: fm.title || slug,
        date: fm.date || '',
        tags: toArray(fm.tags),
        categories: toArray(fm.categories),
        private: isDraft
      });
    }
  }
  return result.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

function readPost(slug) {
  const r = resolvePostFile(slug);
  if (!r) throw new Error('文章不存在');
  const raw = fs.readFileSync(r.file, 'utf8');
  const { fmText, body } = splitFrontMatter(raw);
  const fm = parseFrontMatter(fmText);
  return {
    slug,
    title: fm.title || '',
    date: fm.date || '',
    tags: toArray(fm.tags),
    categories: toArray(fm.categories),
    content: body,
    private: r.isDraft
  };
}

// 写回时按 post.private 决定目标目录；若跨目录则移动（写新、删旧）
function writePost(slug, post) {
  const isDraft = !!post.private;
  const targetDir = isDraft ? DRAFTS_DIR : POSTS_DIR;
  const otherDir = isDraft ? POSTS_DIR : DRAFTS_DIR;
  const otherFile = path.join(otherDir, slug + '.md');
  ensureDraftsDir();
  fs.writeFileSync(path.join(targetDir, slug + '.md'), buildFileContent(post), 'utf8');
  if (fs.existsSync(otherFile)) fs.unlinkSync(otherFile);
}

function deletePost(slug) {
  const r = resolvePostFile(slug);
  if (!r) throw new Error('文章不存在');
  fs.unlinkSync(r.file);
}

// 上传本地 Markdown：解析 front-matter（若有），自动生成 slug/标题/日期
function uploadPost(body) {
  const content = String(body.content || '');
  const { fmText, body: rawBody } = splitFrontMatter(content);
  const fm = parseFrontMatter(fmText);
  const baseName = String(body.filename || '').replace(/\.(md|markdown)$/i, '');
  let slug = sanitizeSlug(baseName) || null;
  if (!slug) {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    slug = `post-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  }
  if (slugExists(slug)) {
    let i = 2;
    while (slugExists(`${slug}-${i}`)) i++;
    slug = `${slug}-${i}`;
  }
  const post = {
    title: fm.title || baseName || '未命名文章',
    date: fm.date || nowLocal(),
    tags: toArray(fm.tags),
    categories: toArray(fm.categories),
    content: rawBody,
    private: !!body.private
  };
  writePost(slug, post);
  return { slug, private: !!body.private, title: post.title };
}

// ---------- 调用 hexo ----------

function runHexo(cmd) {
  return new Promise((resolve) => {
    const env = Object.assign({}, process.env);
    const nodeDir = path.dirname(NODE_EXE);
    env.PATH = nodeDir + path.delimiter + (env.PATH || '');
    const child = spawn(NODE_EXE, [HEXO_BIN, cmd], { cwd: ROOT, env });
    let out = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { out += d.toString(); });
    child.on('error', (err) => resolve({ code: -1, output: String(err) }));
    child.on('close', (code) => resolve({ code, output: stripAnsi(out) }));
  });
}

// ---------- HTTP 服务 ----------

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => { chunks.push(c); });
    req.on('end', () => {
      try {
        const data = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(data || '{}'));
      } catch (e) {
        resolve({});
      }
    });
  });
}

const STATIC = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/app.js': { file: 'app.js', type: 'application/javascript; charset=utf-8' },
  '/style.css': { file: 'style.css', type: 'text/css; charset=utf-8' }
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  const p = url.pathname;
  const method = req.method;

  try {
    // 静态资源
    if (method === 'GET' && STATIC[p]) {
      const s = STATIC[p];
      const file = path.join(PUBLIC_DIR, s.file);
      if (fs.existsSync(file)) {
        res.writeHead(200, { 'Content-Type': s.type, 'Cache-Control': 'no-store' });
        res.end(fs.readFileSync(file));
      } else {
        sendJson(res, 404, { error: 'not found' });
      }
      return;
    }

    // 列表
    if (method === 'GET' && p === '/api/posts') {
      sendJson(res, 200, listPosts());
      return;
    }

    // 生成 / 部署
    if (method === 'POST' && (p === '/api/build' || p === '/api/deploy')) {
      const cmd = p === '/api/build' ? 'generate' : 'deploy';
      const result = await runHexo(cmd);
      sendJson(res, 200, result);
      return;
    }

    // 新建
    if (method === 'POST' && p === '/api/posts') {
      const post = await readBody(req);
      let slug = sanitizeSlug(post.slug);
      if (!slug) {
        const d = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        slug = `post-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
      }
      if (slugExists(slug)) {
        sendJson(res, 409, { error: `文件名 ${slug} 已存在，请换一个` });
        return;
      }
      writePost(slug, post);
      sendJson(res, 201, { slug, private: !!post.private });
      return;
    }

    // 上传本地 Markdown
    if (method === 'POST' && p === '/api/posts/upload') {
      const body = await readBody(req);
      const created = uploadPost(body);
      sendJson(res, 201, created);
      return;
    }

    // 单篇操作
    const m = p.match(/^\/api\/posts\/([^/]+)$/);
    if (m) {
      const slug = sanitizeSlug(m[1]);
      if (!slug || !resolvePostFile(slug)) {
        sendJson(res, 404, { error: '文章不存在' });
        return;
      }
      if (method === 'GET') {
        sendJson(res, 200, readPost(slug));
      } else if (method === 'PUT') {
        const post = await readBody(req);
        writePost(slug, post);
        sendJson(res, 200, { slug });
      } else if (method === 'DELETE') {
        deletePost(slug);
        sendJson(res, 200, { slug });
      } else {
        sendJson(res, 405, { error: 'method not allowed' });
      }
      return;
    }

    sendJson(res, 404, { error: 'not found' });
  } catch (e) {
    sendJson(res, 500, { error: e.message || String(e) });
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log('');
    console.log(`端口 ${PORT} 已被占用，管理面板可能已经在运行。`);
    console.log(`请直接访问 http://${HOST}:${PORT}，或先关闭占用该端口的程序后再启动。`);
  } else {
    console.log('服务启动失败：' + (err.message || err));
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`wenyangblog 管理面板已启动：http://${HOST}:${PORT}`);
  console.log('按 Ctrl+C 停止服务。');
});
