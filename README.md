# Stream Ad Muter

Chrome extension that automatically mutes streaming tabs during advertisements and unmutes when live content resumes.

## Install

Available on the [Chrome Web Store](#) (coming soon)

**Or load manually:**
1. Download or clone this repository
2. Go to `chrome://extensions/`
3. Enable "Developer mode" (top-right)
4. Click "Load unpacked" and select the folder

## Supported Sites

Pre-configured for: ESPN, Hulu, YouTube TV, Peacock, Paramount+, Fubo, Sling, Max, Disney+, Prime Video, Netflix

You can also enable it on any website — the extension will prompt for permission when you add a custom site.

## How It Works

1. Select a region of the video to monitor (e.g., a network logo or score bug)
2. Capture a "baseline" image of that region during live content
3. The extension periodically compares the current frame to the baseline using perceptual hashing
4. When similarity drops below threshold (ad detected), the tab is muted
5. When similarity returns (live content back), the tab is unmuted

## Usage

1. Navigate to a streaming site
2. Click the extension icon
3. Click **Select Region** and draw a box around an element that is visible during live content but disappears during ads (network logo, score bug, watermark)
4. Click **Capture New Baseline** while live content is showing
5. Toggle **Ad Muting** on

## Settings

| Setting | Default | Description |
|---------|---------|-------------|
| Capture Interval | 500ms | How often to check for ads |
| Match Threshold | 70% | Similarity level required (higher = stricter) |
| Mute Delay | 1s | Wait time before muting after ad detection |
| Override Duration | 30s | Pause auto-mute after manual unmute |

## Badge Indicators

| Badge | Meaning |
|-------|---------|
| (none) | Monitoring normally |
| AD (orange) | Ad detected, muting soon |
| M (red) | Tab is muted |
| ? (gray) | No region configured |

## Troubleshooting

**Extension doesn't detect ads:**
- Select a different region (network logos work best)
- Lower the match threshold
- Re-capture baseline during actual live content

**Mutes during live content:**
- Increase match threshold
- Select a more stable region with less motion
- Increase mute delay

**DRM-protected content:**
- The extension automatically falls back to screenshot-based capture
- This works on all major streaming sites but may be slightly less responsive

## Privacy

- No data collection or transmission — everything runs locally
- No analytics, tracking, or external requests
- Settings and baselines stored in Chrome's local storage
- [Full privacy policy](https://gpayne9.github.io/sports-stream-muter/privacy.html)

## License

[MIT](LICENSE)
