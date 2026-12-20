/* global chrome */
'use strict';

const STATIC_EXT_RE = /\.(png|jpe?g|gif|svg|webp|woff2?|ttf|eot|css|ico|map)(\?|$)/i;
const SENSITIVE_HEADER_RE =
  /^(authorization|lystauthorization|proxy-authorization|cookie|set-cookie|x-csrf-token|x-xsrf-token|x-api-key|x-auth-token|x-access-token|x-session-id|api-key)$/i;
const SENSITIVE_KEY_RE =
  /^(token|auth|auth_?token|access_?token|refresh_?token|id_?token|secret|password|passwd|api_?key|session|session_?id|csrf|xsrf|cookie|sig|signature)$/i;
const JWT_RE = /^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/;
const BEARER_RE = /^Bearer\s+.+/i;

const state = {
  recording: true,
  hostConnected: false,
  captures: [],
  uiSnapshots: [],
  summaryMap: new Map(),
};

const elToggle = document.getElementById('toggleBtn');
const elHostFilter = document.getElementById('hostFilter');
const elGoal = document.getElementById('goalInput');
const elXhrOnly = document.getElementById('xhrOnly');
const elCommit = document.getElementById('commitBtn');
const elSnapshot = document.getElementById('snapshotBtn');
const elExport = document.getElementById('exportBtn');
const elClear = document.getElementById('clearBtn');
const elStatus = document.getElementById('statusLine');
const elRows = document.getElementById('rows');

function setStatus(text) {
  elStatus.textContent = text;
}

function redactHeaders(headers) {
  const out = {};
  const auth = [];
  for (const h of headers || []) {
    if (!h || !h.name) continue;
    const lower = h.name.toLowerCase();
    const val = String(h.value || '');
    if (SENSITIVE_HEADER_RE.test(lower) || BEARER_RE.test(val.trim()) || JWT_RE.test(val.trim())) {
      out[h.name] = '<REDACTED>';
      if (!auth.includes(lower)) auth.push(lower);
    } else {
      out[h.name] = val;
    }
  }
  return { out, auth };
}

function redactJson(value, depth = 0) {
  if (value == null || depth > 8) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (
      (trimmed.startsWith('{') || trimmed.startsWith('[')) &&
      depth === 0 &&
      trimmed.length <= 200000
    ) {
      try {
        return redactJson(JSON.parse(trimmed), depth + 1);
      } catch {
        // fall through
      }
    }
    if (BEARER_RE.test(trimmed)) return 'Bearer <REDACTED>';
    if (JWT_RE.test(trimmed)) return '<REDACTED_JWT>';
    return value;
  }
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redactJson(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE_KEY_RE.test(k) ? '<REDACTED>' : redactJson(v, depth + 1);
    }
    return out;
  }
  return value;
}

function normalizePath(pathname) {
  return String(pathname || '/')
    .split('/')
    .map((s) => {
      if (!s) return '';
      if (/^\d+$/.test(s)) return ':id';
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return ':uuid';
      if (/^[0-9a-f]{16,}$/i.test(s)) return ':hash';
      return s;
    })
    .join('/');
}

function renderTable() {
  elRows.innerHTML = '';
  for (const item of state.summaryMap.values()) {
    const tr = document.createElement('tr');
    const cells = [
      item.method,
      item.host,
      item.op ? `${item.path} (${item.op})` : item.path,
      [...item.statuses].join(', '),
      [...item.authHeaders].join(', ') || '-',
      item.triggerText || '-',
      String(item.hits),
    ];
    for (const txt of cells) {
      const td = document.createElement('td');
      td.textContent = txt;
      tr.appendChild(td);
    }
    elRows.appendChild(tr);
  }
}

function checkNativeHost() {
  chrome.runtime.sendMessage({ type: 'nativePing' }, (res) => {
    if (res && res.ok) {
      state.hostConnected = true;
      setStatus(
        `Native host connected (${res.host} v${res.version}). Captured: ${state.captures.length}`
      );
    } else {
      state.hostConnected = false;
      setStatus(
        `Native host not connected (${(res && res.error) || 'run yarn api-discovery:install-host'}). Export JSON still works.`
      );
    }
  });
}

chrome.devtools.inspectedWindow.eval('window.location.host', (host) => {
  if (host && !elHostFilter.value) elHostFilter.value = String(host);
});

