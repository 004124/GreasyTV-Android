'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LS = {
  get(k, d) { try { const v = localStorage.getItem('greasy_' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('greasy_' + k, JSON.stringify(v)); } catch (e) {} }
};
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 1800); }

function apiGet(url, headers) {
  headers = headers || {'User-Agent': 'okhttp/3.12.0'};
  try {
    if (window.Android && Android.httpGet) {
      const r = Android.httpGet(url, JSON.stringify(headers));
      if (r && r.length) return r;
    }
  } catch (e) {}
  return '';
}
async function apiGetAsync(url, headers) {
  // 优先原生桥，绕开 WebView file:// CORS；WebView 不能返回 Promise，因此走同步桥
  return apiGet(url, headers);
}
function parseJSONLoose(t) {
  if (!t) return null;
  try { return JSON.parse(t); } catch (e) {}
  try { return JSON.parse(t.replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":').replace(/'/g, '"')); } catch (e) {}
  return null;
}

const DEFAULT_SOURCES = [
  {key: 'ffzy', name: '非凡资源', api: 'https://api.ffzyapi.com/api.php/provide/vod/'},
  {key: '360zy', name: '360资源', api: 'https://www.360zy.com/api.php/provide/vod/'}
];
let state = {
  tab: 'home', sourceKey: LS.get('source', 'ffzy'), category: '', page: 1, items: [], loading: false, hasMore: true,
  liveChannels: [], liveGroups: {}, liveLoaded: false,
  track: null, playing: false, playlist: [], lyics: [], lyricIdx: 0, compact: false,
  overlayStack: []
};
let sources = LS.get('sources', DEFAULT_SOURCES);
if (!Array.isArray(sources) || !sources.length) sources = DEFAULT_SOURCES.slice();
let favorites = LS.get('favorites', []);
let history = LS.get('history', []);
let musicHistory = LS.get('musicHistory', []);

function currentSource() { return sources.find(s => s.key === state.sourceKey) || sources[0]; }
function setSources(s) { sources = s; LS.set('sources', sources); }

// ---------- 底部 Dock / 页面栈 ----------
function updateDock() {
  const hidden = state.overlayStack.length > 0;
  $('#dock').classList.toggle('hidden', hidden);
  renderMini();
}
function openOverlay(id, html) {
  const el = $(id);
  if (html != null) el.innerHTML = html;
  el.classList.add('show');
  state.overlayStack = state.overlayStack.filter(x => x !== id).concat(id);
  updateDock();
}
function closeOverlay(id) {
  if (!id) id = state.overlayStack[state.overlayStack.length - 1];
  if (!id) return false;
  const el = $(id);
  if (el) el.classList.remove('show');
  state.overlayStack = state.overlayStack.filter(x => x !== id);
  if (id === '#music-player') { /* 保留正在播放的 mini */ }
  updateDock();
  return true;
}
window.greasyBack = function () {
  if (state.overlayStack.length) { closeOverlay(); return true; }
  if (state.tab !== 'home') { switchTab('home'); return true; }
  return false;
};

// ---------- 启动 ----------
setTimeout(() => $('#splash').classList.add('gone'), 1650);
document.querySelectorAll('.tab').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
$('#dockBar').addEventListener('click', e => {
  if (e.target.closest('#circleMini')) openMusicPlayer();
});
function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  $('#page-' + tab).classList.add('active');
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  if (tab === 'home') renderHome();
  if (tab === 'live') renderLive();
  if (tab === 'settings') renderSettings();
  updateDock();
}
function init() {
  renderHome();
  renderSettings();
  renderLive();
}

// ---------- 首页 ----------
async function loadCategories() {
  const src = currentSource();
  if (!src) return [];
  const t = apiGet(src.api + '?ac=list');
  const j = parseJSONLoose(t);
  return (j && j.class) ? j.class : [];
}
async function loadHome(reset) {
  if (state.loading) return;
  if (reset) { state.page = 1; state.items = []; state.hasMore = true; }
  const src = currentSource();
  if (!src) return;
  state.loading = true;
  const pg = state.page;
  const url = src.api + '?ac=detail&pg=' + pg + (state.category ? '&t=' + encodeURIComponent(state.category) : '');
  const j = parseJSONLoose(apiGet(url));
  const list = (j && j.list) || [];
  if (pg === 1) state.items = list; else state.items = state.items.concat(list);
  state.hasMore = list.length >= 15;
  if (list.length) state.page = pg + 1;
  state.loading = false;
  renderHomeResults();
}
async function renderHome() {
  const src = currentSource();
  const el = $('#page-home');
  if (!el._built) {
    el._built = true;
    el.innerHTML = `
      <div class="topbar"><div class="brand"><img src="logo.png"><span>Greasy TV</span></div>
        <button class="icon-btn" id="homeSearchBtn">⌕</button></div>
      <div class="chip-row" id="sourceChips"></div>
      <div class="chip-row" id="catChips"></div>
      <div class="grid" id="homeGrid"></div>
      <div id="homeFooter" style="text-align:center;padding:18px 0 8px"></div>`;
    $('#homeSearchBtn').onclick = openSearch;
    el.addEventListener('scroll', () => {
      if (state.tab !== 'home') return;
      const compact = el.scrollTop > 8;
      if (compact !== state.compact) { state.compact = compact; renderMini(); }
    });
    const cats = await loadCategories();
    state.categories = cats;
    renderSourceChips();
    renderCatChips();
    loadHome(true);
  } else {
    el.scrollTop = el.scrollTop;
  }
}
function renderSourceChips() {
  const box = $('#sourceChips'); if (!box) return;
  box.innerHTML = sources.map(s => `<button class="chip ${s.key === state.sourceKey ? 'active' : ''}" data-key="${esc(s.key)}">${esc(s.name)}</button>`).join('');
  box.querySelectorAll('.chip').forEach(b => b.onclick = () => {
    state.sourceKey = b.dataset.key; LS.set('source', state.sourceKey); state.category = '';
    renderSourceChips(); loadCategories().then(c => { state.categories = c; renderCatChips(); loadHome(true); });
  });
}
function renderCatChips() {
  const box = $('#catChips'); if (!box) return;
  const cats = state.categories || [];
  box.innerHTML = `<button class="chip ${!state.category ? 'active' : ''}" data-t="">全部</button>` +
    cats.map(c => `<button class="chip ${state.category === c.type_name ? 'active' : ''}" data-t="${esc(c.type_name)}">${esc(c.type_name)}</button>`).join('');
  box.querySelectorAll('.chip').forEach(b => b.onclick = () => { state.category = b.dataset.t; renderCatChips(); loadHome(true); });
}
function cardHtml(item) {
  const pic = item.vod_pic || item.pic || '';
  return `<div class="card" data-id="${esc(item.vod_id || item.id)}">
    ${pic ? `<img class="poster" loading="lazy" src="${esc(pic)}" onerror="this.style.opacity=.35">` : `<div class="poster"></div>`}
    <div class="title">${esc(item.vod_name || item.name)}</div>
    <div class="sub">${esc(item.type_name || item.vod_remarks || item.remark || '')}</div></div>`;
}
function renderHomeResults() {
  const grid = $('#homeGrid'); if (!grid) return;
  if (!state.items.length) {
    grid.innerHTML = '';
    $('#homeFooter').innerHTML = state.loading ? '加载中…' : '<div class="empty"><b>暂无内容</b>请在设置 → 订阅管理中添加可用的 TVBox 源</div>';
    return;
  }
  grid.innerHTML = state.items.map(cardHtml).join('');
  grid.querySelectorAll('.card').forEach(c => c.onclick = () => openDetail(currentSource(), c.dataset.id));
  $('#homeFooter').innerHTML = state.hasMore ? `<button class="small-btn" id="loadMore">加载更多</button>` : '<span style="font-size:11px;color:var(--muted)">已加载全部</span>';
  const lm = $('#loadMore'); if (lm) lm.onclick = () => loadHome(false);
}

// ---------- 搜索 ----------
function openSearch() {
  openOverlay('#search-page', `
    <div class="ov-head"><button class="icon-btn" onclick="closeOverlay('#search-page')">‹</button><div class="title">聚合搜索</div></div>
    <div style="padding:0 14px">
      <div class="searchbox"><span>⌕</span><input id="searchInput" placeholder="搜索影视名称（聚合全部源）"><button class="small-btn" id="searchGo">搜索</button></div>
      <div id="searchResults"></div>
    </div>`);
  const inp = $('#searchInput'); inp.focus();
  $('#searchGo').onclick = () => doSearch(inp.value.trim());
  inp.onkeydown = e => { if (e.key === 'Enter') doSearch(inp.value.trim()); };
}
async function doSearch(kw) {
  if (!kw) return;
  const box = $('#searchResults'); box.innerHTML = '<div class="empty">正在聚合搜索…</div>';
  let html = '';
  for (const src of sources) {
    const j = parseJSONLoose(apiGet(src.api + '?ac=detail&wd=' + encodeURIComponent(kw)));
    const list = (j && j.list) || [];
    if (!list.length) continue;
    html += `<div class="section-title"><span>${esc(src.name)}</span><small style="color:var(--muted);font-weight:500">${list.length} 个结果</small></div>
      <div class="grid">${list.slice(0, 30).map(cardHtml).join('')}</div>`;
  }
  box.innerHTML = html || '<div class="empty"><b>没有找到结果</b>换个关键词或添加更多订阅源试试</div>';
  box.querySelectorAll('.card').forEach(c => c.onclick = () => {
    // 找到所属源卡片
    let parent = c.parentElement; let name = '';
    while (parent && parent !== box) {
      const prev = parent.previousElementSibling;
      if (prev && prev.classList.contains('section-title')) { name = prev.querySelector('span').textContent; break; }
      parent = parent.parentElement;
    }
    const src = sources.find(s => s.name === name) || currentSource();
    openDetail(src, c.dataset.id);
  });
}

// ---------- 详情 ----------
function addHistory(item, ep, progress) {
  history = history.filter(h => h.id === String(item.id));
  history.unshift({id: String(item.id), name: item.name, pic: item.pic, sourceKey: item.sourceKey, ep: ep || '', progress: progress || 0, time: Date.now()});
  if (history.length > 200) history.length = 200;
  LS.set('history', history);
}
function isFav(id) { return favorites.some(f => String(f.id) === String(id)); }
function toggleFav(item) {
  if (isFav(item.id)) { favorites = favorites.filter(f => String(f.id) !== String(item.id)); toast('已取消收藏'); }
  else { favorites.unshift(item); toast('已收藏'); }
  LS.set('favorites', favorites);
}
async function openDetail(src, id, fromList) {
  openOverlay('#detail', `<div class="ov-head"><button class="icon-btn" onclick="closeOverlay('#detail')">‹</button><div class="title">加载中…</div></div><div class="empty">正在加载详情…</div>`);
  const j = parseJSONLoose(apiGet(src.api + '?ac=detail&ids=' + encodeURIComponent(id)));
  const d = j && j.list && j.list[0];
  if (!d) { $('#detail').innerHTML = `<div class="ov-head"><button class="icon-btn" onclick="closeOverlay('#detail')">‹</button><div class="title">详情</div></div><div class="empty"><b>加载失败</b>请返回重试</div>`; return; }
  const item = {id: String(d.vod_id), name: d.vod_name || '', pic: d.vod_pic || '', sourceKey: src.key, remark: d.vod_remarks || '', year: d.vod_year || '', area: d.vod_area || '', type: d.type_name || ''};
  const playStr = d.vod_play_url || '';
  const groups = playStr.split('$$$').filter(Boolean);
  const eps = [];
  groups.forEach((g, gi) => {
    (g.split('#').filter(Boolean)).forEach(part => {
      const i = part.indexOf('$');
      if (i < 0) return;
      eps.push({name: part.slice(0, i) || ('线路' + (gi + 1)), url: part.slice(i + 1), group: gi});
    });
  });
  if (!eps.length && d.vod_play_url) eps.push({name: '播放', url: d.vod_play_url});
  item.eps = eps;
  const fav = isFav(item.id);
  $('#detail').innerHTML = `
    <div class="ov-head"><button class="icon-btn" onclick="closeOverlay('#detail')">‹</button><div class="title">${esc(item.name)}</div></div>
    <div class="detail-hero"><img src="${esc(item.pic)}" onerror="this.style.display='none'"></div>
    <div class="detail-main">
      <img class="poster" src="${esc(item.pic)}" onerror="this.style.opacity=.25">
      <div><h1>${esc(item.name)}</h1><div class="meta">${esc([item.year, item.area, item.type, d.vod_remarks].filter(Boolean).join(' · '))}<br>${esc(src.name)}</div></div>
    </div>
    <div class="btn-row">
      <button class="btn" id="playFirst">▶ 立即播放</button>
      <button class="btn ghost" id="favBtn">${fav ? '♥ 已收藏' : '♡ 收藏'}</button>
    </div>
    <div class="desc">${esc((d.vod_content || d.vod_blurb || '暂无简介').replace(/<[^>]+>/g, ''))}</div>
    <div class="section-title" style="padding:0 16px">选集 <small style="color:var(--muted);font-weight:500">${eps.length} 集</small></div>
    <div class="ep-grid" id="epGrid">${eps.map((e, i) => `<button class="ep" data-i="${i}">${esc(e.name)}</button>`).join('') || '<div class="empty">暂无播放地址</div>'}</div>`;
  const playEp = (i) => {
    const e = eps[i]; if (!e) return;
    addHistory(item, e.name, 0);
    const headers = {'User-Agent': 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36'};
    try { headers['Referer'] = new URL(src.api).origin + '/'; } catch (err) {}
    if (window.Android && Android.playVideo) Android.playVideo(e.url, item.name + ' · ' + e.name, JSON.stringify(headers));
    else window.open(e.url, '_blank');
  };
  const pf = $('#playFirst'); if (pf) pf.onclick = () => playEp(0);
  $('#favBtn').onclick = () => { toggleFav(item); $('#favBtn').textContent = isFav(item.id) ? '♥ 已收藏' : '♡ 收藏'; };
  $('#epGrid').querySelectorAll('.ep').forEach(b => b.onclick = () => playEp(+b.dataset.i));
}

// ---------- 直播 ----------
function renderLive() {
  const el = $('#page-live');
  if (el._built) return;
  el._built = true;
  el.innerHTML = `<div class="topbar"><div class="brand"><span style="font-size:22px">直播</span></div><button class="icon-btn" id="refreshLive">↻</button></div><div id="liveBody"><div class="empty">正在加载直播源…</div></div>`;
  $('#refreshLive').onclick = () => { state.liveLoaded = false; loadLive(true); };
  loadLive(true);
}
function loadLive(force) {
  if (state.liveLoaded && !force) return;
  const body = $('#liveBody'); if (!body) return;
  body.innerHTML = '<div class="empty">正在加载直播源…</div>';
  const text = apiGet('https://iptv-org.github.io/iptv/languages/zho.m3u');
  if (!text) { body.innerHTML = '<div class="empty"><b>直播源加载失败</b>请检查网络后重试</div>'; return; }
  const channels = [];
  let info = '';
  text.split(/\r?\n/).forEach(line => {
    line = line.trim();
    if (line.startsWith('#EXTINF')) { info = line; return; }
    if (!line || line.startsWith('#')) return;
    const nameM = info.match(/,(.*)$/);
    const groupM = info.match(/group-title="([^"]*)"/);
    const logoM = info.match(/tvg-logo="([^"]*)"/);
    channels.push({name: (nameM ? nameM[1] : '频道').trim(), group: (groupM ? groupM[1] : '其他').trim() || '其他', logo: logoM ? logoM[1] : '', url: line});
    info = '';
  });
  channels.sort((a, b) => a.group.localeCompare(b.group));
  const groups = {};
  channels.forEach(c => { (groups[c.group] = groups[c.group] || []).push(c); });
  state.liveChannels = channels; state.liveGroups = groups; state.liveLoaded = true;
  if (!channels.length) { body.innerHTML = '<div class="empty"><b>暂无直播频道</b></div>'; return; }
  body.innerHTML = Object.keys(groups).slice(0, 40).map(g => `<div class="live-group">${esc(g)} · ${groups[g].length}</div><div class="live-grid">` +
    groups[g].slice(0, 40).map((c, i) => `<div class="live-item" data-g="${esc(g)}" data-i="${i}"><span style="color:var(--txt);font-size:13px">${esc(c.name)}</span><span>LIVE</span></div>`).join('') + '</div>').join('');
  body.querySelectorAll('.live-item').forEach(el => el.onclick = () => {
    const c = groups[el.dataset.g][+el.dataset.i];
    if (window.Android && Android.playVideo) Android.playVideo(c.url, c.name, '{}');
    else window.open(c.url, '_blank');
  });
}

