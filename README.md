# Stream Ad Muter

Chrome extension that automatically mutes streaming tabs during advertisements and unmutes when live content resumes.

## Supported Sites

Pre-configured for: ESPN, Hulu, YouTube TV, Peacock, Paramount+, FuboTV, Sling, Max, Disney+, Amazon Prime Video, Netflix

You can also enable it on any website through settings.

## Installation

1. Clone or download this repository
2. Go to `chrome://extensions/`
3. Enable "Developer mode" (top-right toggle)
4. Click "Load unpacked"
5. Select the extension folder

## How It Works

1. Select a region of the video to monitor (typically a network logo or score bug)
2. The extension captures a "baseline" image of that region during live content
3. Every few hundred milliseconds, it compares the current frame to the baseline
4. When similarity drops below threshold (ad detected), the tab is muted
5. When similarity returns (live content back), the tab is unmuted

## Usage

1. Navigate to a streaming site
2. Click the extension icon
3. Click "Select Region" and draw a box around an element that:
   - Is visible during live content (network logo, score bug, watermark)
   - Disappears or changes during ads
4. Click "Capture New Baseline" while live content is showing
5. Toggle "Enable Ad Muting" on

## Settings

| Setting | Default | Description |
|---------|---------|-------------|
| Capture Interval | 500ms | How often to check for ads |
| Similarity Threshold | 85% | Match level required (higher = stricter) |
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
- Lower the similarity threshold
- Re-capture baseline during actual live content

**Mutes during live content:**
- Increase similarity threshold
- Select a more stable region with less motion
- Increase mute delay

**DRM-protected content:**
- The extension automatically falls back to screenshot-based capture
- Works but may be slightly less accurate

**Mutes when switching tabs:**
- Fixed in v0.2.1 - monitoring now pauses when you switch away from the streaming tab

## Project Structure

```
espn-stream-muter/
├── manifest.json           # Extension manifest (MV3)
├── background/
│   └── background.js       # Service worker - tab muting, message routing
├── content/
│   ├── content.js          # Main monitoring controller
│   ├── region-selector.js  # Region selection UI overlay
│   └── image-comparator.js # Video frame capture & comparison
├── lib/
│   └── perceptual-hash.js  # Image similarity algorithm
├── popup/
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
└── icons/
```

## Architecture

```
┌─────────────────────────────────────────────────┐
│  POPUP (popup.js)                               │
│  User interface, settings, controls             │
└─────────────────┬───────────────────────────────┘
                  │ chrome.runtime.sendMessage()
                  ▼
┌─────────────────────────────────────────────────┐
│  BACKGROUND SERVICE WORKER (background.js)      │
│  Tab muting, state management, message routing  │
└─────────────────┬───────────────────────────────┘
                  │ chrome.tabs.sendMessage()
                  ▼
┌─────────────────────────────────────────────────┐
│  CONTENT SCRIPTS                                │
│  Frame capture, hash comparison, ad detection   │
└─────────────────────────────────────────────────┘
```

## Key APIs Used

- `chrome.tabs.update()` - Mute/unmute tabs
- `chrome.tabs.captureVisibleTab()` - DRM fallback screenshots
- `chrome.storage.sync` - Persist settings and baselines
- `chrome.scripting` - Inject content scripts on custom sites
- Canvas API - Video frame capture
- Perceptual hashing - Image similarity comparison

## Privacy

- No data collection or transmission
- Screenshots captured locally for comparison only
- Settings stored in Chrome sync storage

## Version History

**v0.2.1**
- Fixed false muting when switching to other tabs (visibility detection)

**v0.2.0**
- Multi-site support (Hulu, YouTube TV, Peacock, etc.)
- Custom site enabling
- Site management in settings
- Rate limit handling for captureVisibleTab

**v0.1.0**
- Initial release (ESPN only)
- Region selection and baseline capture
- Perceptual hash-based comparison
- DRM fallback support

## License

MIT
