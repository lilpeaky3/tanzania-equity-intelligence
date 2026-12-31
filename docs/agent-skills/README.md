# TEI Agent Skills

This folder registers reusable agent skills for work in this repository. Skills are stored in the open Agent Skills convention under `.agents/skills/<skill-name>/SKILL.md`.

## How to use
1. Read the root `AGENTS.md` first.
2. Select only the smallest set of skills relevant to the task.
3. Read the selected `SKILL.md` files before planning or editing.
4. Inspect the actual TEI implementation and existing tests; skills do not replace repository inspection.
5. Apply TEI data, financial, security, and deployment constraints even when an upstream skill suggests a different workflow.
6. Do not install packages or copy UI components just because a skill mentions them. Evaluate dependencies, license, accessibility, bundle size, and maintenance first.

## Installed skill adapters

| Skill | Use for | Upstream source |
|---|---|---|
| `frontend-design` | Distinctive visual direction and frontend implementation | [anthropics/skills](https://github.com/anthropics/skills/tree/main/skills/frontend-design) |
| `impeccable-design` | Design critique, polish, layout, typography, color, motion and UX refinement | [pbakaus/impeccable](https://github.com/pbakaus/impeccable) |
| `web-design-guidelines` | Accessibility, responsive behavior, interaction and frontend quality audits | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines) |
| `frontend-skill-router` | Route frontend tasks to appropriate implementation practices | [JustineBijuPaul/frontend-ai-skills](https://github.com/JustineBijuPaul/frontend-ai-skills) |
| `ui-ux-pro-max` | Design-system research, UI patterns, typography, color, charts and UX heuristics | [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) |
| `motion-ui` | Evaluate and selectively use animated React/Next.js components | [Rkj0123/motion-ui-skill](https://github.com/Rkj0123/motion-ui-skill) |

## Provenance and licensing
- Full upstream skill text is retained only where the skill is standalone and its license is included.
- Other skills are TEI-specific adapters with links to their upstream source; they do not vendor upstream component libraries or scripts.
- Upstream versions change. Review the linked source and its current license before importing code, dependencies, assets, or reference datasets.
- Never copy a component into TEI without inspecting its source, dependencies, license, responsiveness, accessibility, and maintenance status.

## Important limitation
These files are repository-level agent instructions. Compatible coding agents can discover them when operating in this repository. They do not automatically install skills into ChatGPT's underlying model. In this ChatGPT workflow, I can read and apply them through the connected repository tools.