// ---------- 设置 ----------
function renderSettings() {
  const el = $('#page-settings');
  if (el._built) return;
  el._built = true;
  el.innerHTML = `
    <div class="topbar"><div class="brand"><span style="font-size:22px">设置</span></div></div>
    <div class="profile"><img src="logo.png"><div><b>Greasy TV</b><small>与 iOS 版功能保持一致的 TVBox / 音乐客户端</small></div></div>
    <div class="list-card">
      <div class="row" id="rowHistory"><div class="ico">◷</div><div class="txt"><b>播放历史</b><small id="historyCount">暂无记录</small></div><div class="arrow">›</div></div>
      <div class="row" id="rowFav"><div class="ico" style="background:rgba(255,55,95,.16);color:var(--pink)">♡</div><div class="txt"><b>收藏记录</b><small id="favCount">暂无收藏</small></div><div class="arrow">›</div></div>
      <div class="row" id="rowSubs"><div class="ico">☰</div><div class="txt"><b>订阅管理</b><small>${sources.length} 个 TVBox 源</small></div><div class="arrow">›</div></div>
      <div class="row" id="rowMusic"><div class="ico" style="background:rgba(120,255,190,.14);color:#5df2b0">♫</div><div class="txt"><b>酷我音乐</b><small>搜索歌曲、歌词、后台风格播放</small></div><div class="arrow">›</div></div>
    </div>
    <div class="list-card">
      <div class="row" id="rowTheme"><div class="ico">◐</div><div class="txt"><b>外观</b><small id="themeLabel">深色</small></div><div class="arrow">›</div></div>
      <div class="row" id="rowLegal"><div class="ico">§</div><div class="txt"><b>用户协议与隐私政策</b><small>版本 v1.1 · 2026-12-18</small></div><div class="arrow">›</div></div>
    </div>
    <div style="text-align:center;color:var(--muted);font-size:11px;padding:18px 0 10px">Greasy TV 1.4.2 · Android</div>`;
  $('#rowHistory').onclick = openHistoryList;
  $('#rowFav').onclick = openFavList;
  $('#rowSubs').onclick = openSubs;
  $('#rowMusic').onclick = openMusicList;
  $('#rowLegal').onclick = openLegal;
  $('#rowTheme').onclick = () => {
    document.body.classList.toggle('light');
    LS.set('light', document.body.classList.contains('light'));
    $('#themeLabel').textContent = document.body.classList.contains('light') ? '浅色' : '深色';
  };
  if (LS.get('light', false)) { document.body.classList.add('light'); $('#themeLabel').textContent = '浅色'; }
  updateSettingsCounts();
}
function updateSettingsCounts() {
  const hc = $('#historyCount'), fc = $('#favCount');
  if (hc) hc.textContent = history.length ? history.length + ' 条记录' : '暂无记录';
  if (fc) fc.textContent = favorites.length ? favorites.length + ' 部收藏' : '暂无收藏';
}

