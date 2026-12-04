# Auth Assets Inventory (`AUTH_ASSETS.md`)

## `AuthVisual` (`client/src/components/auth/AuthVisual.tsx`)
- **Format**: Hand-built layered SVG (`viewBox="0 0 640 440"` for `full`/`compact`, `"140 20 360 320"` for `minimal`)
- **Justification**: Vector SVG provides sharp rendering at any DPI, zero extra WebGL contexts, zero external URLs, named `<g id="...">` layers (`#av-rings`, `#av-network`, `#av-shield`, `#av-laptop`, `#av-webcam-cue`, `#av-panels`, `#av-academic-cues`) for Phase 6 motion, and dual coordinated Midnight Aurora / Crystal Aurora palettes.
- **Weight**: `< 12 KB` uncompressed (`~3.5 KB` gzipped), well under the `150 KB` budget.
- **Licence**: Original first-party artwork created for ProctorIQ; no third-party assets used.
