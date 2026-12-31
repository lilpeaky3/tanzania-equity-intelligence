---
name: motion-ui
description: Evaluate and selectively integrate animated React/Next.js components and micro-interactions.
---

# Motion UI — TEI adapter

Upstream: https://github.com/Rkj0123/motion-ui-skill (MIT). The upstream catalogue advertises hundreds of components and includes third-party component dependencies; this repository does not vendor that catalogue or its implementation.

## Rules for TEI
- Animation is optional and must serve comprehension, feedback or navigation.
- Preserve current component APIs, data flows, calculations and accessibility.
- Respect prefers-reduced-motion and provide a static/fallback presentation.
- Prefer transform/opacity and avoid per-frame React state for high-frequency animation.
- Clean up observers, listeners, timers, animation contexts and GPU/WebGL resources.
- Make components responsive to their container, not only viewport width.
- Never add Motion, GSAP, WebGL or other dependencies merely because a component catalogue recommends them.
- Before adopting any component, inspect its exact source, demo, dependency tree, license and third-party notices.
- Verify desktop, tablet, mobile, keyboard, touch, dark/light theme and reduced-motion behavior.
- Do not add a 3D scene to an operational financial dashboard if it competes with market data or slows routine tasks.

## Adoption workflow
1. Search the upstream catalogue for one specific component matching the request.
2. Read the component source and its documentation.
3. Check dependencies against TEI's existing package/workspace setup.
4. Build an isolated preview or story before integrating into a production route.
5. Run component tests and responsive/browser checks.
6. Integrate only the approved component; do not bulk-import the catalogue.