function openHistoryList() {
  openOverlay('#list-page', `<div class="ov-head"><button class="icon-btn" onclick="closeOverlay('#list-page')">‹</button><div class="title">播放历史</div><button class="small-btn" id="clearHist">清空</button></div><div style="padding:0 14px" id="listBody"></div>`);
  $('#clearHist').onclick = () => { history = []; LS.set('history', history); renderListPage('history'); updateSettingsCounts(); toast('播放历史已清空'); };
  renderListPage('history');
}
function openFavList() {
  openOverlay('#list-page', `<div class="ov-head"><button class="icon-btn" onclick="closeOverlay('#list-page')">‹</button><div class="title">收藏记录</div></div><div style="padding:0 14px" id="listBody"></div>`);
  renderListPage('fav');
}
function renderListPage(type) {
  const box = $('#listBody'); if (!box) return;
  const arr = type === 'history' ? history : favorites;
  if (!arr.length) { box.innerHTML = `<div class="empty"><b>${type === 'history' ? '还没有播放记录' : '还没有收藏'}</b>${type === 'history' ? '看过的影片会记录在这里' : '在影片详情页点收藏即可加入'}</div>`; return; }
  box.innerHTML = `<div class="grid">${arr.map(it => cardHtml({vod_id: it.id, vod_name: it.name, vod_pic: it.pic, type_name: (it.ep || it.type || '')})).join('')}</div>`;
  box.querySelectorAll('.card').forEach((c, idx) => c.onclick = () => {
    const it = arr[idx];
    const src = sources.find(s => s.key === it.sourceKey) || currentSource();
    openDetail(src, it.id);
  });
}

