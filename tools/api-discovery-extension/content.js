/* global chrome */
'use strict';

/**
 * content.js — Tracks the user's most recent UI click and builds compact semantic DOM snapshots
 * so captured API requests can be correlated to the UI action that triggered them.
 */

function compactSelector(el) {
  if (!el || el.nodeType !== 1) return null;
  if (el.id) return `#${el.id}`;
  const testId = el.getAttribute('data-testid') || el.getAttribute('data-cy');
  if (testId) return `[data-testid="${testId}"]`;
  const tag = el.tagName.toLowerCase();
  const cls =
    typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
  return cls ? `${tag}.${cls}` : tag;
}

function elementText(el) {
  if (!el) return '';
  const raw = el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '';
  return String(raw).replace(/\s+/g, ' ').trim().slice(0, 120);
}

document.addEventListener(
  'click',
  (evt) => {
    const target =
      evt.target && evt.target.closest
        ? evt.target.closest('a,button,[role="button"],[role="tab"],input,select,[data-testid]') ||
          evt.target
        : evt.target;
    if (!target || target.nodeType !== 1) return;

    chrome.runtime.sendMessage(
      {
        type: 'uiClick',
        trigger: {
          pageUrl: window.location.href,
          action: 'click',
          selector: compactSelector(target),
          text: elementText(target),
          ts: Date.now(),
        },
      },
      () => {
        // ignore if background worker is sleeping
        void chrome.runtime.lastError;
      }
    );
  },
  true
);

function buildUiSnapshot() {
  const headings = [...document.querySelectorAll('h1, h2, h3')]
    .map((el) => elementText(el))
    .filter(Boolean)
    .slice(0, 40);

  const links = [...document.querySelectorAll('a[href]')]
    .map((a) => ({
      text: elementText(a),
      href: a.getAttribute('href'),
    }))
    .filter((x) => x.href && !x.href.startsWith('javascript:'))
    .slice(0, 100);

  const buttons = [...document.querySelectorAll('button, [role="button"], [role="tab"]')]
    .map((b) => ({
      text: elementText(b),
      selector: compactSelector(b),
    }))
    .filter((x) => x.text || x.selector)
    .slice(0, 60);

  const forms = [...document.querySelectorAll('form')].slice(0, 15).map((f) => ({
    action: f.getAttribute('action') || null,
    method: (f.getAttribute('method') || 'GET').toUpperCase(),
    inputs: [...f.querySelectorAll('input, select, textarea')]
      .map((i) => i.getAttribute('name') || i.getAttribute('id') || i.getAttribute('type'))
      .filter(Boolean),
  }));

  return {
    capturedAt: new Date().toISOString(),
    url: window.location.href,
    title: document.title,
    headings,
    links,
    buttons,
    forms,
  };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === 'snapshotUi') {
    sendResponse({ ok: true, snapshot: buildUiSnapshot() });
    return true;
  }
  return false;
});
