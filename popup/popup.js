/**
 * Stream Ad Muter - Popup Script
 * Handles popup UI interactions for any streaming site
 */

// DOM Elements
const elements = {
  // Views
  mainView: document.getElementById('mainView'),
  settingsView: document.getElementById('settingsView'),

  // Buttons
  settingsBtn: document.getElementById('settingsBtn'),
  backBtn: document.getElementById('backBtn'),
  selectRegionBtn: document.getElementById('selectRegionBtn'),
  showRegionBtn: document.getElementById('showRegionBtn'),
  clearRegionBtn: document.getElementById('clearRegionBtn'),
  setBaselineBtn: document.getElementById('setBaselineBtn'),
  enableSiteBtn: document.getElementById('enableSiteBtn'),
  addSiteBtn: document.getElementById('addSiteBtn'),

  // Site info
  siteNotEnabled: document.getElementById('siteNotEnabled'),
  siteInfo: document.getElementById('siteInfo'),
  currentSiteName: document.getElementById('currentSiteName'),
  currentDomain: document.getElementById('currentDomain'),
  newSiteInput: document.getElementById('newSiteInput'),
  enabledSitesList: document.getElementById('enabledSitesList'),

  // Status
  statusSection: document.getElementById('statusSection'),
  toggleSection: document.getElementById('toggleSection'),
  statusDot: document.getElementById('statusDot'),
  statusText: document.getElementById('statusText'),
  similarityDisplay: document.getElementById('similarityDisplay'),
  similarityValue: document.getElementById('similarityValue'),

  // Toggles
  enableToggle: document.getElementById('enableToggle'),

  // Previews
  regionSection: document.getElementById('regionSection'),
  regionPreview: document.getElementById('regionPreview'),
  baselineSection: document.getElementById('baselineSection'),
  baselinePreview: document.getElementById('baselinePreview'),

  // Settings
  captureInterval: document.getElementById('captureInterval'),
  captureIntervalValue: document.getElementById('captureIntervalValue'),
  similarityThreshold: document.getElementById('similarityThreshold'),
  similarityThresholdValue: document.getElementById('similarityThresholdValue'),
  muteDelay: document.getElementById('muteDelay'),
  muteDelayValue: document.getElementById('muteDelayValue'),
  overrideDuration: document.getElementById('overrideDuration'),
  overrideDurationValue: document.getElementById('overrideDurationValue'),
  showBadge: document.getElementById('showBadge')
};

// Current state
let currentStatus = null;
let currentTabId = null;
let currentDomain = null;
let isSiteEnabled = false;

/**
 * Initialize popup
 */
async function init() {
  attachEventListeners();
  await checkCurrentSite();
  await loadSettings();
}

/**
 * Attach event listeners
 */
function attachEventListeners() {
  // Navigation
  elements.settingsBtn.addEventListener('click', showSettings);
  elements.backBtn.addEventListener('click', hideSettings);

  // Enable toggle
  elements.enableToggle.addEventListener('change', handleEnableToggle);

  // Site controls
  elements.enableSiteBtn.addEventListener('click', handleEnableSite);
  elements.addSiteBtn.addEventListener('click', handleAddSite);
  elements.newSiteInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') handleAddSite();
  });

  // Region controls
  elements.selectRegionBtn.addEventListener('click', handleSelectRegion);
  elements.showRegionBtn.addEventListener('click', handleShowRegion);
  elements.clearRegionBtn.addEventListener('click', handleClearRegion);
  elements.setBaselineBtn.addEventListener('click', handleSetBaseline);

  // Settings sliders
  elements.captureInterval.addEventListener('input', handleSettingChange);
  elements.similarityThreshold.addEventListener('input', handleSettingChange);
  elements.muteDelay.addEventListener('input', handleSettingChange);
  elements.overrideDuration.addEventListener('input', handleSettingChange);
  elements.showBadge.addEventListener('change', handleSettingChange);
}

/**
 * Check current site and load appropriate UI
 */