// ---------- 订阅管理 ----------
function openSubs() {
  openOverlay('#sub-page', `<div class="ov-head"><button class="icon-btn" onclick="closeOverlay('#sub-page')">‹</button><div class="title">订阅管理</div></div>
    <div style="padding:0 14px">
      <input class="input" id="subName" placeholder="源名称，例如 非凡资源">
      <input class="input" id="subApi" placeholder="TVBox CMS 接口地址（https://.../api.php/provide/vod/）">
      <button class="btn" id="addSub" style="margin-bottom:12px">添加订阅源</button>
      <div id="subList"></div>
    </div>`);
  $('#addSub').onclick = () => {
    const name = $('#subName').value.trim(), api = $('#subApi').value.trim();
    if (!name || !api) { toast('请填写名称和接口地址'); return; }
    sources.push({key: 'u' + Date.now(), name, api});
    setSources(sources); $('#subName').value = ''; $('#subApi').value = ''; renderSubs(); renderSourceChips(); renderSettingsBuilt();
    toast('已添加订阅源');
  };
  renderSubs();
}
function renderSettingsBuilt() { const el = $('#page-settings'); if (el) el._built = false; renderSettings(); }
function renderSubs() {
  const box = $('#subList'); if (!box) return;
  box.innerHTML = `<div class="list-card">${sources.map((s, i) => `<div class="subcard"><b>${esc(s.name)}</b><small>${esc(s.api)}</small>
    <div class="actions"><button class="small-btn" data-use="${i}">使用此源</button><button class="small-btn danger" data-del="${i}">删除</button></div></div>`).join('')}</div>`;
  box.querySelectorAll('[data-use]').forEach(b => b.onclick = () => {
    const s = sources[+b.dataset.use]; state.sourceKey = s.key; LS.set('source', s.key); state.category = '';
    closeOverlay('#sub-page'); switchTab('home');
    loadCategories().then(c => { state.categories = c; renderSourceChips(); renderCatChips(); loadHome(true); });
  });
  box.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    if (sources.length <= 1) { toast('至少保留一个源'); return; }
    sources.splice(+b.dataset.del, 1); setSources(sources); renderSubs(); updateSettingsCounts(); renderSettingsBuilt();
  });
}

