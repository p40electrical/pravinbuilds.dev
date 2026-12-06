---
trigger: glob
globs: "src/tools/**, src/lib/tools-loader.ts"
description: "Privacy, pure-logic separation, Web Workers, decentralized meta.ts, and SEO guardrails for utility tools."
---
# Utility Tool Guardrails
- Keep pure transformation logic in `src/tools/<slug>/logic.ts` with zero React/DOM imports.
- Offload heavy parsing, file processing, PDF, or image transforms to a Web Worker (`worker.ts`) so the UI never freezes.
- Store all tool metadata, SEO descriptions, specific FAQs, and chaining targets inside `src/tools/<slug>/meta.ts`. Never add a monolithic registry file.
- Wrap every input, textarea, dropzone, and output well with `ph-no-capture` and `data-ph-no-capture`.
- Never introduce external network calls for user payloads unless the tool declares `execution: "server-assisted"` and its `privacyNote` states what leaves the device.
- Declare privacy per tool in `meta.ts` (`execution` + `privacyNote`). Do not add sitewide “100% client-side” or “zero-upload” claims to layouts, footers, or page descriptions.
- Beat generic clones: add at least one concrete power-user feature (e.g., live diff, batch mode, keyboard shortcuts, URL-hash state sharing, or tool chaining).
