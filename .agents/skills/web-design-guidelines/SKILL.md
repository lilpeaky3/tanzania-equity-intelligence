---
name: web-design-guidelines
description: Audit frontend code for accessibility, responsive layout, interaction semantics, motion, performance and UI consistency.
---

# Web Design Guidelines — TEI adapter

Upstream: https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines

Use when asked to review UI, accessibility, responsive behavior, UX, interaction quality or frontend best practices.

## Audit procedure
1. Read root AGENTS.md and identify the target route/components.
2. Inspect source files and tests; use browser rendering and console/network inspection when available.
3. Read the upstream guideline snapshot at the source link when detailed rules are needed.
4. Report actionable findings grouped by file and line, highest severity first.
5. Do not modify files during an audit unless the user asks for fixes.

## TEI review checklist
- Icon-only buttons have accessible names; controls have labels.
- Actions use buttons; navigation uses links; semantic HTML is preferred over ARIA patches.
- Keyboard focus is visible and not hidden by sticky elements or overlays.
- Forms expose labels, validation errors and pending states.
- Images have useful alt text and dimensions; decorative images are hidden from assistive technology.
- Motion respects prefers-reduced-motion and can be interrupted.
- Avoid transition: all; animate transform/opacity where practical.
- Empty, loading, error, long-content and narrow-screen states are handled.
- Numeric data uses tabular numerals where comparison benefits.
- Dates, times, currencies and numbers use locale-aware formatting where appropriate.
- Charts include labels/tooltips/legends and accessible positive/negative meaning; color is not the sole signal.
- Dense data tables and lists remain usable on mobile; virtualize only when justified by actual scale.
- Destructive actions require confirmation or undo.
- Do not disable browser zoom or block paste.
- Verify responsive layouts, console errors and network failures when tools permit.

## Output format
Group findings by file. Use `path:line — severity — issue — recommended fix`. Mark files with no findings as pass. Separate verified defects from suggestions.
