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

// 关键词 → 标签 映射，用于「自动标签」根据标题和正文识别
const TAG_KEYWORDS = [
  { tag: '单片机', kw: ['单片机', '51单片机', '8051', 'stc89c52', 'stc', 'c51', 'gpio', '中断', '定时器', '串口', 'uart', 'i2c', 'spi', 'keil', '普中', '开发板'] },
  { tag: 'Arduino', kw: ['arduino', 'uno', 'nano', 'mega', 'esp32', 'esp8266'] },
  { tag: 'C', kw: ['c语言', 'c 语言', 'c51'] },
  { tag: '嵌入式', kw: ['嵌入式', 'embedded', 'rtos', '实时操作系统', '操作系统'] },
  { tag: '传感器', kw: ['传感器', 'sensor', 'ds18b20', '温度传感器', '超声波', '陀螺仪', '红外传感器'] },
  { tag: '电机', kw: ['电机', '直流电机', '步进电机', '舵机', 'servo', 'pwm', '脉冲宽度调制'] },
  { tag: 'Hexo', kw: ['hexo', 'butterfly', 'github pages', '建站', '博客搭建'] },
  { tag: 'Python', kw: ['python'] },
  { tag: '笔记', kw: ['笔记', '学习', '教程', '总结', '实验'] }
];

function autoTag() {
  const text = ($('f-title').value + '\n' + $('f-content').value).toLowerCase();
  const current = splitList($('f-tags').value);
  const found = new Set(current);
  TAG_KEYWORDS.forEach(({ tag, kw }) => {
    if (kw.some((k) => text.includes(k))) found.add(tag);
  });
  $('f-tags').value = Array.from(found).join(', ');
  toast('已自动识别标签');
}

async function loadPosts() {
  const posts = await api('GET', '/api/posts');
  const list = $('post-list');
  list.innerHTML = '';
  const tagSet = new Set();
  posts.forEach((p) => (p.tags || []).forEach((t) => tagSet.add(t)));
  $('tags-list').innerHTML = Array.from(tagSet)
    .map((t) => `<option value="${escapeHtml(t)}">`)
    .join('');
  posts.forEach((p) => {
    const li = document.createElement('li');
    li.className = 'post-item'
      + (p.slug === currentSlug ? ' active' : '')
      + (p.private ? ' is-private' : '');
    const cats = (p.categories || []).join(', ');
    const badge = p.private ? '<span class="badge-private">🔒 私密</span>' : '';
    li.innerHTML = `<div class="post-title">${badge}${escapeHtml(p.title)}</div>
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
  $('f-private').checked = !!p.private;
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
  $('f-private').checked = false;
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
    content: $('f-content').value,
    private: $('f-private').checked
  };
  const slug = $('f-slug').value.trim();
  try {
    if (currentSlug) {
      await api('PUT', `/api/posts/${currentSlug}`, post);
      toast(post.private ? '已保存（私密）' : '已保存');
    } else {
      const r = await api('POST', '/api/posts', Object.assign({}, post, { slug }));
      currentSlug = r.slug;
      $('f-slug').disabled = true;
      toast(post.private ? '已创建（私密）' : '已创建');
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

function onUpload() {
  const input = $('file-input');
  const file = input.files && input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const r = await api('POST', '/api/posts/upload', { filename: file.name, content: reader.result });
      toast('已上传：' + r.title);
      currentSlug = r.slug;
      loadPosts();
      selectPost(r.slug);
    } catch (err) {
      toast('上传失败：' + err.message, true);
    }
    input.value = '';
  };
  reader.readAsText(file, 'utf-8');
}

$('btn-new').addEventListener('click', newPost);
$('editor-form').addEventListener('submit', savePost);
$('btn-delete').addEventListener('click', deletePost);
$('btn-build').addEventListener('click', () => runCommand('build'));
$('btn-deploy').addEventListener('click', () => runCommand('deploy'));
$('btn-close-console').addEventListener('click', () => { $('console').style.display = 'none'; });
$('btn-autotag').addEventListener('click', autoTag);
$('btn-upload').addEventListener('click', () => $('file-input').click());
$('file-input').addEventListener('change', onUpload);

loadPosts().catch((e) => toast('加载文章失败：' + e.message, true));
