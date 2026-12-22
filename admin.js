const $ = (id) => document.getElementById(id);

const DEFAULT_SB_URL = 'https://kdkekzisvgmwscyjhnqn.supabase.co';
const DEFAULT_SB_ANON = 'sb_publishable_CMuvLCu0zENpkb8yHbklRA_R0OJ4nZT';
const DEFAULT_UPDATE_ZIP_URL = 'https://duchuy0789-wq.github.io/gp-admin/GroupPost-Pro-latest.zip';

function normalizeAdminUpdateUrl(rawUrl, fallback = DEFAULT_UPDATE_ZIP_URL) {
  let candidate = String(rawUrl || '').trim();
  if (!candidate || /[\r\n\0]/.test(candidate)) return fallback;
  const gdriveMatch = candidate.match(/^https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)(?:\/|\?|$)/i);
  if (gdriveMatch) {
    candidate = `https://drive.google.com/uc?export=download&id=${gdriveMatch[1]}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Link tải gói cập nhật phải bắt đầu bằng https:// hoặc http://');
    }
    return parsed.href;
  } catch (err) {
    if (err instanceof Error && err.message.includes('https://')) throw err;
    throw new Error('Link tải gói cập nhật không đúng định dạng URL.');
  }
}

function splitRemoteConfigForAdmin(rawConfig) {
  const isPlainObj = rawConfig && typeof rawConfig === 'object' && !Array.isArray(rawConfig);
  const cfg = isPlainObj ? { ...rawConfig } : {};
  let updateDownloadUrl = DEFAULT_UPDATE_ZIP_URL;
  if (cfg.updateDownloadUrl) {
    try {
      updateDownloadUrl = normalizeAdminUpdateUrl(cfg.updateDownloadUrl, DEFAULT_UPDATE_ZIP_URL);
    } catch {
      updateDownloadUrl = DEFAULT_UPDATE_ZIP_URL;
    }
  }
  const updateNotes = String(cfg.updateNotes || '').trim();
  const supportContact = String(cfg.supportContact || '').trim();
  delete cfg.updateDownloadUrl;
  delete cfg.updateNotes;
  delete cfg.supportContact;
  return { updateDownloadUrl, updateNotes, supportContact, selectorOverrides: cfg };
}

function mergeRemoteConfigFromAdmin(selectorOverrides, updateDownloadUrl, updateNotes, supportContact = '') {
  if (!selectorOverrides || typeof selectorOverrides !== 'object' || Array.isArray(selectorOverrides)) {
    throw new Error('Ô JSON ghi đè bộ nhận diện phải là một đối tượng JSON hợp lệ (ví dụ: {}).');
  }
  const base = { ...selectorOverrides };
  const cleanUrl = normalizeAdminUpdateUrl(updateDownloadUrl, DEFAULT_UPDATE_ZIP_URL);
  const cleanNotes = String(updateNotes || '').trim();
  const cleanContact = String(supportContact || '').trim();
  base.updateDownloadUrl = cleanUrl;
  if (cleanNotes) {
    base.updateNotes = cleanNotes;
  } else {
    delete base.updateNotes;
  }
  if (cleanContact) {
    base.supportContact = cleanContact;
  } else {
    delete base.supportContact;
  }
  return base;
}

globalThis.GPAdminHelpers = {
  normalizeAdminUpdateUrl,
  splitRemoteConfigForAdmin,
  mergeRemoteConfigFromAdmin,
};

function safeGetStorage(key) {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

let sbSession = {
  url: (safeGetStorage('gp_sb_url') || DEFAULT_SB_URL).replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, ''),
  anonKey: safeGetStorage('gp_sb_anon') || DEFAULT_SB_ANON,
  email: safeGetStorage('gp_sb_email') || '',
  accessToken: '',
  licenses: [],
  activations: [],
};

let toastTimer = null;
function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3400);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function bytesToBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomShortKey() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const seg = () => {
    const arr = new Uint8Array(4);
    crypto.getRandomValues(arr);
    return [...arr].map((b) => alphabet[b % alphabet.length]).join('');
  };
  return `GP-${seg()}-${seg()}-${seg()}`;
}

async function sbFetch(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    apikey: sbSession.anonKey,
    ...(options.headers || {}),
  };
  const bearer = sbSession.accessToken || (sbSession.anonKey.startsWith('eyJ') ? sbSession.anonKey : '');
  if (bearer) {
    headers.Authorization = `Bearer ${bearer}`;
  }
  const res = await fetch(`${sbSession.url}${path}`, { ...options, headers });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Supabase (${res.status}): ${errText.slice(0, 160)}`);
  }
  if (res.status === 204) return null;
  return res.json();
}

