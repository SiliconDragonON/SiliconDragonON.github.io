'use strict';

let currentSlug = null;

const $ = (id) => document.getElementById(id);

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function toast(msg, isError) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast show' + (isError ? ' error' : '');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => { t.className = 'toast'; }, 2600);
}

async function api(method, url, body) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body !== undefined) opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function nowLocal() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function defaultSlug() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `post-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function splitList(s) {
  return String(s || '').split(/[,，]/).map((x) => x.trim()).filter(Boolean);
}

async function loadPosts() {
  const posts = await api('GET', '/api/posts');
  const list = $('post-list');
  list.innerHTML = '';
  posts.forEach((p) => {
    const li = document.createElement('li');
    li.className = 'post-item' + (p.slug === currentSlug ? ' active' : '');
    const cats = (p.categories || []).join(', ');
    li.innerHTML = `<div class="post-title">${escapeHtml(p.title)}</div>
      <div class="post-meta">${escapeHtml(p.date)}${cats ? ' · ' + escapeHtml(cats) : ''}</div>`;
    li.addEventListener('click', () => selectPost(p.slug));
    list.appendChild(li);
  });
}

async function selectPost(slug) {
  const p = await api('GET', `/api/posts/${slug}`);
  currentSlug = slug;
  $('f-slug').value = p.slug;
  $('f-slug').disabled = true;
  $('f-title').value = p.title;
  $('f-date').value = p.date;
  $('f-tags').value = (p.tags || []).join(', ');
  $('f-categories').value = (p.categories || []).join(', ');
  $('f-content').value = p.content;
  $('editor-empty').style.display = 'none';
  $('editor-form').style.display = 'block';
  $('btn-delete').style.display = 'inline-block';
  loadPosts();
}

function newPost() {
  currentSlug = null;
  $('f-slug').value = defaultSlug();
  $('f-slug').disabled = false;
  $('f-title').value = '';
  $('f-date').value = nowLocal();
  $('f-tags').value = '';
  $('f-categories').value = '博客';
  $('f-content').value = '';
  $('editor-empty').style.display = 'none';
  $('editor-form').style.display = 'block';
  $('btn-delete').style.display = 'none';
  loadPosts();
}

async function savePost(e) {
  e.preventDefault();
  const post = {
    title: $('f-title').value.trim(),
    date: $('f-date').value.trim(),
    tags: splitList($('f-tags').value),
    categories: splitList($('f-categories').value),
    content: $('f-content').value
  };
  const slug = $('f-slug').value.trim();
  try {
    if (currentSlug) {
      await api('PUT', `/api/posts/${currentSlug}`, post);
      toast('已保存');
    } else {
      const r = await api('POST', '/api/posts', Object.assign({}, post, { slug }));
      currentSlug = r.slug;
      $('f-slug').disabled = true;
      toast('已创建');
    }
    loadPosts();
  } catch (err) {
    toast(err.message, true);
  }
}

async function deletePost() {
  if (!currentSlug) return;
  const title = $('f-title').value;
  if (!confirm(`确定删除「${title}」吗？此操作不可撤销。`)) return;
  try {
    await api('DELETE', `/api/posts/${currentSlug}`);
    toast('已删除');
    currentSlug = null;
    $('editor-form').style.display = 'none';
    $('editor-empty').style.display = 'block';
    loadPosts();
  } catch (err) {
    toast(err.message, true);
  }
}

function showConsole(text) {
  $('console').style.display = 'block';
  $('console-output').textContent = text;
}

async function runCommand(cmd) {
  const label = cmd === 'build' ? '生成站点' : '部署发布';
  showConsole(`正在${label}，请稍候…\n`);
  const btn = cmd === 'build' ? $('btn-build') : $('btn-deploy');
  btn.disabled = true;
  try {
    const res = await fetch(`/api/${cmd}`, { method: 'POST' });
    const data = await res.json();
    $('console-output').textContent = data.output || '(无输出)';
    const ok = data.code === 0;
    toast(ok ? `${label}完成` : `${label}失败（退出码 ${data.code}）`, !ok);
  } catch (err) {
    $('console-output').textContent = String(err);
    toast('请求失败', true);
  } finally {
    btn.disabled = false;
  }
}

$('btn-new').addEventListener('click', newPost);
$('editor-form').addEventListener('submit', savePost);
$('btn-delete').addEventListener('click', deletePost);
$('btn-build').addEventListener('click', () => runCommand('build'));
$('btn-deploy').addEventListener('click', () => runCommand('deploy'));
$('btn-close-console').addEventListener('click', () => { $('console').style.display = 'none'; });

loadPosts().catch((e) => toast('加载文章失败：' + e.message, true));