async function checkCurrentSite() {
  try {
    // Get the active tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url) {
      showSiteNotEnabled('Unknown site');
      return;
    }

    currentTabId = tab.id;

    // Parse the domain
    try {
      const url = new URL(tab.url);
      currentDomain = url.hostname.replace(/^www\./, '');
    } catch (e) {
      showSiteNotEnabled('Invalid URL');
      return;
    }

    // Check if this site is enabled
    const siteStatus = await chrome.runtime.sendMessage({
      type: 'IS_SITE_ENABLED',
      domain: currentDomain
    });

    isSiteEnabled = siteStatus.enabled;

    if (!isSiteEnabled) {
      showSiteNotEnabled(currentDomain);
      return;
    }

    // Site is enabled, try to get status from content script
    await loadStatus();
  } catch (error) {
    console.error('Error checking current site:', error);
    showSiteNotEnabled('Error checking site');
  }
}

/**
 * Load current status from content script
 */
async function loadStatus() {
  try {
    const response = await chrome.runtime.sendMessage({ type: 'GET_ACTIVE_TAB_STATUS' });

    if (response.error || response.noContentScript) {
      // Content script not loaded, try to inject it
      const injectResult = await chrome.runtime.sendMessage({
        type: 'INJECT_CONTENT_SCRIPTS',
        tabId: currentTabId
      });

      if (injectResult.success) {
        // Wait a moment for scripts to initialize, then try again
        await new Promise(resolve => setTimeout(resolve, 500));
        const retryResponse = await chrome.runtime.sendMessage({ type: 'GET_ACTIVE_TAB_STATUS' });

        if (retryResponse.error) {
          showSiteEnabled(currentDomain);
          showNoContentScript();
          return;
        }

        currentStatus = retryResponse;
        updateUI(retryResponse);
      } else {
        showSiteEnabled(currentDomain);
        showNoContentScript();
      }
      return;
    }

    currentStatus = response;
    showSiteEnabled(currentDomain);
    updateUI(response);
  } catch (error) {
    console.error('Error loading status:', error);
    showSiteEnabled(currentDomain);
    showNoContentScript();
  }
}

/**
 * Show site not enabled UI
 */
function showSiteNotEnabled(domain) {
  elements.siteNotEnabled.classList.remove('hidden');
  elements.currentSiteName.textContent = domain;
  elements.siteInfo.classList.add('hidden');
  elements.statusSection.classList.add('hidden');
  elements.toggleSection.classList.add('hidden');
  elements.regionSection.classList.add('hidden');
  elements.baselineSection.classList.add('hidden');
}

/**
 * Show site enabled UI
 */
function showSiteEnabled(domain) {
  elements.siteNotEnabled.classList.add('hidden');
  elements.siteInfo.classList.remove('hidden');
  elements.currentDomain.textContent = domain;
  elements.statusSection.classList.remove('hidden');
  elements.toggleSection.classList.remove('hidden');
  elements.regionSection.classList.remove('hidden');
}

/**
 * Show message when content script isn't loaded
 */
function showNoContentScript() {
  elements.statusText.textContent = 'Refresh page to activate';
  elements.statusDot.className = 'status-dot disabled';
}

/**
 * Load settings from storage
 */
async function loadSettings() {
  return new Promise((resolve) => {
    chrome.storage.sync.get(['settings'], (result) => {
      const settings = result.settings || {};

      // Populate settings UI
      elements.captureInterval.value = settings.captureInterval || 500;
      elements.captureIntervalValue.textContent = `${settings.captureInterval || 500}ms`;

      elements.similarityThreshold.value = settings.similarityThreshold || 70;
      elements.similarityThresholdValue.textContent = `${settings.similarityThreshold || 70}%`;

      elements.muteDelay.value = settings.muteDelay || 1000;
      elements.muteDelayValue.textContent = `${(settings.muteDelay || 1000) / 1000}s`;

      elements.overrideDuration.value = settings.overrideDuration || 30000;
      elements.overrideDurationValue.textContent = `${(settings.overrideDuration || 30000) / 1000}s`;

      elements.showBadge.checked = settings.showBadge !== false;

      resolve();
    });
  });
}

/**
 * Load enabled sites list
 */
