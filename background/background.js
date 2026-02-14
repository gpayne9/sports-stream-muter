/**
 * Stream Ad Muter - Background Service Worker
 * Handles tab muting, state management, and message routing
 * Supports ESPN, Hulu, YouTube TV, Peacock, and any user-enabled site
 */

// Track state per tab
const tabStates = new Map();

// Rate limiting for captureVisibleTab (Chrome limits to 2 calls/second)
const CAPTURE_RATE_LIMIT_MS = 600; // ~1.67 calls/sec, safely under the 2/sec limit
const lastCaptureTime = new Map(); // Per-tab tracking

// Sites that have content scripts auto-injected
const AUTO_INJECT_SITES = [
  'espn.com',
  'hulu.com',
  'youtube.com',
  'youtubetv.com',
  'peacocktv.com',
  'paramountplus.com',
  'fubo.tv',
  'sling.com',
  'max.com',
  'disneyplus.com',
  'amazon.com',
  'primevideo.com',
  'netflix.com'
];

/**
 * Initialize the service worker
 */
chrome.runtime.onInstalled.addListener(() => {
  console.log('[AdMuter] Extension installed');

  // Set default settings
  chrome.storage.sync.get(['enabled', 'settings', 'enabledSites'], (result) => {
    if (result.enabled === undefined) {
      chrome.storage.sync.set({ enabled: true });
    }

    if (!result.settings) {
      chrome.storage.sync.set({
        settings: {
          captureInterval: 500,
          similarityThreshold: 70,
          muteDelay: 1000,
          overrideDuration: 30000,
          showBadge: true
        }
      });
    }

    // Initialize enabled sites list with auto-inject sites
    if (!result.enabledSites) {
      chrome.storage.sync.set({ enabledSites: [...AUTO_INJECT_SITES] });
    }
  });
});

/**
 * Listen for messages from content scripts and popup
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const tabId = sender.tab?.id;

  switch (message.type) {
    case 'CONTENT_SCRIPT_READY':
      console.log('[AdMuter] Content script ready on tab:', tabId);
      if (tabId) {
        initTabState(tabId);
      }
      break;

    case 'MUTE_TAB':
      if (tabId) {
        muteTab(tabId);
      }
      break;

    case 'UNMUTE_TAB':
      if (tabId) {
        unmuteTab(tabId);
      }
      break;

    case 'STATUS_UPDATE':
      if (tabId) {
        updateTabState(tabId, message);
        updateBadge(tabId, message.status);
      }
      break;

    case 'MONITORING_STARTED':
      if (tabId) {
        updateTabState(tabId, { monitoring: true });
        updateBadge(tabId, 'monitoring');
      }
      break;

    case 'MONITORING_STOPPED':
      if (tabId) {
        updateTabState(tabId, { monitoring: false });
        updateBadge(tabId, 'disabled');
      }
      break;

    case 'BASELINE_SET':
      console.log('[AdMuter] Baseline set for tab:', tabId, 'Hash:', message.hash);
      break;

    case 'BASELINE_ERROR':
      console.log('[AdMuter] Baseline error:', message.error);
      break;

    // Popup messages
    case 'GET_ACTIVE_TAB_STATUS':
      getActiveTabStatus().then(sendResponse);
      return true; // Keep channel open for async response

    case 'SEND_TO_TAB':
      sendToActiveTab(message.payload).then(sendResponse);
      return true;

    case 'CAPTURE_VISIBLE_TAB':
      // Capture screenshot of the visible tab for DRM fallback
      captureVisibleTab(tabId, message.region).then(sendResponse);
      return true;

    case 'INJECT_CONTENT_SCRIPTS':
      // Inject content scripts into a tab on-demand
      injectContentScripts(message.tabId).then(sendResponse);
      return true;

    case 'GET_ENABLED_SITES':
      // Get list of enabled sites
      getEnabledSites().then(sendResponse);
      return true;

    case 'TOGGLE_SITE':
      // Enable/disable a site
      toggleSite(message.domain, message.enabled).then(sendResponse);
      return true;

    case 'IS_SITE_ENABLED':
      // Check if current site is enabled
      isSiteEnabled(message.domain).then(sendResponse);
      return true;
  }
});

/**
 * Inject content scripts into a tab on-demand
 */