async function loginSupabase() {
  const url = $('sbUrl').value.trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
  const anonKey = $('sbAnonKey').value.trim();
  const email = $('sbEmail').value.trim();
  const password = $('sbPassword').value;
  const statusEl = $('sbAuthStatus');
  const btn = $('btnSbLogin');

  if (!url || !anonKey || !email || !password) {
    statusEl.style.color = '#dc2626';
    statusEl.textContent = '⚠️ Vui lòng điền đủ URL, Anon Key, Email và Mật khẩu Admin.';
    showToast('Vui lòng điền đủ URL, Anon Key, Email và Mật khẩu Admin.');
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Đang kết nối...';
  statusEl.style.color = '#1877f2';
  statusEl.textContent = '⏳ Đang đăng nhập lên Supabase...';

  try {
    const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anonKey },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      throw new Error(data.error_description || data.msg || data.message || `Đăng nhập thất bại (HTTP ${res.status}).`);
    }

    sbSession.url = url;
    sbSession.anonKey = anonKey;
    sbSession.email = email;
    sbSession.accessToken = data.access_token;

    try {
      localStorage.setItem('gp_sb_url', url);
      localStorage.setItem('gp_sb_anon', anonKey);
      localStorage.setItem('gp_sb_email', email);
    } catch {
      // ignore file:// storage restrictions if any
    }

    statusEl.style.color = '#16a34a';
    statusEl.textContent = `✅ Đã đăng nhập: ${email}`;
    $('btnSbLogout').classList.remove('hidden');
    $('sbWorkspace').classList.remove('hidden');
    showToast('Đăng nhập quản trị thành công!');

    await loadCloudData();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    statusEl.style.color = '#dc2626';
    statusEl.textContent = `❌ Lỗi: ${msg}`;
    showToast(msg);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Đăng nhập Quản trị';
  }
}

async function loadCloudData() {
  try {
    const [licenses, activations, settingsRows] = await Promise.all([
      sbFetch('/rest/v1/licenses?select=*&order=created_at.desc'),
      sbFetch('/rest/v1/activations?select=*&order=last_seen_at.desc'),
      sbFetch('/rest/v1/app_settings?select=*&id=eq.1'),
    ]);

    sbSession.licenses = licenses || [];
    sbSession.activations = activations || [];

    if (settingsRows && settingsRows[0]) {
      $('cfgLatestVersion').value = settingsRows[0].latest_version || '1.2.0';
      const split = splitRemoteConfigForAdmin(settingsRows[0].remote_config);
      $('cfgUpdateUrl').value = split.updateDownloadUrl;
      $('cfgUpdateNotes').value = split.updateNotes;
      if ($('cfgSupportContact')) $('cfgSupportContact').value = split.supportContact;
      $('cfgRemoteJson').value = JSON.stringify(split.selectorOverrides, null, 2);
    }

    renderLicensesTable();
  } catch (err) {
    showToast(err instanceof Error ? err.message : String(err));
  }
}

