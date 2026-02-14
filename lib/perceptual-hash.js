/**
 * Perceptual Hash Library
 * Computes perceptual hashes for image comparison
 */

const PerceptualHash = {
  /**
   * Compute a perceptual hash from ImageData
   * @param {ImageData} imageData - The image data to hash
   * @param {number} size - Hash grid size (default 8 = 64-bit hash)
   * @returns {string} Binary hash string
   */
  compute(imageData, size = 8) {
    const { width, height, data } = imageData;

    // Step 1: Resize to size x size using simple averaging
    const resized = this.resize(data, width, height, size);

    // Step 2: Convert to grayscale (already done in resize)
    const grayscale = resized;

    // Step 3: Compute average
    const avg = grayscale.reduce((sum, val) => sum + val, 0) / grayscale.length;

    // Step 4: Generate binary hash
    const hash = grayscale.map(val => val >= avg ? '1' : '0').join('');

    return hash;
  },

  /**
   * Resize image data to smaller grid and convert to grayscale
   */
  resize(data, width, height, targetSize) {
    const result = [];
    const blockWidth = width / targetSize;
    const blockHeight = height / targetSize;

    for (let y = 0; y < targetSize; y++) {
      for (let x = 0; x < targetSize; x++) {
        let sum = 0;
        let count = 0;

        const startX = Math.floor(x * blockWidth);
        const endX = Math.floor((x + 1) * blockWidth);
        const startY = Math.floor(y * blockHeight);
        const endY = Math.floor((y + 1) * blockHeight);

        for (let py = startY; py < endY; py++) {
          for (let px = startX; px < endX; px++) {
            const idx = (py * width + px) * 4;
            // Grayscale: 0.299*R + 0.587*G + 0.114*B
            const gray = data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114;
            sum += gray;
            count++;
          }
        }

        result.push(count > 0 ? sum / count : 0);
      }
    }

    return result;
  },

  /**
   * Calculate Hamming distance between two hashes
   * @param {string} hash1
   * @param {string} hash2
   * @returns {number} Number of differing bits
   */
  hammingDistance(hash1, hash2) {
    if (hash1.length !== hash2.length) {
      throw new Error('Hash lengths must match');
    }

    let distance = 0;
    for (let i = 0; i < hash1.length; i++) {
      if (hash1[i] !== hash2[i]) {
        distance++;
      }
    }

    return distance;
  },

  /**
   * Calculate similarity percentage between two hashes
   * @param {string} hash1
   * @param {string} hash2
   * @returns {number} Similarity percentage (0-100)
   */
  similarity(hash1, hash2) {
    const distance = this.hammingDistance(hash1, hash2);
    const maxDistance = hash1.length;
    return ((maxDistance - distance) / maxDistance) * 100;
  },

  /**
   * Compare two ImageData objects directly
   * @param {ImageData} img1
   * @param {ImageData} img2
   * @param {number} hashSize
   * @returns {number} Similarity percentage
   */
  compareImages(img1, img2, hashSize = 8) {
    const hash1 = this.compute(img1, hashSize);
    const hash2 = this.compute(img2, hashSize);
    return this.similarity(hash1, hash2);
  }
};

// Make available globally for content scripts
if (typeof window !== 'undefined') {
  window.PerceptualHash = PerceptualHash;
}
