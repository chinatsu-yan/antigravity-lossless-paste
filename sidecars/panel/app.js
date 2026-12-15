const apiFetch = async (url, options = {}) => {
  const fn = window.sidecar?.fetch || window.fetch.bind(window);
  const res = await fn(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  return res.json();
};

const els = {
  daemonBadge: document.getElementById('daemonBadge'),
  toggleEnabled: document.getElementById('toggleEnabled'),
  toggleFiles: document.getElementById('toggleFiles'),
  modePill: document.getElementById('modePill'),
  modePath: document.getElementById('modePath'),
  btnCapture: document.getElementById('btnCapture'),
  btnClear: document.getElementById('btnClear'),
  statusStrip: document.getElementById('statusStrip'),
  historyCount: document.getElementById('historyCount'),
  historyList: document.getElementById('historyList'),
  lightbox: document.getElementById('lightbox'),
  lightboxTitle: document.getElementById('lightboxTitle'),
  lightboxImg: document.getElementById('lightboxImg'),
  lightboxClose: document.getElementById('lightboxClose'),
  toast: document.getElementById('toast'),
};

const previewCache = new Map();
let currentConfig = { enabled: true, pasteMode: 'pill', interceptImageFiles: true };
let lastHistoryHash = '';

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => els.toast.classList.add('hidden'), 2000);
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('zh-CN', { hour12: false });
  } catch {
    return '';
  }
}

async function loadPreview(path, imgEl) {
  if (previewCache.has(path)) {
    imgEl.src = previewCache.get(path);
    return;
  }
  try {
    const res = await apiFetch('/api/preview', {
      method: 'POST',
      body: JSON.stringify({ path }),
    });
    if (res.ok && res.dataUrl) {
      previewCache.set(path, res.dataUrl);
      imgEl.src = res.dataUrl;
    }
  } catch {}
}

function openLightbox(item) {
  const src = previewCache.get(item.path);
  if (!src) return;
  els.lightboxTitle.textContent = `${item.name} (${item.width || '?'}×${item.height || '?'} · 1:1 原图)`;
  els.lightboxImg.src = src;
  els.lightbox.classList.remove('hidden');
}

function renderStatus(config, status) {
  currentConfig = config;
  els.toggleEnabled.checked = Boolean(config.enabled);
  els.toggleFiles.checked = Boolean(config.interceptImageFiles);
  els.modePill.classList.toggle('active', config.pasteMode !== 'path');
  els.modePath.classList.toggle('active', config.pasteMode === 'path');

  if (status.daemonAlive) {
    els.daemonBadge.textContent = `守护运行中 · PID ${status.pid || ''}`;
    els.daemonBadge.className = 'badge badge-ok';
  } else if (status.platform !== 'win32') {
    els.daemonBadge.textContent = `非 Windows (${status.platform})`;
    els.daemonBadge.className = 'badge badge-warn';
  } else {
    els.daemonBadge.textContent = '守护未启动';
    els.daemonBadge.className = 'badge badge-warn';
  }

  const modeLabel =
    status.activeKind && status.activeKind !== 'none'
      ? status.clipboardMode === 'pill'
        ? '剪贴板已就绪（@file 无损模式，直接按 Ctrl+V）'
        : '剪贴板当前为原图位图（切入 Antigravity 时自动切换）'
      : '等待新的截图或复制图片…';
  els.statusStrip.textContent = `状态：${modeLabel}`;
}

