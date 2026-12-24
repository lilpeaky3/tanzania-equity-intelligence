---
name: impeccable-design
description: Design critique, refinement, accessibility, responsive polish, typography, layout, color, motion and production UI quality.
---

# Impeccable Design — TEI adapter

Upstream: https://github.com/pbakaus/impeccable (Apache-2.0). This adapter captures the workflow; consult upstream references for detailed command playbooks.

## First determine the mode
- Operate: dashboards, research workspaces, portfolio tools, forms and analytical interfaces. Prioritize scanability, information hierarchy, precision and predictable controls.
- Read: methodology, research and documentation. Prioritize comprehension and navigation.
- Persuade: public landing or product pages. Use only when the requested surface is promotional.
- Experience: visual demonstrations or showcases. Keep product chrome secondary.

## Before changing UI
1. Inspect the target route and its components, styles, tests, design tokens and actual rendered behavior.
2. Decide whether the request is a refinement or redesign. Refinement preserves incumbent identity, behavior, copy and everything outside scope. Redesign requires explicit user intent and preserves product truth and functionality.
3. Read relevant TEI docs and root AGENTS.md.
4. State a compact plan: user task, hierarchy, layout, color semantics, typography, responsive behavior and motion.
5. Read the upstream craft-floor and relevant playbook when the upstream repository is available; otherwise apply the checklist below.

## Quality floor
- Preserve the TEI brand and established information architecture unless redesign is explicitly requested.
- Use meaningful design hierarchy; avoid repetitive cards, arbitrary gradients, decoration-only labels and template-like layouts.
- Make interaction states clear: default, hover, focus, active, disabled, loading, empty and error.
- Ensure keyboard operation, semantic HTML, visible focus, accessible names, adequate contrast and reduced-motion support.
- Avoid animating layout properties when transform/opacity will work. Never use transition: all.
- Keep chart size and density appropriate to the analytical task; do not enlarge charts without reason.
- For financial charts, preserve series meaning and semantic colors: rising/positive = green, falling/negative = red, neutral = neutral. Verify the underlying sign/direction logic rather than applying one static color.
- Check actual desktop/tablet/mobile rendering when browser tools are available.

## Critique before delivery
Ask:
- Does the page make the user's next action obvious?
- Is the most important financial information easiest to scan?
- Are labels, units, dates, currencies and provenance explicit?
- Does the design feel specific to the task rather than a generic SaaS template?
- Did the change disturb any unrelated route, workflow or existing design?
- Are there console errors, overflow, focus traps, layout shifts or motion issues?

Report findings by severity and location. Fix only issues within the user's scope. Do not claim visual verification without inspecting a rendered page.