chrome.devtools.network.onRequestFinished.addListener((request) => {
  if (!state.recording) return;
  const req = request.request;
  const res = request.response;
  if (!req || !req.url || !req.url.startsWith('http')) return;
  if (STATIC_EXT_RE.test(req.url)) return;

  const rType = String(request._resourceType || '').toLowerCase();
  if (elXhrOnly.checked && rType && !['xhr', 'fetch'].includes(rType)) return;

  let urlObj;
  try {
    urlObj = new URL(req.url);
  } catch {
    return;
  }

  const hostFilter = elHostFilter.value.trim().toLowerCase();
  if (hostFilter && !urlObj.host.toLowerCase().includes(hostFilter)) return;

  const reqHdr = redactHeaders(req.headers);
  const resHdr = redactHeaders(res.headers);
  const reqBody = redactJson(req.postData ? req.postData.text : null);
  const op =
    reqBody && typeof reqBody === 'object' && typeof reqBody.operationName === 'string'
      ? reqBody.operationName
      : null;

  const tabId = chrome.devtools.inspectedWindow.tabId;
  chrome.runtime.sendMessage({ type: 'getLastTrigger', tabId }, (trigRes) => {
    const uiTrigger = trigRes && trigRes.trigger ? trigRes.trigger : null;

    request.getContent((bodyText) => {
      const responseBody = redactJson(bodyText || null);
      const capture = {
        url: req.url,
        method: req.method,
        status: res.status,
        requestHeaders: reqHdr.out,
        responseHeaders: resHdr.out,
        requestBody: reqBody,
        responseBody,
        mimeType: (res.content && res.content.mimeType) || '',
        uiTrigger,
        capturedAt: new Date().toISOString(),
      };
      state.captures.push(capture);

      const nPath = normalizePath(urlObj.pathname);
      const key = `${req.method} ${urlObj.host.toLowerCase()}${nPath}${op ? `#${op}` : ''}`;
      const existing = state.summaryMap.get(key) || {
        method: req.method,
        host: urlObj.host.toLowerCase(),
        path: nPath,
        op,
        statuses: new Set(),
        authHeaders: new Set(),
        triggerText: '',
        hits: 0,
      };
      existing.hits += 1;
      if (res.status) existing.statuses.add(res.status);
      for (const h of reqHdr.auth) existing.authHeaders.add(h);
      if (uiTrigger && (uiTrigger.text || uiTrigger.selector)) {
        existing.triggerText = uiTrigger.text || uiTrigger.selector;
      }
      state.summaryMap.set(key, existing);
      renderTable();
      setStatus(
        `${state.hostConnected ? 'Native host OK' : 'Offline export mode'} | ${state.captures.length} request(s), ${state.summaryMap.size} unique endpoint(s)`
      );
    });
  });
});

elToggle.addEventListener('click', () => {
  state.recording = !state.recording;
  elToggle.textContent = state.recording ? 'Recording' : 'Paused';
  elToggle.className = state.recording ? 'primary' : 'warn';
});

elCommit.addEventListener('click', () => {
  if (state.captures.length === 0) {
    setStatus('Nothing captured yet.');
    return;
  }
  setStatus(`Committing ${state.captures.length} capture(s) to KB...`);
  chrome.runtime.sendMessage(
    {
      type: 'nativeCommit',
      captures: state.captures,
      goal: elGoal.value.trim() || null,
    },
    (res) => {
      if (res && res.ok) {
        setStatus(
          `Committed ${res.saved} endpoint(s) (inserted=${res.inserted}, updated=${res.updated}) for ${res.hosts.join(', ')}`
        );
      } else {
        setStatus(`Commit failed: ${(res && res.error) || 'unknown error'}`);
      }
    }
  );
});

elSnapshot.addEventListener('click', () => {
  const tabId = chrome.devtools.inspectedWindow.tabId;
  chrome.runtime.sendMessage({ type: 'snapshotUi', tabId }, (res) => {
    if (res && res.ok && res.snapshot) {
      state.uiSnapshots.push(res.snapshot);
      setStatus(
        `Captured UI snapshot #${state.uiSnapshots.length}: ${res.snapshot.links.length} links, ${res.snapshot.buttons.length} buttons`
      );
    } else {
      setStatus(`UI snapshot failed: ${(res && res.error) || 'reload page and retry'}`);
    }
  });
});

elExport.addEventListener('click', () => {
  const payload = {
    exportedAt: new Date().toISOString(),
    goal: elGoal.value.trim() || null,
    uiSnapshots: state.uiSnapshots,
    captures: state.captures,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const name = `api-discovery-${Date.now()}.json`;
  chrome.downloads.download({ url, filename: name, saveAs: true });
  setStatus(
    `Exported ${state.captures.length} capture(s) + ${state.uiSnapshots.length} UI snapshot(s).`
  );
});

elClear.addEventListener('click', () => {
  state.captures = [];
  state.uiSnapshots = [];
  state.summaryMap.clear();
  renderTable();
  setStatus('Cleared.');
});

checkNativeHost();