function renderHistory(history) {
  els.historyCount.textContent = String(history.length);
  const sig = history.map((h) => `${h.path}:${h.size}`).join('|');
  if (sig === lastHistoryHash) return;
  lastHistoryHash = sig;

  if (!history.length) {
    els.historyList.innerHTML =
      '<div class="empty">截图（Win+Shift+S）或复制任意图片后将自动无损保存并显示在这里</div>';
    return;
  }

  els.historyList.innerHTML = '';
  for (const item of history) {
    const card = document.createElement('div');
    card.className = 'item-card';

    const img = document.createElement('img');
    img.className = 'thumb';
    img.alt = item.name;
    img.title = '点击查看 1:1 原图';
    img.addEventListener('click', () => openLightbox(item));
    loadPreview(item.path, img);

    const info = document.createElement('div');
    info.className = 'item-info';

    const title = document.createElement('div');
    title.className = 'item-title';
    title.textContent = item.name;
    title.title = item.path;

    const maxDim = Math.max(item.width || 0, item.height || 0);
    const minDim = Math.max(1, Math.min(item.width || 1, item.height || 1));
    const hiRes = maxDim > 1400 || maxDim / minDim > 2.2;

    const meta = document.createElement('div');
    meta.className = 'item-meta';
    meta.innerHTML =
      `<span>${item.width || '?'} × ${item.height || '?'}</span>` +
      `<span>·</span><span>${formatBytes(item.size)}</span>` +
      `<span>·</span><span>${formatTime(item.createdAt)}</span>` +
      (hiRes ? '<span class="tag-hi">超清自动切片</span>' : '');

    const actions = document.createElement('div');
    actions.className = 'item-actions';

    const btnSend = document.createElement('button');
    btnSend.className = 'btn btn-primary btn-sm';
    btnSend.type = 'button';
    btnSend.textContent = '发送到对话';
    btnSend.addEventListener('click', async () => {
      const payload = currentConfig.pasteMode === 'path' ? item.path : item.pill;
      if (window.sidecar?.agent?.sendMessage) {
        await window.sidecar.agent.sendMessage(`请无损查看这张截图：${payload}`);
        showToast('已发送到当前对话');
      } else {
        await apiFetch('/api/clipboard-action', {
          method: 'POST',
          body: JSON.stringify({ action: 'copy_text', text: `${payload} ` }),
        });
        showToast('已复制无损引用，按 Ctrl+V 粘贴');
      }
    });

    const btnCopyPill = document.createElement('button');
    btnCopyPill.className = 'btn btn-sm';
    btnCopyPill.type = 'button';
    btnCopyPill.textContent = '复制引用';
    btnCopyPill.addEventListener('click', async () => {
      const payload = currentConfig.pasteMode === 'path' ? item.path : `${item.pill} `;
      await apiFetch('/api/clipboard-action', {
        method: 'POST',
        body: JSON.stringify({ action: 'copy_text', text: payload }),
      });
      showToast('已复制到剪贴板');
    });

    const btnRestore = document.createElement('button');
    btnRestore.className = 'btn btn-sm';
    btnRestore.type = 'button';
    btnRestore.textContent = '还原原图';
    btnRestore.addEventListener('click', async () => {
      const res = await apiFetch('/api/clipboard-action', {
        method: 'POST',
        body: JSON.stringify({ action: 'restore_bitmap', path: item.path }),
      });
      showToast(res.ok ? '已还原原图位图到剪贴板' : res.error || '还原失败');
    });

    actions.append(btnSend, btnCopyPill, btnRestore);
    info.append(title, meta, actions);
    card.append(img, info);
    els.historyList.append(card);
  }
}

async function refresh() {
  try {
    const data = await apiFetch('/api/state');
    renderStatus(data.config, data.status);
    renderHistory(data.state?.history || []);
  } catch {}
}

async function updateConfig(patch) {
  const res = await apiFetch('/api/config', {
    method: 'POST',
    body: JSON.stringify(patch),
  });
  if (res.ok) {
    renderStatus(res.config, res.status);
    showToast('设置已生效');
  }
}

els.toggleEnabled.addEventListener('change', () => updateConfig({ enabled: els.toggleEnabled.checked }));
els.toggleFiles.addEventListener('change', () => updateConfig({ interceptImageFiles: els.toggleFiles.checked }));
els.modePill.addEventListener('click', () => updateConfig({ pasteMode: 'pill' }));
els.modePath.addEventListener('click', () => updateConfig({ pasteMode: 'path' }));

els.btnCapture.addEventListener('click', async () => {
  const res = await apiFetch('/api/capture', { method: 'POST', body: '{}' });
  if (res.ok) {
    renderStatus(res.config, res.status);
    renderHistory(res.state?.history || []);
    showToast('已同步当前剪贴板');
  }
});

els.btnClear.addEventListener('click', async () => {
  const res = await apiFetch('/api/clear-cache', { method: 'POST', body: '{}' });
  if (res.ok) {
    previewCache.clear();
    lastHistoryHash = '';
    renderHistory([]);
    showToast('缓存已清空');
  }
});

els.lightboxClose.addEventListener('click', () => els.lightbox.classList.add('hidden'));
els.lightbox.addEventListener('click', (e) => {
  if (e.target === els.lightbox) els.lightbox.classList.add('hidden');
});

refresh();
setInterval(refresh, 2000);
