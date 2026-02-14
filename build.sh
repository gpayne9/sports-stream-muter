#!/bin/bash
# Build script for Stream Ad Muter Chrome Extension
# Produces a clean .zip ready for Chrome Web Store upload

set -e

VERSION=$(grep '"version"' manifest.json | sed 's/.*: "\(.*\)".*/\1/')
OUTPUT="dist/stream-ad-muter-v${VERSION}.zip"

echo "Building Stream Ad Muter v${VERSION}..."

# Clean previous build
rm -rf dist/
mkdir -p dist/

# Create zip excluding dev/unnecessary files
zip -r "$OUTPUT" \
  manifest.json \
  background/ \
  content/ \
  lib/ \
  popup/ \
  icons/ \
  -x "*.DS_Store"

echo "Built: $OUTPUT"
echo "Size: $(du -h "$OUTPUT" | cut -f1)"
echo ""
echo "Upload this file to the Chrome Web Store Developer Dashboard."