// ---------- 用户协议 / 隐私政策 ----------
function openLegal() {
  openOverlay('#legal-page', `<div class="ov-head"><button class="icon-btn" onclick="closeOverlay('#legal-page')">‹</button><div class="title">用户协议与隐私政策</div></div>
    <div class="legal">
      <h3>用户协议</h3>
      <p>Greasy TV 是一款第三方影视 / 动漫 / 直播 / 音乐聚合客户端，提供分类浏览、搜索、收藏、播放历史、在线播放、直播与音乐播放等功能。本应用不存储、不制作、不分发任何视频或音频内容，所有影片信息、播放地址与音乐数据均来自第三方公开接口或你自行添加的订阅源，本应用仅作信息展示与播放工具。</p>
      <p>本应用仅供个人学习、研究与交流使用。你承诺不将本应用用于任何商业用途、批量抓取、传播违法或侵权内容。因使用本应用产生的全部责任由使用者自行承担。</p>
      <h3>隐私政策</h3>
      <p>本应用不收集、不上传你的姓名、手机号、邮箱、定位、通讯录等任何个人信息；不包含广告 SDK、统计 SDK，不进行行为追踪。</p>
      <p>收藏记录、播放历史（含观看进度与音乐播放记录）、搜索历史、外观设置、订阅配置与协议同意状态仅保存在你设备本机的应用沙盒中，卸载应用即全部清除，不会上传到任何服务器。</p>
      <p>浏览、搜索、播放、直播、听歌及查看封面时，会向第三方接口、你自行添加的 TVBox / 直播订阅源及第三方媒体 CDN 发送请求，请求中可能包含搜索关键词、影片编号、集数、歌曲编号、播放令牌与必要的请求头。</p>
      <p>本应用不申请相机、麦克风、定位、通讯录权限。</p>
      <p style="margin-top:16px;font-size:11px">条款版本 v1.1 · 更新日期 2026-12-18</p>
    </div>`);
}

