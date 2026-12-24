# Design system

The phone app and its 3D helper have their own page: `THEME.md`.

Two deliberately different moods sharing one codebase: a quiet, premium **gallery** for visitors and a bright, friendly **studio** for the artist. Tokens live in `tailwind.config.ts` and `src/app/globals.css`.

## Public gallery

Minimal white site, after the layout of diyadiya.studio (plan: `docs/superpowers/specs/2026-12-22-minimal-site-design.md`). One rule: the page is white paper, and the only colour comes from Ilse's paintings, the two trees and the pink note.

| Token | Value | Use |
|---|---|---|
| `paper` | `#FFFFFF` | Page background |
| `ink` | see `tailwind.config.ts` | Text, drawn icons |
| `stone` | `#6F6B66` | Secondary text |
| `magenta` | `#D6009A` | The "Important message!" note only |

Type: **Gaegu** with a charcoal filter (`font-hand`, `.display-xl`, `.display-lg`, `.charcoal`; Patrick Hand supplies "ø"), **Ballet** (`font-script`, the surname and "Explore"), **Courier Prime** (`font-display`, titles and captions in capitals), **Inter** (UI, body). **Cormorant Garamond** (`font-gallery`) is used only inside the 3D Gallery Walk.

- Home is one screen: a painting on a wire, the name, the note, two trees, a thin footer. "Explore" opens the works.
- Works: square cells, 4 per row (2 on phones), picture on white, centred title with price or availability below. Filters and sort are links, so they work without JavaScript and can be shared.
- Photographs: `public/site/works/*.webp` are the archive photographs cropped, with the grey wall corrected to white. The mapping is in `src/lib/website/prepared-photographs.ts`; a work without one shows its archive photograph. The full-screen view always shows the archive photograph.
- `public/site/tree.webp` and `birch.webp` are generated decoration, not works by the artist. Never list or label them as artworks.
- The hanging painting sways slowly and stays still when the visitor prefers reduced motion.

## Studio dashboard

Soft neutral base (`studio.base #F7F6FB`), white rounded cards (`.studio-card`, 16px radius), one accent per section. The active section colours the header band, nav chip and empty-state icons through `--section-accent`.

| Section | Accent |
|---|---|
| Overview | lilac `#B9A2FF` |
| Painting | pink `#F58CC8` |
| Website | coral `#F36C65` |
| Artwork Archive | blue `#5B8DEF` |
| Email Studio | yellow `#F6CE61` |
| Collectors & Sales | mint `#7FD8B0` |
| Exhibitions | peach `#FFB38A` |
| PDF & Tools | lavender `#C9B8F5` |

Type: **Bricolage Grotesque** for headings and numbers, Inter for everything else.

Components: `StudioShell` (fixed sidebar on desktop, sheet drawer on mobile, breadcrumb, global "Add artwork"), `PageHeader`, `MetricCard`, `EmptyState`, `SetupNotice` (shown instead of fake data when something is not connected yet), plus the archive's shadcn/ui set (button, input, dialog, select, switch, table, toast…).

UX rules: important tasks in 1–3 steps; destructive actions confirm; optimistic toggles roll back on failure with a toast; every list has empty, loading and error states; numbers are never invented (a "—" means "not connected yet").

## Accessibility

Skip link, landmarks and `aria-current` on navigation, labelled form fields with inline errors (`aria-invalid`, `aria-describedby`), visible focus rings, 44px touch targets on mobile menu controls, alt text from artwork title and medium, `lang="en"`, colour contrast ≥ 4.5:1 for body text on paper.