async function injectContentScripts(tabId) {
  try {
    // Check if scripts are already injected
    try {
      const response = await chrome.tabs.sendMessage(tabId, { type: 'PING' });
      if (response && response.pong) {
        console.log('[AdMuter] Content scripts already injected');
        return { success: true, alreadyInjected: true };
      }
    } catch (e) {
      // Scripts not injected, continue
    }

    // Inject the scripts in order
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['lib/perceptual-hash.js']
    });

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content/image-comparator.js']
    });

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content/region-selector.js']
    });

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content/content.js']
    });

    console.log('[AdMuter] Content scripts injected successfully');
    return { success: true };
  } catch (error) {
    console.error('[AdMuter] Error injecting content scripts:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Get list of enabled sites
 */
async function getEnabledSites() {
  return new Promise((resolve) => {
    chrome.storage.sync.get(['enabledSites'], (result) => {
      resolve(result.enabledSites || [...AUTO_INJECT_SITES]);
    });
  });
}

/**
 * Toggle a site's enabled status
 */
async function toggleSite(domain, enabled) {
  const sites = await getEnabledSites();
  const normalizedDomain = normalizeDomain(domain);

  if (enabled && !sites.includes(normalizedDomain)) {
    sites.push(normalizedDomain);
  } else if (!enabled) {
    const index = sites.indexOf(normalizedDomain);
    if (index > -1) {
      sites.splice(index, 1);
    }
  }

  await chrome.storage.sync.set({ enabledSites: sites });
  return { success: true, enabledSites: sites };
}

/**
 * Check if a site is enabled
 */
async function isSiteEnabled(domain) {
  const sites = await getEnabledSites();
  const normalizedDomain = normalizeDomain(domain);

  // Check if domain or any parent domain is in the list
  for (const site of sites) {
    if (normalizedDomain === site || normalizedDomain.endsWith('.' + site)) {
      return { enabled: true, matchedSite: site };
    }
  }

  return { enabled: false };
}

/**
 * Normalize a domain (remove www., etc.)
 */
function normalizeDomain(domain) {
  return domain.replace(/^www\./, '').toLowerCase();
}

/**
 * Capture visible tab screenshot and crop to region
 * Used as fallback when canvas capture fails due to DRM
 * Includes rate limiting to avoid exceeding Chrome's MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND quota
 */
async function captureVisibleTab(tabId, region) {
  try {
    // Get the tab to find its window
    const tab = await chrome.tabs.get(tabId);
    const windowId = tab.windowId;

    // Rate limiting: Check if we've called this too recently for this window
    const now = Date.now();
    const lastCapture = lastCaptureTime.get(windowId) || 0;
    const timeSinceLastCapture = now - lastCapture;

    if (timeSinceLastCapture < CAPTURE_RATE_LIMIT_MS) {
      // Too soon - return a skip response so content script knows to wait
      const waitTime = CAPTURE_RATE_LIMIT_MS - timeSinceLastCapture;
      console.log(`[AdMuter] Rate limited, need to wait ${waitTime}ms`);
      return {
        success: false,
        rateLimited: true,
        retryAfter: waitTime
      };
    }

    // Update last capture time
    lastCaptureTime.set(windowId, now);

    // Capture the visible area of the tab
    const dataUrl = await chrome.tabs.captureVisibleTab(windowId, {
      format: 'png'
    });

    // Return the full screenshot - cropping will be done in content script
    return {
      success: true,
      dataUrl: dataUrl,
      region: region
    };
  } catch (error) {
    console.error('[AdMuter] Error capturing visible tab:', error);

    // Check if it's a rate limit error
    if (error.message && error.message.includes('MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND')) {
      return {
        success: false,
        rateLimited: true,
        retryAfter: CAPTURE_RATE_LIMIT_MS
      };
    }

    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Initialize state for a tab
 */
function initTabState(tabId) {
  tabStates.set(tabId, {
    monitoring: false,
    muted: false,
    status: 'disabled',
    similarity: 0
  });
}

/**
 * Update state for a tab
 */
function updateTabState(tabId, updates) {
  const current = tabStates.get(tabId) || {};
  tabStates.set(tabId, { ...current, ...updates });
}

/**
 * Mute a tab
 */
async function muteTab(tabId) {
  try {
    await chrome.tabs.update(tabId, { muted: true });
    updateTabState(tabId, { muted: true });
    console.log('[AdMuter] Tab muted:', tabId);
  } catch (error) {
    console.error('[AdMuter] Error muting tab:', error);
  }
}

/**
 * Unmute a tab
 */
async function unmuteTab(tabId) {
  try {
    await chrome.tabs.update(tabId, { muted: false });
    updateTabState(tabId, { muted: false });
    console.log('[AdMuter] Tab unmuted:', tabId);
  } catch (error) {
    console.error('[AdMuter] Error unmuting tab:', error);
  }
}

/**
 * Update the extension badge for a tab
 */
async function updateBadge(tabId, status) {
  const settings = await getSettings();
  if (!settings.showBadge) {
    chrome.action.setBadgeText({ text: '', tabId });
    return;
  }

  let text = '';
  let color = '#888888';

  switch (status) {
    case 'monitoring':
      text = '';
      color = '#00aa00';
      break;
    case 'ad_detected':
      text = 'AD';
      color = '#ff9900';
      break;
    case 'muted':
      text = 'M';
      color = '#ff0000';
      break;
    case 'disabled':
      text = '';
      color = '#888888';
      break;
    case 'no_region':
      text = '?';
      color = '#888888';
      break;
  }

  chrome.action.setBadgeText({ text, tabId });
  chrome.action.setBadgeBackgroundColor({ color, tabId });
}

/**
 * Get settings from storage
 */
async function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.sync.get(['settings'], (result) => {
      resolve(result.settings || {
        captureInterval: 500,
        similarityThreshold: 70,
        muteDelay: 1000,
        overrideDuration: 30000,
        showBadge: true
      });
    });
  });
}

/**
 * Get status of the active tab
 */
async function getActiveTabStatus() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) {
    return { error: 'No active tab' };
  }

  // Try to get status from content script
  try {
    const response = await chrome.tabs.sendMessage(tab.id, { type: 'GET_STATUS' });
    return { tabId: tab.id, ...response };
  } catch (error) {
    // Content script not loaded on this page
    return {
      tabId: tab.id,
      noContentScript: true,
      url: tab.url
    };
  }
}

/**
 * Send message to active tab's content script
 */
async function sendToActiveTab(payload) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) {
    return { error: 'No active tab' };
  }

  try {
    const response = await chrome.tabs.sendMessage(tab.id, payload);
    return response;
  } catch (error) {
    return { error: error.message };
  }
}

/**
 * Handle tab removal - clean up state
 */
chrome.tabs.onRemoved.addListener((tabId) => {
  tabStates.delete(tabId);
});

/**
 * Handle tab mute state changes (user manual action)
 */
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.mutedInfo !== undefined) {
    const state = tabStates.get(tabId);

    // If user manually unmuted and we were in muted state
    if (!changeInfo.mutedInfo.muted && state?.muted) {
      // Notify content script of manual override
      chrome.tabs.sendMessage(tabId, { type: 'MANUAL_UNMUTE' }).catch(() => {
        // Content script might not be loaded
      });
    }

    updateTabState(tabId, { muted: changeInfo.mutedInfo.muted });
  }
});
