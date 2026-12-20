/* global chrome */
'use strict';

const NATIVE_HOST = 'com.stockmarket.api_discovery';
const TRIGGER_TTL_MS = 5000;

/** @type {Map<number, Object>} */
const lastTriggerByTab = new Map();

function callNativeHost(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendNativeMessage(NATIVE_HOST, payload, (reply) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(reply || { ok: false, error: 'Empty native host response' });
    });
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  if (msg.type === 'uiClick' && sender && sender.tab && typeof sender.tab.id === 'number') {
    lastTriggerByTab.set(sender.tab.id, msg.trigger);
    return false;
  }

  if (msg.type === 'getLastTrigger') {
    const t = lastTriggerByTab.get(msg.tabId) || null;
    const fresh = t && Date.now() - (t.ts || 0) <= TRIGGER_TTL_MS ? t : null;
    sendResponse({ ok: true, trigger: fresh });
    return true;
  }

  if (msg.type === 'nativePing') {
    callNativeHost({ type: 'ping' }).then(sendResponse);
    return true;
  }

  if (msg.type === 'nativeCommit') {
    callNativeHost({
      type: 'commit',
      captures: msg.captures || [],
      goal: msg.goal || null,
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'snapshotUi') {
    chrome.tabs.sendMessage(msg.tabId, { type: 'snapshotUi' }, (res) => {
      if (chrome.runtime.lastError) {
        sendResponse({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      sendResponse(res || { ok: false, error: 'No response from content script' });
    });
    return true;
  }

  return false;
});
