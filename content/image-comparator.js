/**
 * Image Comparator Module
 * Handles capturing and comparing video frame regions
 */

const ImageComparator = {
  canvas: null,
  ctx: null,
  useFallback: false, // Track if we need to use tab capture fallback

  /**
   * Initialize the comparator with a canvas
   */
  init() {
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    }
  },

  /**
   * Check if ImageData is essentially black (DRM protection indicator)
   * @param {ImageData} imageData
   * @returns {boolean}
   */
  isBlackImage(imageData) {
    const data = imageData.data;
    let totalBrightness = 0;
    const sampleSize = Math.min(1000, data.length / 4);
    const step = Math.floor(data.length / 4 / sampleSize);

    for (let i = 0; i < data.length; i += step * 4) {
      // Calculate brightness (average of RGB)
      totalBrightness += (data[i] + data[i + 1] + data[i + 2]) / 3;
    }

    const avgBrightness = totalBrightness / sampleSize;
    // If average brightness is very low (< 5), it's likely a black frame from DRM
    return avgBrightness < 5;
  },

  /**
   * Find the video element on the page
   * @returns {HTMLVideoElement|null}
   */
  findVideoElement() {
    // Try various selectors common on streaming sites
    const selectors = [
      'video',
      '.video-player video',
      '#espnPlayer video',
      '[data-testid="video-player"] video',
      '.media-player video'
    ];

    for (const selector of selectors) {
      const video = document.querySelector(selector);
      if (video && video.videoWidth > 0) {
        return video;
      }
    }

    // Fallback: find any playing video
    const videos = document.querySelectorAll('video');
    for (const video of videos) {
      if (video.videoWidth > 0 && !video.paused) {
        return video;
      }
    }

    return videos[0] || null;
  },

  /**
   * Capture a region from the video element
   * @param {Object} region - { x, y, width, height } relative to video
   * @returns {ImageData|null}
   */
  captureRegion(region) {
    this.init();

    const video = this.findVideoElement();
    if (!video || video.videoWidth === 0) {
      console.log('[AdMuter] No video element found or video not ready');
      return null;
    }

    try {
      // Calculate actual pixel coordinates based on video dimensions
      const videoRect = video.getBoundingClientRect();
      const scaleX = video.videoWidth / videoRect.width;
      const scaleY = video.videoHeight / videoRect.height;

      const captureX = Math.round(region.x * scaleX);
      const captureY = Math.round(region.y * scaleY);
      const captureWidth = Math.round(region.width * scaleX);
      const captureHeight = Math.round(region.height * scaleY);

      // Ensure dimensions are valid
      if (captureWidth <= 0 || captureHeight <= 0) {
        console.log('[AdMuter] Invalid capture dimensions');
        return null;
      }

      // Set canvas size to match capture region
      this.canvas.width = captureWidth;
      this.canvas.height = captureHeight;

      // Draw the video region to canvas
      this.ctx.drawImage(
        video,
        captureX, captureY, captureWidth, captureHeight,
        0, 0, captureWidth, captureHeight
      );

      // Get image data
      const imageData = this.ctx.getImageData(0, 0, captureWidth, captureHeight);

      // Check if it's a black frame (DRM protection)
      if (this.isBlackImage(imageData)) {
        console.log('[AdMuter] Black frame detected (DRM), need to use tab capture fallback');
        this.useFallback = true;
        return null;
      }

      return imageData;
    } catch (error) {
      // DRM-protected content will throw a SecurityError
      if (error.name === 'SecurityError') {
        console.log('[AdMuter] Cannot capture DRM-protected video, falling back to tab capture');
        this.useFallback = true;
        return null;
      }
      console.error('[AdMuter] Error capturing region:', error);
      return null;
    }
  },

  /**
   * Capture region using chrome.tabs.captureVisibleTab (via background script)
   * Used as fallback for DRM-protected content
   * @param {Object} region - { x, y, width, height } viewport coordinates
   * @returns {Promise<ImageData|null>}
   */
  async captureRegionWithFallback(region) {
    // Skip canvas attempt if we already know DRM fallback is needed
    if (!this.useFallback) {
      const canvasResult = this.captureRegion(region);
      if (canvasResult && !this.useFallback) {
        return canvasResult;
      }
    }

    // Use tab capture fallback
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'CAPTURE_VISIBLE_TAB',
        region: region
      });

      if (!response) {
        console.error('[AdMuter] Tab capture failed: no response');
        return null;
      }

      // Handle rate limiting - just skip this frame
      if (response.rateLimited) {
        // Don't log every time to avoid spam
        return null;
      }

      if (!response.success) {
        console.error('[AdMuter] Tab capture failed:', response.error);
        return null;
      }

      // Crop the screenshot to the selected region
      return await this.cropScreenshot(response.dataUrl, region);
    } catch (error) {
      console.error('[AdMuter] Error with tab capture fallback:', error);
      return null;
    }
  },

  /**
   * Crop a screenshot data URL to a specific region
   * @param {string} dataUrl - Full screenshot as data URL
   * @param {Object} region - { x, y, width, height } viewport coordinates
   * @returns {Promise<ImageData>}
   */
  async cropScreenshot(dataUrl, region) {
    return new Promise((resolve, reject) => {
      this.init();
      const img = new Image();
      img.onload = () => {
        // Account for device pixel ratio
        const dpr = window.devicePixelRatio || 1;

        const cropX = Math.round(region.x * dpr);
        const cropY = Math.round(region.y * dpr);
        const cropWidth = Math.round(region.width * dpr);
        const cropHeight = Math.round(region.height * dpr);

        this.canvas.width = cropWidth;
        this.canvas.height = cropHeight;

        this.ctx.drawImage(
          img,
          cropX, cropY, cropWidth, cropHeight,
          0, 0, cropWidth, cropHeight
        );

        resolve(this.ctx.getImageData(0, 0, cropWidth, cropHeight));
      };
      img.onerror = reject;
      img.src = dataUrl;
    });
  },

  /**
   * Get data URL from tab capture for a region (for preview/baseline)
   * @param {Object} region - { x, y, width, height } viewport coordinates
   * @returns {Promise<string|null>}
   */
  async captureRegionAsDataURL(region) {
    // Try canvas first
    this.init();
    const video = this.findVideoElement();

    if (video) {
      const videoRect = video.getBoundingClientRect();
      const scaleX = video.videoWidth / videoRect.width;
      const scaleY = video.videoHeight / videoRect.height;

      const relativeX = region.x - videoRect.left;
      const relativeY = region.y - videoRect.top;

      const captureWidth = Math.round(region.width * scaleX);
      const captureHeight = Math.round(region.height * scaleY);

      if (captureWidth > 0 && captureHeight > 0) {
        try {
          this.canvas.width = captureWidth;
          this.canvas.height = captureHeight;

          this.ctx.drawImage(
            video,
            Math.max(0, relativeX * scaleX),
            Math.max(0, relativeY * scaleY),
            captureWidth,
            captureHeight,
            0, 0,
            captureWidth,
            captureHeight
          );

          const imageData = this.ctx.getImageData(0, 0, captureWidth, captureHeight);

          // Check if black (DRM)
          if (!this.isBlackImage(imageData)) {
            return this.canvas.toDataURL('image/png');
          }
        } catch (e) {
          // Fall through to tab capture
        }
      }
    }

    // Fallback to tab capture
    console.log('[AdMuter] Using tab capture for preview');
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'CAPTURE_VISIBLE_TAB',
        region: region
      });

      if (!response || !response.success) {
        return null;
      }

      // Crop and return as data URL
      const imageData = await this.cropScreenshot(response.dataUrl, region);
      this.canvas.width = imageData.width;
      this.canvas.height = imageData.height;
      this.ctx.putImageData(imageData, 0, 0);
      return this.canvas.toDataURL('image/png');
    } catch (error) {
      console.error('[AdMuter] Error capturing preview:', error);
      return null;
    }
  },

  /**
   * Convert ImageData to a data URL for storage
   * @param {ImageData} imageData
   * @returns {string}
   */
  imageDataToDataURL(imageData) {
    this.init();
    this.canvas.width = imageData.width;
    this.canvas.height = imageData.height;
    this.ctx.putImageData(imageData, 0, 0);
    return this.canvas.toDataURL('image/png', 0.8);
  },

  /**
   * Convert a data URL back to ImageData
   * @param {string} dataURL
   * @returns {Promise<ImageData>}
   */
  dataURLToImageData(dataURL) {
    return new Promise((resolve, reject) => {
      this.init();
      const img = new Image();
      img.onload = () => {
        this.canvas.width = img.width;
        this.canvas.height = img.height;
        this.ctx.drawImage(img, 0, 0);
        resolve(this.ctx.getImageData(0, 0, img.width, img.height));
      };
      img.onerror = reject;
      img.src = dataURL;
    });
  },

  /**
   * Compare current region to baseline
   * @param {Object} region - Region coordinates
   * @param {ImageData} baseline - Baseline image data
   * @param {number} hashSize - Size of perceptual hash (default 8)
   * @returns {Object} { similarity, isMatch, currentHash }
   */
  compareToBaseline(region, baseline, hashSize = 8) {
    const current = this.captureRegion(region);
    if (!current) {
      return { similarity: 0, isMatch: false, error: 'capture_failed' };
    }

    const similarity = PerceptualHash.compareImages(current, baseline, hashSize);
    const currentHash = PerceptualHash.compute(current, hashSize);

    return {
      similarity,
      isMatch: false, // Will be determined by threshold in caller
      currentHash,
      currentImageData: current
    };
  }
};

// Make available globally
if (typeof window !== 'undefined') {
  window.ImageComparator = ImageComparator;
}