async function loadEnabledSites() {
  const response = await chrome.runtime.sendMessage({ type: 'GET_ENABLED_SITES' });
  const sites = response || [];

  elements.enabledSitesList.innerHTML = '';

  sites.forEach(site => {
    const siteItem = document.createElement('div');
    siteItem.className = 'site-item';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'site-name';
    nameSpan.textContent = site;

    const removeBtn = document.createElement('button');
    removeBtn.className = 'btn btn-small btn-danger remove-site-btn';
    removeBtn.textContent = 'Remove';
    removeBtn.addEventListener('click', async () => {
      await chrome.runtime.sendMessage({ type: 'TOGGLE_SITE', domain: site, enabled: false });
      await loadEnabledSites();
    });

    siteItem.appendChild(nameSpan);
    siteItem.appendChild(removeBtn);
    elements.enabledSitesList.appendChild(siteItem);
  });
}

/**
 * Update UI based on status
 */
function updateUI(status) {
  // Enable toggle
  elements.enableToggle.checked = status.enabled;

  // Status display
  updateStatusDisplay(status.status, status.lastSimilarity);

  // Region controls
  if (status.hasRegion) {
    elements.showRegionBtn.disabled = false;
    elements.clearRegionBtn.disabled = false;
    elements.selectRegionBtn.textContent = 'Change Region';

    // Show region dimensions
    const region = status.region;
    elements.regionPreview.innerHTML = `
      <div class="region-info">
        <span class="region-dimensions">${Math.round(region.width)} x ${Math.round(region.height)}</span>
        <span class="region-hint">Click "Show" to highlight on page</span>
      </div>
    `;
  } else {
    elements.showRegionBtn.disabled = true;
    elements.clearRegionBtn.disabled = true;
    elements.selectRegionBtn.textContent = 'Select Region';
    elements.regionPreview.innerHTML = '<span class="no-region">No region selected</span>';
  }

  // Baseline section
  if (status.hasRegion) {
    elements.baselineSection.classList.remove('hidden');

    if (status.baselinePreview) {
      elements.baselinePreview.innerHTML = `<img src="${status.baselinePreview}" alt="Baseline">`;
    } else {
      elements.baselinePreview.innerHTML = '<span class="no-baseline">No baseline set</span>';
    }
  } else {
    elements.baselineSection.classList.add('hidden');
  }

  // Similarity display
  if (status.monitoring && status.lastSimilarity > 0) {
    elements.similarityDisplay.classList.remove('hidden');
    elements.similarityValue.textContent = Math.round(status.lastSimilarity);
  } else {
    elements.similarityDisplay.classList.add('hidden');
  }
}

/**
 * Update status display
 */
function updateStatusDisplay(status, similarity) {
  // Reset classes
  elements.statusDot.className = 'status-dot';

  let statusText = '';
  let dotClass = '';

  switch (status) {
    case 'monitoring':
      statusText = 'Monitoring for ads...';
      dotClass = 'monitoring';
      break;
    case 'ad_detected':
      statusText = 'Ad detected - muting soon...';
      dotClass = 'ad-detected';
      break;
    case 'muted':
      statusText = 'Muted (ad playing)';
      dotClass = 'muted';
      break;
    case 'disabled':
      statusText = 'Disabled';
      dotClass = 'disabled';
      break;
    case 'no_region':
      statusText = 'Select a region to start';
      dotClass = 'no-region';
      break;
    default:
      statusText = 'Ready';
      dotClass = 'disabled';
  }

  elements.statusDot.classList.add(dotClass);
  elements.statusText.textContent = statusText;
}

/**
 * Show settings view
 */
async function showSettings() {
  elements.mainView.classList.add('hidden');
  elements.settingsView.classList.remove('hidden');
  await loadEnabledSites();
}

/**
 * Hide settings view
 */
function hideSettings() {
  elements.settingsView.classList.add('hidden');
  elements.mainView.classList.remove('hidden');
}

/**
 * Handle enable site button click
 */
