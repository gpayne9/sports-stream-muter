/**
 * Stream Ad Muter - Content Script
 * Main controller for monitoring and detecting ads
 * Works on any streaming site (ESPN, Hulu, YouTube TV, etc.)
 */

(function() {
  'use strict';

  // Guard against duplicate injection
  if (window.__streamAdMuterLoaded) return;
  window.__streamAdMuterLoaded = true;

  // State management
  const state = {
    enabled: false,
    monitoring: false,
    region: null,
    baselineHash: null,
    baselineImageData: null,
    settings: {
      captureInterval: 500,
      similarityThreshold: 70,
      muteDelay: 1000,
      overrideDuration: 30000,
      showBadge: true
    },
    currentStatus: 'disabled', // disabled, no_region, monitoring, ad_detected, muted
    monitoringInterval: null,
    muteTimeout: null,
    manualOverrideUntil: 0,
    lastSimilarity: 0,
    consecutiveAdFrames: 0,
    consecutiveLiveFrames: 0
  };

  // Debounce constants
  const FRAMES_TO_CONFIRM_AD = 3;
  const FRAMES_TO_CONFIRM_LIVE = 2;

  // Minimum capture interval when using DRM fallback (must be > 500ms to avoid rate limits)
  const MIN_FALLBACK_CAPTURE_INTERVAL = 750;

  // Track if tab is visible
  let isTabVisible = !document.hidden;

  /**
   * Initialize the content script
   */
  async function init() {
    console.log('[AdMuter] Content script initialized on', window.location.hostname);

    // Load saved settings and region for this domain
    await loadSettings();

    // Listen for messages from popup/background
    chrome.runtime.onMessage.addListener(handleMessage);

    // Listen for visibility changes to pause monitoring when tab is hidden
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // If we have a region and extension is enabled, start monitoring
    if (state.enabled && state.region && state.baselineHash) {
      startMonitoring();
    }

    // Notify background script that content script is ready
    chrome.runtime.sendMessage({ type: 'CONTENT_SCRIPT_READY' });
  }

  /**
   * Load settings from Chrome storage
   */
  async function loadSettings() {
    return new Promise((resolve) => {
      const domain = getDomain();
      // Load small settings from sync storage
      chrome.storage.sync.get(['enabled', 'settings'], (syncResult) => {
        state.enabled = syncResult.enabled !== false; // Default to true

        if (syncResult.settings) {
          state.settings = { ...state.settings, ...syncResult.settings };
        }

        // Load large data (region, baseline) from local storage
        chrome.storage.local.get([`region_${domain}`, `baseline_${domain}`], (localResult) => {
          if (localResult[`region_${domain}`]) {
            state.region = localResult[`region_${domain}`];
          }

          if (localResult[`baseline_${domain}`]) {
            // Load baseline hash - image data will be reconstructed if needed
            state.baselineHash = localResult[`baseline_${domain}`].hash;
            state.baselineDataURL = localResult[`baseline_${domain}`].dataURL;
          }

          console.log('[AdMuter] Loaded settings:', {
            enabled: state.enabled,
            hasRegion: !!state.region,
            hasBaseline: !!state.baselineHash
          });

          resolve();
        });
      });
    });
  }

  /**
   * Get the current domain
   */
  function getDomain() {
    return window.location.hostname.replace('www.', '');
  }

  /**
   * Handle messages from popup or background script
   */
  function handleMessage(message, sender, sendResponse) {
    console.log('[AdMuter] Received message:', message.type);

    switch (message.type) {
      case 'GET_STATUS':
        sendResponse(getStatus());
        break;

      case 'SET_ENABLED':
        state.enabled = message.enabled;
        if (state.enabled && state.region && state.baselineHash) {
          startMonitoring();
        } else {
          stopMonitoring();
        }
        updateStatus();
        sendResponse({ success: true });
        break;

      case 'START_REGION_SELECT':
        startRegionSelection();
        sendResponse({ success: true });
        break;

      case 'SET_BASELINE':
        captureBaseline();
        sendResponse({ success: true });
        break;

      case 'CLEAR_REGION':
        clearRegion();
        sendResponse({ success: true });
        break;

      case 'UPDATE_SETTINGS':
        state.settings = { ...state.settings, ...message.settings };
        saveSettings();
        if (state.monitoring) {
          // Restart monitoring with new settings
          stopMonitoring();
          startMonitoring();
        }
        sendResponse({ success: true });
        break;

      case 'SHOW_REGION':
        if (state.region) {
          RegionSelector.showRegionIndicator(state.region);
        }
        sendResponse({ success: true });
        break;

      case 'MANUAL_UNMUTE':
        // User manually unmuted, set override period
        state.manualOverrideUntil = Date.now() + state.settings.overrideDuration;
        // Cancel any pending mute
        if (state.muteTimeout) {
          clearTimeout(state.muteTimeout);
          state.muteTimeout = null;
        }
        // Reset detection counters and restore monitoring status
        state.consecutiveAdFrames = 0;
        state.consecutiveLiveFrames = 0;
        if (state.monitoring) {
          state.currentStatus = 'monitoring';
        }
        updateStatus();
        sendResponse({ success: true });
        break;

      case 'PING':
        // Health check - used to see if content scripts are injected
        sendResponse({ pong: true });
        break;

      default:
        sendResponse({ error: 'Unknown message type' });
    }

    return true; // Keep channel open for async response
  }

  /**
   * Get current status for popup
   */
  function getStatus() {
    return {
      enabled: state.enabled,
      monitoring: state.monitoring,
      hasRegion: !!state.region,
      hasBaseline: !!state.baselineHash,
      region: state.region,
      status: state.currentStatus,
      lastSimilarity: state.lastSimilarity,
      settings: state.settings,
      baselinePreview: state.baselineDataURL || null
    };
  }

  /**
   * Start region selection mode
   */
  function startRegionSelection() {
    stopMonitoring();

    RegionSelector.start((result) => {
      if (result) {
        state.region = result.region;

        // Save region to local storage (can be large)
        const domain = getDomain();
        chrome.storage.local.set({ [`region_${domain}`]: state.region });

        // Capture baseline immediately
        captureBaseline();
      }

      updateStatus();
    });
  }

  /**
   * Capture current region as baseline
   */
  async function captureBaseline() {
    if (!state.region) {
      console.log('[AdMuter] Cannot capture baseline: no region selected');
      return;
    }

    console.log('[AdMuter] Capturing baseline for region:', state.region);

    // Try to capture using the fallback-aware method
    let imageData = null;
    let dataURL = null;

    // First try direct canvas capture
    const video = ImageComparator.findVideoElement();
    if (video) {
      const videoRect = video.getBoundingClientRect();
      const videoRelativeRegion = {
        x: state.region.x - videoRect.left,
        y: state.region.y - videoRect.top,
        width: state.region.width,
        height: state.region.height
      };

      imageData = ImageComparator.captureRegion(videoRelativeRegion);
    }

    // If canvas capture failed or returned black (DRM), use tab capture fallback
    if (!imageData || ImageComparator.useFallback) {
      console.log('[AdMuter] Using tab capture fallback for baseline');
      try {
        dataURL = await ImageComparator.captureRegionAsDataURL(state.region);
        if (dataURL) {
          imageData = await ImageComparator.dataURLToImageData(dataURL);
        }
      } catch (error) {
        console.error('[AdMuter] Fallback capture failed:', error);
      }
    } else {
      // Canvas capture succeeded, convert to data URL
      dataURL = ImageComparator.imageDataToDataURL(imageData);
    }

    if (!imageData) {
      console.log('[AdMuter] Failed to capture baseline image');
      notifyBackground('BASELINE_ERROR', { error: 'Could not capture video frame' });
      return;
    }

    // Compute hash and store
    state.baselineHash = PerceptualHash.compute(imageData, 8);
    state.baselineImageData = imageData;
    state.baselineDataURL = dataURL;

    // Save to local storage (baseline images can be large)
    const domain = getDomain();
    chrome.storage.local.set({
      [`baseline_${domain}`]: {
        hash: state.baselineHash,
        dataURL: state.baselineDataURL
      }
    });

    console.log('[AdMuter] Baseline captured:', state.baselineHash);
    notifyBackground('BASELINE_SET', { hash: state.baselineHash });

    // Start monitoring if enabled
    if (state.enabled) {
      startMonitoring();
    }

    updateStatus();
  }

  /**
   * Clear saved region and baseline
   */
  function clearRegion() {
    stopMonitoring();

    state.region = null;
    state.baselineHash = null;
    state.baselineImageData = null;
    state.baselineDataURL = null;

    const domain = getDomain();
    chrome.storage.local.remove([`region_${domain}`, `baseline_${domain}`]);

    updateStatus();
  }

  /**
   * Start monitoring for ads
   */
  function startMonitoring() {
    if (state.monitoringInterval) {
      return; // Already monitoring
    }

    if (!state.region || !state.baselineHash) {
      console.log('[AdMuter] Cannot start monitoring: missing region or baseline');
      return;
    }

    // Determine effective capture interval
    // When using DRM fallback, enforce minimum interval to avoid Chrome rate limits
    let effectiveInterval = state.settings.captureInterval;
    if (ImageComparator.useFallback && effectiveInterval < MIN_FALLBACK_CAPTURE_INTERVAL) {
      effectiveInterval = MIN_FALLBACK_CAPTURE_INTERVAL;
      console.log('[AdMuter] DRM fallback mode: increasing capture interval to', effectiveInterval, 'ms to avoid rate limits');
    }

    console.log('[AdMuter] Starting monitoring with interval:', effectiveInterval);
    state.monitoring = true;
    state.currentStatus = 'monitoring';
    state.consecutiveAdFrames = 0;
    state.consecutiveLiveFrames = 0;
    state.manualOverrideUntil = 0; // Clear any manual override on fresh start

    // Load baseline image data if needed
    if (!state.baselineImageData && state.baselineDataURL) {
      ImageComparator.dataURLToImageData(state.baselineDataURL).then(imageData => {
        state.baselineImageData = imageData;
      });
    }

    state.monitoringInterval = setInterval(checkFrame, effectiveInterval);
    notifyBackground('MONITORING_STARTED');
    updateStatus();
  }

  /**
   * Stop monitoring
   */
  function stopMonitoring() {
    if (state.monitoringInterval) {
      clearInterval(state.monitoringInterval);
      state.monitoringInterval = null;
    }

    if (state.muteTimeout) {
      clearTimeout(state.muteTimeout);
      state.muteTimeout = null;
    }

    state.monitoring = false;
    state.currentStatus = state.enabled ? (state.region ? 'disabled' : 'no_region') : 'disabled';

    notifyBackground('MONITORING_STOPPED');
    updateStatus();
  }

  /**
   * Check current frame against baseline
   */
  async function checkFrame() {
    // Skip checking when tab is not visible to avoid false positives
    if (!isTabVisible) {
      return;
    }

    if (!state.baselineImageData || !state.region) {
      return;
    }

    let currentImageData = null;

    // Try canvas capture first if we're not using fallback
    if (!ImageComparator.useFallback) {
      const video = ImageComparator.findVideoElement();
      if (video) {
        const videoRect = video.getBoundingClientRect();
        const videoRelativeRegion = {
          x: state.region.x - videoRect.left,
          y: state.region.y - videoRect.top,
          width: state.region.width,
          height: state.region.height
        };
        currentImageData = ImageComparator.captureRegion(videoRelativeRegion);

        // If we just switched to fallback mode, restart monitoring with appropriate interval
        if (ImageComparator.useFallback && state.settings.captureInterval < MIN_FALLBACK_CAPTURE_INTERVAL) {
          console.log('[AdMuter] Detected DRM, restarting with slower interval');
          stopMonitoring();
          startMonitoring();
          return;
        }
      }
    }

    // Use fallback if needed
    if (!currentImageData && ImageComparator.useFallback) {
      try {
        currentImageData = await ImageComparator.captureRegionWithFallback(state.region);
      } catch (error) {
        console.error('[AdMuter] Fallback capture failed during monitoring:', error);
        return;
      }
    }

    if (!currentImageData) {
      // Could be rate-limited, just skip this frame
      return;
    }

    // Compute only the current frame hash; reuse cached baseline hash
    const currentHash = PerceptualHash.compute(currentImageData, 8);
    const similarity = PerceptualHash.similarity(currentHash, state.baselineHash);

    state.lastSimilarity = similarity;
    const isLiveContent = similarity >= state.settings.similarityThreshold;

    // Debounce detection using consecutive frame counts
    if (isLiveContent) {
      state.consecutiveLiveFrames++;
      state.consecutiveAdFrames = 0;
    } else {
      state.consecutiveAdFrames++;
      state.consecutiveLiveFrames = 0;
    }

    // Check for manual override
    if (Date.now() < state.manualOverrideUntil) {
      return;
    }

    // Detect ad (enough consecutive non-matching frames)
    if (state.consecutiveAdFrames >= FRAMES_TO_CONFIRM_AD && state.currentStatus !== 'muted') {
      console.log('[AdMuter] Ad detected! Similarity:', similarity);
      state.currentStatus = 'ad_detected';

      // Schedule mute after delay
      if (!state.muteTimeout) {
        state.muteTimeout = setTimeout(() => {
          muteTab();
          state.muteTimeout = null;
        }, state.settings.muteDelay);
      }

      updateStatus();
    }

    // Detect return to live (enough consecutive matching frames)
    if (state.consecutiveLiveFrames >= FRAMES_TO_CONFIRM_LIVE &&
        (state.currentStatus === 'ad_detected' || state.currentStatus === 'muted')) {
      console.log('[AdMuter] Live content returned! Similarity:', similarity);

      // Cancel pending mute
      if (state.muteTimeout) {
        clearTimeout(state.muteTimeout);
        state.muteTimeout = null;
      }

      // Unmute immediately
      unmuteTab();
      state.currentStatus = 'monitoring';
      updateStatus();
    }
  }

  /**
   * Mute the current tab
   */
  function muteTab() {
    state.currentStatus = 'muted';
    notifyBackground('MUTE_TAB');
    updateStatus();
  }

  /**
   * Unmute the current tab
   */
  function unmuteTab() {
    notifyBackground('UNMUTE_TAB');
    updateStatus();
  }

  /**
   * Send message to background script
   */
  function notifyBackground(type, data = {}) {
    chrome.runtime.sendMessage({ type, ...data });
  }

  /**
   * Update status badge and notify popup
   */
  function updateStatus() {
    notifyBackground('STATUS_UPDATE', {
      status: state.currentStatus,
      similarity: state.lastSimilarity,
      monitoring: state.monitoring
    });
  }

  /**
   * Save settings to storage
   */
  function saveSettings() {
    chrome.storage.sync.set({ settings: state.settings });
  }

  /**
   * Handle tab visibility changes
   * Pause monitoring when tab is hidden to avoid false positives
   */
  function handleVisibilityChange() {
    isTabVisible = !document.hidden;
    console.log('[AdMuter] Tab visibility changed:', isTabVisible ? 'visible' : 'hidden');
  }

  // Initialize when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