function renderLicensesTable() {
  const q = ($('searchLicInput').value || '').trim().toLowerCase();
  const filtered = sbSession.licenses.filter((l) => {
    if (!q) return true;
    return (
      l.license_key.toLowerCase().includes(q) ||
      (l.customer_name || '').toLowerCase().includes(q) ||
      (l.customer_contact || '').toLowerCase().includes(q) ||
      (l.note || '').toLowerCase().includes(q)
    );
  });

  $('totalLicensesCount').textContent = String(filtered.length);
  const tbody = $('licensesTableBody');

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="muted" style="text-align:center;padding:24px;">Chưa có mã kích hoạt nào.</td></tr>`;
    return;
  }

  const formatExpiryCell = (l) => {
    if (l.expires_at) {
      const expMs = new Date(l.expires_at).getTime();
      const diffDays = Math.ceil((expMs - Date.now()) / (24 * 60 * 60 * 1000));
      const dateStr = new Date(expMs).toLocaleDateString('vi-VN');
      if (diffDays <= 0) {
        return `<div style="color:#dc2626;font-weight:700;">⛔ Đã hết hạn</div><div class="muted">${dateStr}</div>`;
      }
      const color = diffDays <= 5 ? '#d97706' : '#16a34a';
      return `<div style="color:${color};font-weight:700;">Còn ${diffDays} ngày</div><div class="muted">Hết: ${dateStr}</div>`;
    }
    if (Number(l.duration_days) > 0) {
      return `<div><strong>⏳ ${l.duration_days} ngày</strong></div><div class="muted">Đếm khi kích hoạt</div>`;
    }
    return `<span style="color:#1877f2;font-weight:600;">♾️ Vĩnh viễn</span>`;
  };

  tbody.innerHTML = filtered
    .map((l) => {
      const acts = sbSession.activations.filter((a) => a.license_key === l.license_key);
      const chips = acts
        .map(
          (a) => `
          <span class="device-chip" title="Mã máy: ${escapeHtml(a.machine_id)} • Hoạt động: ${new Date(a.last_seen_at).toLocaleString('vi-VN')}">
            💻 ${escapeHtml(a.machine_label || 'Máy')} (${escapeHtml(a.machine_id.slice(0, 8))})
            <button type="button" data-rm-act="${escapeHtml(a.id)}" title="Gỡ máy này">✕</button>
          </span>
        `
        )
        .join('');

      return `
        <tr>
          <td>
            <code style="font-weight:700;">${escapeHtml(l.license_key)}</code>
            <div><button type="button" class="btn-danger-sm" style="background:#eff6ff;color:#1d4ed8;margin-top:4px;" data-copy-key="${escapeHtml(l.license_key)}">Sao chép</button></div>
          </td>
          <td>
            <div><strong>${escapeHtml(l.customer_name || '-')}</strong></div>
            <div class="muted">${escapeHtml(l.customer_contact || '')}</div>
            <div class="muted" style="font-size:12px;">${escapeHtml(l.note || '')}</div>
          </td>
          <td>
            <div><strong>${acts.length} / ${l.max_devices}</strong> máy</div>
            <div>${chips || '<span class="muted">Chưa kích hoạt máy nào</span>'}</div>
          </td>
          <td>${formatExpiryCell(l)}</td>
          <td>
            <span class="badge ${l.status}">${l.status === 'active' ? 'Đang hoạt động' : 'Đã khoá'}</span>
          </td>
          <td>${new Date(l.created_at).toLocaleDateString('vi-VN')}</td>
          <td>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn btn-outline btn-sm" data-renew-lic="${escapeHtml(l.license_key)}">+ Gia hạn</button>
              <button type="button" class="btn btn-outline btn-sm" data-toggle-lic="${escapeHtml(l.license_key)}" data-cur-status="${escapeHtml(l.status)}">
                ${l.status === 'active' ? 'Khoá mã' : 'Mở khoá'}
              </button>
              <button type="button" class="btn-danger-sm" data-del-lic="${escapeHtml(l.license_key)}">Xoá</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

async function createCloudKeys() {
  const customer_name = $('newCustName').value.trim();
  const customer_contact = $('newCustContact').value.trim();
  const max_devices = Math.max(1, Number($('newMaxDevices').value) || 2);
  const count = Math.min(50, Math.max(1, Number($('newBatchCount').value) || 1));
  const note = $('newCustNote').value.trim();
  const preset = $('newDurationPreset') ? $('newDurationPreset').value : '0';
  let duration_days = null;
  if (preset === 'custom') {
    const customDays = Math.max(1, Number($('newCustomDays')?.value) || 30);
    duration_days = customDays;
  } else if (Number(preset) > 0) {
    duration_days = Number(preset);
  }

  const rows = [];
  for (let i = 0; i < count; i++) {
    rows.push({
      license_key: randomShortKey(),
      customer_name,
      customer_contact,
      max_devices,
      duration_days,
      expires_at: null,
      status: 'active',
      note,
    });
  }

  try {
    await sbFetch('/rest/v1/licenses', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(rows),
    });

    const keysText = rows.map((r) => r.license_key).join('\n');
    const out = $('createdKeysOutput');
    out.textContent = keysText;
    out.classList.remove('hidden');
    await navigator.clipboard.writeText(keysText).catch(() => {});
    showToast(`Đã tạo ${rows.length} mã kích hoạt và sao chép vào bộ nhớ tạm!`);
    await loadCloudData();
  } catch (err) {
    showToast(err instanceof Error ? err.message : String(err));
  }
}

