/**
 * Region Selector Module
 * Provides UI for selecting a monitoring region on the video
 */

const RegionSelector = {
  overlay: null,
  selectionBox: null,
  isSelecting: false,
  startX: 0,
  startY: 0,
  currentRegion: null,
  onComplete: null,
  previewBox: null,
  // Store bound event handlers so we can remove them later
  _boundHandlers: null,

  /**
   * Start region selection mode
   * @param {Function} callback - Called with region when selection completes
   */
  start(callback) {
    this.onComplete = callback;
    this.createOverlay();
    this.attachEventListeners();
  },

  /**
   * Create the selection overlay
   */
  createOverlay() {
    // Remove any existing overlay
    this.cleanup();

    // Create main overlay
    this.overlay = document.createElement('div');
    this.overlay.id = 'stream-ad-muter-overlay';
    this.overlay.innerHTML = `
      <style>
        #stream-ad-muter-overlay {
          position: fixed;
          top: 0;
          left: 0;
          width: 100vw;
          height: 100vh;
          background: rgba(0, 0, 0, 0.3);
          cursor: crosshair;
          z-index: 2147483647;
          user-select: none;
        }
        #stream-ad-muter-selection {
          position: absolute;
          border: 2px dashed #00ff00;
          background: rgba(0, 255, 0, 0.1);
          pointer-events: none;
        }
        #stream-ad-muter-instructions {
          position: fixed;
          top: 20px;
          left: 50%;
          transform: translateX(-50%);
          background: rgba(0, 0, 0, 0.8);
          color: white;
          padding: 12px 24px;
          border-radius: 8px;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          font-size: 14px;
          z-index: 2147483648;
          text-align: center;
        }
        #stream-ad-muter-instructions strong {
          color: #00ff00;
        }
        #stream-ad-muter-confirm-dialog {
          position: fixed;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%);
          background: white;
          padding: 24px;
          border-radius: 12px;
          box-shadow: 0 4px 20px rgba(0,0,0,0.3);
          z-index: 2147483648;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          min-width: 300px;
        }
        #stream-ad-muter-confirm-dialog h3 {
          margin: 0 0 16px 0;
          color: #333;
        }
        #stream-ad-muter-confirm-dialog .preview {
          border: 1px solid #ddd;
          margin-bottom: 16px;
          max-width: 100%;
          max-height: 150px;
          object-fit: contain;
          display: block;
        }
        #stream-ad-muter-confirm-dialog .buttons {
          display: flex;
          gap: 12px;
          justify-content: flex-end;
        }
        #stream-ad-muter-confirm-dialog button {
          padding: 8px 16px;
          border: none;
          border-radius: 6px;
          cursor: pointer;
          font-size: 14px;
        }
        #stream-ad-muter-confirm-dialog .btn-confirm {
          background: #00aa00;
          color: white;
        }
        #stream-ad-muter-confirm-dialog .btn-cancel {
          background: #ddd;
          color: #333;
        }
        #stream-ad-muter-confirm-dialog .btn-retry {
          background: #0066cc;
          color: white;
        }
      </style>
      <div id="stream-ad-muter-instructions">
        <strong>Draw a rectangle</strong> around the area you want to monitor (e.g., network logo).<br>
        Press <strong>ESC</strong> to cancel.
      </div>
      <div id="stream-ad-muter-selection"></div>
    `;

    document.body.appendChild(this.overlay);
    this.selectionBox = this.overlay.querySelector('#stream-ad-muter-selection');
  },

  /**
   * Attach mouse event listeners
   */
  attachEventListeners() {
    // Store bound handlers so we can remove them later
    this._boundHandlers = {
      mousedown: this.handleMouseDown.bind(this),
      mousemove: this.handleMouseMove.bind(this),
      mouseup: this.handleMouseUp.bind(this),
      keydown: this.handleKeyDown.bind(this)
    };

    this.overlay.addEventListener('mousedown', this._boundHandlers.mousedown);
    this.overlay.addEventListener('mousemove', this._boundHandlers.mousemove);
    this.overlay.addEventListener('mouseup', this._boundHandlers.mouseup);
    document.addEventListener('keydown', this._boundHandlers.keydown);
  },

  /**
   * Handle mouse down - start selection
   */
  handleMouseDown(e) {
    this.isSelecting = true;
    this.startX = e.clientX;
    this.startY = e.clientY;
    this.selectionBox.style.left = e.clientX + 'px';
    this.selectionBox.style.top = e.clientY + 'px';
    this.selectionBox.style.width = '0px';
    this.selectionBox.style.height = '0px';
    this.selectionBox.style.display = 'block';
  },

  /**
   * Handle mouse move - update selection box
   */
  handleMouseMove(e) {
    if (!this.isSelecting) return;

    const width = e.clientX - this.startX;
    const height = e.clientY - this.startY;

    // Handle negative dimensions (dragging up/left)
    if (width < 0) {
      this.selectionBox.style.left = e.clientX + 'px';
      this.selectionBox.style.width = Math.abs(width) + 'px';
    } else {
      this.selectionBox.style.left = this.startX + 'px';
      this.selectionBox.style.width = width + 'px';
    }

    if (height < 0) {
      this.selectionBox.style.top = e.clientY + 'px';
      this.selectionBox.style.height = Math.abs(height) + 'px';
    } else {
      this.selectionBox.style.top = this.startY + 'px';
      this.selectionBox.style.height = height + 'px';
    }
  },

  /**
   * Handle mouse up - finish selection
   */
  handleMouseUp(e) {
    if (!this.isSelecting) return;
    this.isSelecting = false;

    const rect = this.selectionBox.getBoundingClientRect();

    // Minimum size check
    if (rect.width < 20 || rect.height < 20) {
      this.showError('Selection too small. Please draw a larger region.');
      return;
    }

    this.currentRegion = {
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height
    };

    this.showConfirmDialog();
  },

  /**
   * Handle keyboard events
   */
  handleKeyDown(e) {
    if (e.key === 'Escape') {
      this.cleanup();
      if (this.onComplete) {
        this.onComplete(null);
      }
    }
  },

  /**
   * Show error message
   */
  showError(message) {
    const instructions = this.overlay.querySelector('#stream-ad-muter-instructions');
    instructions.textContent = '';
    const errorSpan = document.createElement('span');
    errorSpan.style.color = '#ff6666';
    errorSpan.textContent = message;
    instructions.appendChild(errorSpan);
    instructions.appendChild(document.createElement('br'));
    instructions.appendChild(document.createTextNode('Try again or press ESC to cancel.'));
    setTimeout(() => {
      instructions.innerHTML = `
        <strong>Draw a rectangle</strong> around the area you want to monitor.<br>
        Press <strong>ESC</strong> to cancel.
      `;
    }, 2000);
  },

  /**
   * Show confirmation dialog with preview
   */
  async showConfirmDialog() {
    // Hide the instructions
    const instructions = this.overlay.querySelector('#stream-ad-muter-instructions');
    instructions.style.display = 'none';

    // Show loading state
    const loadingDialog = document.createElement('div');
    loadingDialog.id = 'stream-ad-muter-confirm-dialog';
    loadingDialog.innerHTML = `
      <h3>Capturing Preview...</h3>
      <p style="color: #666;">Please wait while we capture the selected region.</p>
    `;
    this.overlay.appendChild(loadingDialog);

    // Capture preview image using the new async method that handles DRM
    let previewDataURL = '';
    try {
      previewDataURL = await ImageComparator.captureRegionAsDataURL(this.currentRegion);
    } catch (error) {
      console.log('[AdMuter] Could not capture preview:', error);
    }

    // Remove loading dialog
    loadingDialog.remove();

    // Create actual dialog
    const dialog = document.createElement('div');
    dialog.id = 'stream-ad-muter-confirm-dialog';
    dialog.innerHTML = `
      <h3>Confirm Selection</h3>
      ${previewDataURL ? `<img class="preview" src="${previewDataURL}" alt="Selected region preview">` : '<p style="color: #666;">Preview not available</p>'}
      <p style="margin-bottom: 16px; color: #666; font-size: 13px;">
        Is this region showing <strong>LIVE content</strong> right now?<br>
        This will be used as the baseline to detect ads.
      </p>
      <div class="buttons">
        <button class="btn-cancel">Cancel</button>
        <button class="btn-retry">Retry</button>
        <button class="btn-confirm">Yes, Set as Baseline</button>
      </div>
    `;

    this.overlay.appendChild(dialog);

    // Button handlers
    dialog.querySelector('.btn-cancel').onclick = () => {
      this.cleanup();
      if (this.onComplete) {
        this.onComplete(null);
      }
    };

    dialog.querySelector('.btn-retry').onclick = () => {
      dialog.remove();
      instructions.style.display = 'block';
      this.selectionBox.style.display = 'none';
    };

    dialog.querySelector('.btn-confirm').onclick = () => {
      const result = {
        region: this.currentRegion,
        previewDataURL: previewDataURL
      };
      this.cleanup();
      if (this.onComplete) {
        this.onComplete(result);
      }
    };
  },

  /**
   * Clean up overlay and event listeners
   */
  cleanup() {
    // Remove keyboard listener using stored bound handler
    if (this._boundHandlers && this._boundHandlers.keydown) {
      document.removeEventListener('keydown', this._boundHandlers.keydown);
    }
    this._boundHandlers = null;

    if (this.overlay) {
      this.overlay.remove();
      this.overlay = null;
    }
    this.isSelecting = false;
    this.currentRegion = null;
  },

  /**
   * Show a persistent region indicator
   * @param {Object} region - The region to highlight
   */
  showRegionIndicator(region) {
    this.hideRegionIndicator();

    const indicator = document.createElement('div');
    indicator.id = 'stream-ad-muter-region-indicator';
    indicator.style.cssText = `
      position: fixed;
      left: ${region.x}px;
      top: ${region.y}px;
      width: ${region.width}px;
      height: ${region.height}px;
      border: 2px solid rgba(0, 255, 0, 0.5);
      background: rgba(0, 255, 0, 0.1);
      pointer-events: none;
      z-index: 2147483646;
      transition: border-color 0.3s;
    `;
    document.body.appendChild(indicator);

    // Auto-hide after 3 seconds
    setTimeout(() => {
      if (indicator.parentNode) {
        indicator.style.opacity = '0';
        indicator.style.transition = 'opacity 0.5s';
        setTimeout(() => indicator.remove(), 500);
      }
    }, 3000);
  },

  /**
   * Hide the region indicator
   */
  hideRegionIndicator() {
    const existing = document.getElementById('stream-ad-muter-region-indicator');
    if (existing) {
      existing.remove();
    }
  }
};

// Make available globally
if (typeof window !== 'undefined') {
  window.RegionSelector = RegionSelector;
}