// ---------- 音乐 ----------
function openMusicList() {
  openOverlay('#music-list', `<div class="ov-head"><button class="icon-btn" onclick="closeOverlay('#music-list')">‹</button><div class="title">酷我音乐</div></div>
    <div style="padding:0 14px">
      <div class="searchbox"><span>♫</span><input id="musicKw" placeholder="搜索歌曲、歌手"><button class="small-btn" id="musicGo">搜索</button></div>
      <div id="musicResults"></div>
    </div>`);
  $('#musicGo').onclick = () => searchMusic($('#musicKw').value.trim());
  $('#musicKw').onkeydown = e => { if (e.key === 'Enter') searchMusic($('#musicKw').value.trim()); };
}
function parseKuwoList(text) {
  // 酷我搜索返回的 JSON 字段名常为单引号/无引号，使用正则提取 abslist 项
  const out = [];
  const re = /\{[^{}]*?(?:MUSICRID|musicrid)[^{}]*?SONGNAME[^{}]*?\}/g;
  const chunks = text.split('},{');
  chunks.forEach(ch => {
    const name = (ch.match(/['"]?SONGNAME['"]?\s*:\s*['"]([^'"]+)['"]/) || [])[1];
    const ridRaw = (ch.match(/['"]?(?:MUSICRID|musicrid)['"]?\s*:\s*['"]([^'"]+)['"]/) || [])[1];
    const artist = (ch.match(/['"]?ARTIST['"]?\s*:\s*['"]([^'"]*)['"]/) || [])[1] || '';
    if (name && ridRaw) {
      const rid = ridRaw.replace(/^MUSIC_/, '');
      out.push({id: rid, name: name.replace(/&amp;/g, '&'), artist: artist.replace(/&amp;/g, '&'), pic: 'https://artistpicserver.kuwo.cn/pic.web?type=rid_pic&pictype=url&size=500&rid=' + rid});
    }
  });
  return out;
}
function searchMusic(kw) {
  if (!kw) return;
  const box = $('#musicResults'); box.innerHTML = '<div class="empty">正在搜索歌曲…</div>';
  const url = 'https://search.kuwo.cn/r.s?client=kt&pn=1&rn=30&all=' + encodeURIComponent(kw) + '&vipver=1&ft=music&encoding=utf8&rformat=json&mobi=1';
  const text = apiGet(url, {'User-Agent': 'Mozilla/5.0'});
  const list = parseKuwoList(text);
  if (!list.length) { box.innerHTML = '<div class="empty"><b>没有找到歌曲</b>换首歌试试</div>'; return; }
  state.musicResults = list;
  box.innerHTML = `<div class="list-card">${list.map((s, i) => `<div class="row" data-mi="${i}"><div class="ico">♫</div><div class="txt"><b>${esc(s.name)}</b><small>${esc(s.artist)}</small></div><div class="arrow">▶</div></div>`).join('')}</div>`;
  box.querySelectorAll('[data-mi]').forEach(el => el.onclick = () => playMusic(+el.dataset.mi));
}
function getKuwoUrl(rid) {
  const url = 'https://nmobi.kuwo.cn/mobi.s?f=web&user=0&source=kwplayer_ar_4.4.2.7_B_nuoweida_vh.apk&type=convert_url_with_sign&rid=MUSIC_' + rid + '&bitrate=128kmp3&format=mp3';
  const j = parseJSONLoose(apiGet(url, {'User-Agent': 'Mozilla/5.0'}));
  return (j && j.data && j.data.url) || '';
}
function getLyrics(rid) {
  const url = 'https://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId=' + rid + '&httpsStatus=1';
  const j = parseJSONLoose(apiGet(url, {'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', 'Referer': 'https://www.kuwo.cn/'}));
  const rows = (j && j.data && j.data.lrclist) || [];
  return rows.map(r => ({time: parseFloat(r.time) || 0, text: r.lineLyric || ''})).filter(x => x.text);
}
let audio = null;
function playMusic(index) {
  const list = state.musicResults || [];
  const song = list[index]; if (!song) return;
  state.playlist = list; state.track = song;
  const url = getKuwoUrl(song.id);
  if (!url) { toast('获取播放地址失败'); return; }
  state.lyrics = getLyrics(song.id);
  if (!audio) {
    audio = new Audio();
    audio.preload = 'auto';
    audio.addEventListener('timeupdate', () => { updateMusicProgress(); });
    audio.addEventListener('ended', () => nextMusic());
    audio.addEventListener('pause', () => { state.playing = false; renderMini(); renderMusicPlayer(); });
    audio.addEventListener('play', () => { state.playing = true; renderMini(); renderMusicPlayer(); });
  }
  audio.src = url; audio.play().catch(() => {});
  state.playing = true;
  musicHistory = musicHistory.filter(x => x.id !== song.id); musicHistory.unshift(song); if (musicHistory.length > 100) musicHistory.length = 100; LS.set('musicHistory', musicHistory);
  renderMini(); openMusicPlayer();
}
function toggleMusic() { if (!audio) return; if (audio.paused) audio.play(); else audio.pause(); }
function nextMusic() { if (!state.track || !state.playlist.length) return; let i = state.playlist.findIndex(x => x.id === state.track.id); i = (i + 1) % state.playlist.length; playMusic(i); }
function prevMusic() { if (!state.track || !state.playlist.length) return; let i = state.playlist.findIndex(x => x.id === state.track.id); i = (i - 1 + state.playlist.length) % state.playlist.length; playMusic(i); }
function fmtTime(sec) { sec = Math.max(0, sec || 0); const m = Math.floor(sec / 60), s = Math.floor(sec % 60); return m + ':' + (s < 10 ? '0' : '') + s; }
function renderMini() {
  const wrap = $('#miniWrap'), circle = $('#circleMini');
  if (!wrap || !circle) return;
  if (!state.track) { wrap.innerHTML = ''; circle.style.display = 'none'; return; }
  const t = state.track;
  circle.style.display = 'block';
  circle.innerHTML = `<img src="${esc(t.pic)}" onerror="this.style.opacity=.25">`;
  if (state.compact && state.tab === 'home' && state.overlayStack.length === 0) { wrap.innerHTML = ''; return; }
  wrap.innerHTML = `<div class="mini"><img src="${esc(t.pic)}" onerror="this.style.opacity=.25"><div class="info" onclick="openMusicPlayer()"><div class="t">${esc(t.name)}</div><div class="a">${esc(t.artist)}</div></div><button onclick="prevMusic()">⏮</button><button onclick="toggleMusic()">${state.playing ? '⏸' : '▶'}</button><button onclick="nextMusic()">⏭</button></div>`;
}
function openMusicPlayer() {
  if (!state.track) { openMusicList(); return; }
  const el = $('#music-player');
  el.classList.add('show');
  state.overlayStack = state.overlayStack.filter(x => x !== '#music-player').concat('#music-player');
  updateDock();
  renderMusicPlayer();
}
function renderMusicPlayer() {
  const el = $('#music-player'); if (!el || !el.classList.contains('show') || !state.track) return;
  const t = state.track;
  if (el._trackId !== t.id) {
    el._trackId = t.id;
    el.innerHTML = `<div class="music-bg" style="background-image:url('${esc(t.pic)}')"></div>
      <div class="music-wrap">
        <button class="music-close" onclick="closeOverlay('#music-player')">‹</button>
        <img class="music-cover" src="${esc(t.pic)}" onerror="this.style.opacity=.25">
        <div class="music-title">${esc(t.name)}</div><div class="music-artist">${esc(t.artist)}</div>
        <div class="lyrics" id="lyricsBox"></div>
        <div class="progress-row"><span id="curTime">0:00</span><div class="progress-bar" id="pbar"><i style="width:0%"></i></div><span id="durTime">0:00</span></div>
        <div class="music-controls"><button onclick="prevMusic()">⏮</button><button class="play" id="musicPlayBtn" onclick="toggleMusic()">${state.playing ? '⏸' : '▶'}</button><button onclick="nextMusic()">⏭</button></div>
      </div>`;
    renderLyrics(); updateMusicProgress();
  } else {
    const btn = $('#musicPlayBtn'); if (btn) btn.textContent = state.playing ? '⏸' : '▶';
  }
}

// ---------- 消息 ----------
init();

function renderLyrics() {
  const box = $('#lyricsBox'); if (!box) return;
  const lines = state.lyrics || [];
  if (!lines.length) { box.innerHTML = '<div class="lyric active">♪ 暂无歌词</div>'; return; }
  box.innerHTML = lines.map((l, i) => `<div class="lyric" data-li="${i}">${esc(l.text)}</div>`).join('');
}
function updateMusicProgress() {
  const bar = document.querySelector('#pbar i');
  const cur = $('#curTime'), dur = $('#durTime');
  if (!audio) return;
  const t = audio.currentTime || 0, d = audio.duration || 0;
  if (bar) bar.style.width = (d > 0 ? Math.min(100, t / d * 100) : 0) + '%';
  if (cur) cur.textContent = fmtTime(t);
  if (dur) dur.textContent = d > 0 && isFinite(d) ? fmtTime(d) : '--:--';
  const lines = state.lyrics || [];
  if (!lines.length) return;
  let idx = 0;
  for (let i = 0; i < lines.length; i++) { if (lines[i].time <= t + 0.12) idx = i; else break; }
  state.lyricIdx = idx;
  const box = $('#lyricsBox'); if (!box) return;
  box.querySelectorAll('.lyric').forEach((el, i) => el.classList.toggle('active', i === idx));
  const active = box.querySelector('.lyric.active');
  if (active && box.scrollHeight > box.clientHeight) {
    box.scrollTo({top: active.offsetTop - box.clientHeight / 2, behavior: 'smooth'});
  }
}
document.addEventListener('click', e => {
  const bar = e.target.closest && e.target.closest('#pbar');
  if (!bar || !audio || !isFinite(audio.duration)) return;
  const r = bar.getBoundingClientRect();
  audio.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * audio.duration;
});