async function generateOfflineSignedKey() {
  const rawJwk = $('offlinePrivJwk').value.trim();
  if (!rawJwk) {
    showToast('Vui lòng dán Khoá bí mật (privJwk) từ file .keys.json.');
    return;
  }

  try {
    const jwk = JSON.parse(rawJwk);
    const privKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign']
    );

    localStorage.setItem('gp_owner_priv_jwk', rawJwk);

    const payload = {
      id: $('offOrderId').value.trim() || randomShortKey(),
      customer: $('offCustomer').value.trim() || 'Khách hàng Bản quyền',
      maxDevices: 2,
      iat: Date.now(),
    };
    const expVal = $('offExpiryDate').value;
    if (expVal) {
      payload.exp = new Date(`${expVal}T23:59:59`).getTime();
    }

    const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
    const payloadB64 = bytesToBase64Url(payloadBytes);
    const sigBuf = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      privKey,
      new TextEncoder().encode(payloadB64)
    );
    const sigB64 = bytesToBase64Url(new Uint8Array(sigBuf));
    const fullKey = `GP1-${payloadB64}.${sigB64}`;

    $('offlineKeyOutput').value = fullKey;
    $('offlineKeyResultWrap').classList.remove('hidden');
    await navigator.clipboard.writeText(fullKey).catch(() => {});
    showToast('Đã tạo và sao chép mã chữ ký số GP1-...');
  } catch (err) {
    showToast(`Lỗi tạo mã: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function bindEvents() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.mode-panel').forEach((p) => {
        p.classList.toggle('active', p.id === `panel-${btn.dataset.mode}`);
      });
    });
  });

  $('sbUrl').value = sbSession.url;
  $('sbAnonKey').value = sbSession.anonKey;
  $('sbEmail').value = sbSession.email;
  $('offlinePrivJwk').value = safeGetStorage('gp_owner_priv_jwk');

  $('btnSbLogin').addEventListener('click', loginSupabase);
  $('btnSbLogout').addEventListener('click', () => {
    sbSession.accessToken = '';
    $('sbWorkspace').classList.add('hidden');
    $('btnSbLogout').classList.add('hidden');
    $('sbAuthStatus').textContent = 'Đã đăng xuất';
  });

  $('btnCreateCloudKeys').addEventListener('click', createCloudKeys);
  $('newDurationPreset')?.addEventListener('change', (e) => {
    $('newCustomDaysWrap')?.classList.toggle('hidden', e.target.value !== 'custom');
  });
  $('btnReloadLicenses').addEventListener('click', loadCloudData);
  $('searchLicInput').addEventListener('input', renderLicensesTable);

  $('btnSaveRemoteConfig').addEventListener('click', async () => {
    try {
      const parsedSelectors = JSON.parse($('cfgRemoteJson').value || '{}');
      const latest_version = $('cfgLatestVersion').value.trim() || '1.2.0';
      const mergedConfig = mergeRemoteConfigFromAdmin(
        parsedSelectors,
        $('cfgUpdateUrl').value,
        $('cfgUpdateNotes').value,
        $('cfgSupportContact') ? $('cfgSupportContact').value : ''
      );
      await sbFetch('/rest/v1/app_settings?id=eq.1', {
        method: 'PATCH',
        body: JSON.stringify({
          latest_version,
          remote_config: mergedConfig,
          updated_at: new Date().toISOString(),
        }),
      });
      showToast(`🚀 Đã phát hành phiên bản v${latest_version} & lưu cấu hình lên Supabase!`);
    } catch (err) {
      showToast(`Lỗi JSON hoặc máy chủ: ${err instanceof Error ? err.message : String(err)}`);
    }
  });

  $('licensesTableBody').addEventListener('click', async (e) => {
    const copyBtn = e.target.closest('[data-copy-key]');
    if (copyBtn) {
      await navigator.clipboard.writeText(copyBtn.dataset.copyKey);
      showToast('Đã sao chép mã kích hoạt!');
      return;
    }

    const rmAct = e.target.closest('[data-rm-act]');
    if (rmAct) {
      await sbFetch(`/rest/v1/activations?id=eq.${encodeURIComponent(rmAct.dataset.rmAct)}`, {
        method: 'DELETE',
      });
      showToast('Đã gỡ thiết bị khỏi mã kích hoạt!');
      await loadCloudData();
      return;
    }

    const renewBtn = e.target.closest('[data-renew-lic]');
    if (renewBtn) {
      const key = renewBtn.dataset.renewLic;
      const lic = sbSession.licenses.find((x) => x.license_key === key);
      const raw = window.prompt(
        `Gia hạn mã ${key}:\n• Nhập số ngày muốn cộng thêm (ví dụ: 30, 90, 365)\n• Hoặc nhập 0 để chuyển sang Vĩnh viễn`,
        '30'
      );
      if (raw === null) return;
      const addDays = Number(raw.trim());
      if (!Number.isFinite(addDays) || addDays < 0) {
        showToast('Số ngày không hợp lệ.');
        return;
      }
      let patch;
      if (addDays === 0) {
        patch = { duration_days: null, expires_at: null, status: 'active' };
      } else if (lic?.expires_at) {
        const baseMs = Math.max(Date.now(), new Date(lic.expires_at).getTime());
        patch = {
          expires_at: new Date(baseMs + addDays * 24 * 60 * 60 * 1000).toISOString(),
          status: 'active',
        };
      } else {
        patch = {
          duration_days: (Number(lic?.duration_days) || 0) + Math.round(addDays),
          status: 'active',
        };
      }
      await sbFetch(`/rest/v1/licenses?license_key=eq.${encodeURIComponent(key)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      showToast(addDays === 0 ? `Đã chuyển ${key} sang Vĩnh viễn!` : `Đã gia hạn thêm ${Math.round(addDays)} ngày cho ${key}!`);
      await loadCloudData();
      return;
    }

    const toggleBtn = e.target.closest('[data-toggle-lic]');
    if (toggleBtn) {
      const key = toggleBtn.dataset.toggleLic;
      const nextStatus = toggleBtn.dataset.curStatus === 'active' ? 'locked' : 'active';
      await sbFetch(`/rest/v1/licenses?license_key=eq.${encodeURIComponent(key)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      showToast(nextStatus === 'locked' ? 'Đã khoá mã kích hoạt.' : 'Đã mở khoá mã kích hoạt.');
      await loadCloudData();
      return;
    }

    const delBtn = e.target.closest('[data-del-lic]');
    if (delBtn) {
      await sbFetch(`/rest/v1/licenses?license_key=eq.${encodeURIComponent(delBtn.dataset.delLic)}`, {
        method: 'DELETE',
      });
      showToast('Đã xoá mã kích hoạt.');
      await loadCloudData();
    }
  });

  $('btnGenerateSignedKey').addEventListener('click', generateOfflineSignedKey);
  $('btnCopyOfflineKey').addEventListener('click', async () => {
    await navigator.clipboard.writeText($('offlineKeyOutput').value);
    showToast('Đã sao chép mã!');
  });
}

if (typeof document !== 'undefined' && $('sbUrl')) {
  bindEvents();
}
