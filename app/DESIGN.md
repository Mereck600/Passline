# Passline design system

Written in the DESIGN.md format from voltagent/awesome-design-md, and audited against the vercel-labs web-interface guidelines.

## Theme
A ledger, not a dashboard toy. Warm paper canvas, ink-dark type, hairline rules, one accent. Data comes first: tables are the hero. The aim is to feel like a well-made accounting document, never like a template.

## Color roles
| Token | Hex | Use |
|---|---|---|
| `--canvas` | `#f6f5f1` | Page background (warm paper) |
| `--surface` | `#ffffff` | Cards, tables, inputs |
| `--surface-sunk` | `#efede6` | Table header, code chips, sidebar |
| `--ink` | `#17181b` | Body text and headings |
| `--ink-2` | `#45474d` | Secondary text |
| `--ink-3` | `#6c6e74` | Captions and meta (4.6:1 on canvas) |
| `--rule` | `#e2dfd6` | Hairlines |
| `--rule-strong` | `#c9c5b8` | Input borders |
| `--accent` | `#0f5c4a` | Ledger green: primary action, links, focus |
| `--accent-ink` | `#0a4436` | Accent hover/press |
| `--accent-wash` | `#e3efe9` | Selected rows, success wash |
| `--over` | `#a83c17` | Over-collection (unwind needed) |
| `--over-wash` | `#f7e6dd` | |
| `--under` | `#8a5a00` | Under-recovery (margin leak) |
| `--under-wash` | `#f6ecd5` | |

Rules: one chromatic accent. Red and amber are reserved for **drift status only**. No gradients, no glows, no purple.

## Typography
- Display and headings: system serif stack (`"Iowan Old Style", "Charter", "Georgia", serif`), weight 600, letter-spacing −0.01em, `text-wrap: balance`.
- UI and body: system sans stack (`system-ui, "Segoe UI", -apple-system, sans-serif`), 15px/1.5.
- Numbers, HTS codes, SKUs: `ui-monospace, "Cascadia Mono", "SF Mono", Menlo, monospace` at 13px with `tabular-nums`.
- Scale: 40 / 28 / 20 / 16 / 15 / 13 / 12.
- Eyebrows: 12px sans, uppercase, +0.06em tracking, `--ink-3`.

## Spacing and shape
- 4px base; tokens 4/8/12/16/24/32/48/72.
- Radius 4 (chips), 6 (inputs and buttons), 8 (cards). Never pills on primary buttons.
- No drop shadows except one for popovers: `0 6px 24px rgba(23,24,27,.10)`. Depth comes from rules and surface shifts.

## Components
- **Primary button:** `--accent` fill, white text, 6px radius, 8px 14px padding, 500 weight. Hover `--accent-ink`. One per view region.
- **Secondary button:** surface fill, 1px `--rule-strong`, ink text.
- **Danger button:** surface fill, `--over` text and border, behind a confirmation.
- **Input:** surface, 1px `--rule-strong`, 6px radius, 8px 10px padding; visible label above, never placeholder-only.
- **Table:** full-width, 1px row rules, sunk header with 12px uppercase labels, numeric columns right-aligned and tabular, row height 40px, sticky header.
- **Status chip:** 12px, 4px radius, wash background and ink colour from the status (over, under, ok).
- **Stat:** label (eyebrow), value (serif 28px, tabular), qualifier line (13px `--ink-3`).

## Do
- Use specific, active labels ("Publish schedule", "Import 42 SKUs").
- Format money and dates with `Intl`; always show the effective date next to rates.
- Cite sources: every measure shows its legal authority and a source link.
- Provide an empty state with a next step on every list.

## Don't
- No emoji, no stock illustrations, no "AI sparkle" icons, no gradient heroes, no generic three-card feature grids.
- No `transition: all`; animate only opacity and transform; respect `prefers-reduced-motion`.
- No `outline: none` without a `:focus-visible` replacement.
- No fake testimonials, logos or metrics on the marketing page.
