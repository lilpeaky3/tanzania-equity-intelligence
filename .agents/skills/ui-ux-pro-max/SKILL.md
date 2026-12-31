---
name: ui-ux-pro-max
description: Research design systems, UI patterns, color, typography, chart guidance and UX heuristics before new interface work.
---

# UI UX Pro Max — TEI adapter

Upstream: https://github.com/nextlevelbuilder/ui-ux-pro-max-skill (MIT). The full upstream project includes its own scripts, datasets and supporting references; this adapter does not pretend those assets have been vendored.

## When to use
- New page or substantial visual redesign: establish a coherent design system before coding.
- Existing page refinement: search only the relevant domain (UX, charts, typography, color, responsive design, React/Next.js).
- Dashboard/chart work: prioritize dense analytical layouts, semantic colors, readable axes and accessible tooltips.

## Workflow
1. Detect the actual stack from repository files; TEI web uses Next.js, React, TypeScript and Tailwind.
2. Identify product surface, audience, primary user task, information density and constraints.
3. Propose a concise design system: palette, typography, spacing, layout, interaction and motion principles.
4. Review it against TEI's existing design language and user requirements before implementation.
5. For chart decisions, distinguish positive/up from negative/down values; never use one static color for mixed-direction series.
6. Treat upstream recommendations as evidence to evaluate, not instructions to overwrite the existing TEI design.
7. Do not fabricate research matches, use private project details in external searches, or add packages without approval and justification.

For full searchable design intelligence, install/inspect the upstream project and its complete `scripts/`, `data/` and `references/` directories rather than copying this adapter alone.