async function handleEnableSite() {
  if (!currentDomain) return;

  // Request host permission (no-op for pre-configured sites, prompts for custom)
  const granted = await requestSitePermission(currentDomain);
  if (!granted) return;

  await chrome.runtime.sendMessage({
    type: 'TOGGLE_SITE',
    domain: currentDomain,
    enabled: true
  });

  // Inject content scripts
  await chrome.runtime.sendMessage({
    type: 'INJECT_CONTENT_SCRIPTS',
    tabId: currentTabId
  });

  // Reload the popup to show the new state
  isSiteEnabled = true;
  await loadStatus();
}

/**
 * Handle add site button click
 */
async function handleAddSite() {
  const site = elements.newSiteInput.value.trim().toLowerCase();
  if (!site) return;

  // Basic validation
  if (!site.includes('.') || site.includes(' ')) {
    alert('Please enter a valid domain (e.g., example.com)');
    return;
  }

  // Remove any protocol or path
  const cleanSite = site.replace(/^(https?:\/\/)?(www\.)?/, '').split('/')[0];

  // Request host permission (Chrome will prompt the user for custom sites)
  const granted = await requestSitePermission(cleanSite);
  if (!granted) return;

  await chrome.runtime.sendMessage({
    type: 'TOGGLE_SITE',
    domain: cleanSite,
    enabled: true
  });

  elements.newSiteInput.value = '';
  await loadEnabledSites();
}

/**
 * Handle enable toggle change
 */
async function handleEnableToggle() {
  const enabled = elements.enableToggle.checked;

  // Save to storage
  chrome.storage.sync.set({ enabled });

  // Send to content script
  await sendToTab({ type: 'SET_ENABLED', enabled });

  // Refresh status
  await loadStatus();
}

/**
 * Handle select region button
 */
async function handleSelectRegion() {
  await sendToTab({ type: 'START_REGION_SELECT' });
  window.close(); // Close popup to allow selection
}

/**
 * Handle show region button
 */
async function handleShowRegion() {
  await sendToTab({ type: 'SHOW_REGION' });
}

/**
 * Handle clear region button
 */
async function handleClearRegion() {
  if (confirm('Clear the monitoring region and baseline?')) {
    await sendToTab({ type: 'CLEAR_REGION' });
    await loadStatus();
  }
}

/**
 * Handle set baseline button
 */
async function handleSetBaseline() {
  await sendToTab({ type: 'SET_BASELINE' });

  // Wait a moment then refresh
  setTimeout(loadStatus, 500);
}

/**
 * Handle setting change
 */
function handleSettingChange(event) {
  const settings = {
    captureInterval: parseInt(elements.captureInterval.value),
    similarityThreshold: parseInt(elements.similarityThreshold.value),
    muteDelay: parseInt(elements.muteDelay.value),
    overrideDuration: parseInt(elements.overrideDuration.value),
    showBadge: elements.showBadge.checked
  };

  // Update display values
  elements.captureIntervalValue.textContent = `${settings.captureInterval}ms`;
  elements.similarityThresholdValue.textContent = `${settings.similarityThreshold}%`;
  elements.muteDelayValue.textContent = `${settings.muteDelay / 1000}s`;
  elements.overrideDurationValue.textContent = `${settings.overrideDuration / 1000}s`;

  // Save to storage
  chrome.storage.sync.set({ settings });

  // Send to content script
  sendToTab({ type: 'UPDATE_SETTINGS', settings });
}

/**
 * Request host permission for a domain.
 * Must be called from a user gesture (click handler).
 * For pre-configured sites that already have host_permissions in manifest,
 * chrome.permissions.contains() returns true and no prompt is shown.
 * @param {string} domain - e.g., "example.com"
 * @returns {Promise<boolean>}
 */
async function requestSitePermission(domain) {
  const origins = [`https://*.${domain}/*`, `http://*.${domain}/*`];

  // Check if already granted (pre-configured sites will pass here)
  const hasPermission = await chrome.permissions.contains({ origins });
  if (hasPermission) {
    return true;
  }

  // Request permission - Chrome will show a prompt to the user
  try {
    return await chrome.permissions.request({ origins });
  } catch (error) {
    console.error('Permission request failed:', error);
    return false;
  }
}

/**
 * Send message to active tab's content script
 */
async function sendToTab(payload) {
  return chrome.runtime.sendMessage({ type: 'SEND_TO_TAB', payload });
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', init);
