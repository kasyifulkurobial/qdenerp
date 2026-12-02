---
version: alpha
name: Nusa ERP — Sage & Charcoal Design System
description: Independent modular ERP platform for Indonesian SMEs and enterprises, conveying visual calm, crisp legibility, and professional operational efficiency.
colors:
  ground: "#F5F7F3"        # Off-White canvas (main application background)
  surface: "#FFFFFF"       # White Surface (cards, tables, forms, active tabs)
  ink: "#1F2926"           # Charcoal (primary text, titles, headings)
  muted: "#676D6B"         # Charcoal 68% (metadata, placeholders)
  signal: "#8FAF9D"        # Brand Sage (brand accent, active indicators; buttons use deep sage #567564)
  signal-soft: "#EFF4F1"   # Sage tint (active navigation pills, subtle highlights)
  border: "#DDE7E0"        # Soft Sage #C6D8CB, lightened (cards, inputs, tabs)
  divider: "#EBF1ED"       # Subtle divider lines
  hover: "#F4F7F5"         # Hover state for rows, tabs, and menu buttons
typography:
  display:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: "22px"
    fontWeight: "700"
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: "14px"
    lineHeight: "1.5"
rounded:
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.signal}"
    textColor: "#FFFFFF"
    rounded: "{rounded.md}"
    padding: "8px 16px"
  tab-active:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    borderColor: "{colors.border}"
    rounded: "{rounded.md}"
  tab-inactive:
    backgroundColor: "{colors.hover}"
    textColor: "{colors.muted}"
    rounded: "{rounded.md}"
---

## Overview
Nusa ERP is a modular business management system tailored for Indonesian businesses (SMEs/UMKM to mid-market).
The visual direction departs entirely from typical saturated dark dashboards, purple SaaS templates, and Odoo copies.
Instead, it utilizes a tranquil **Sage & Charcoal** palette (Qdencraft brand colours: Charcoal #1F2926, Sage #8FAF9D, Soft Sage #C6D8CB, Off-White #F5F7F3, White).

## Colors
- **Ground (`#FAFAF6`):** Calming, warm ivory that reduces eye strain during 8-hour workday operations.
- **Surface (`#FFFFFF`):** High-clarity white for data tables, transaction forms, and active workspace cards.
- **Ink (`#344C40`):** Deep botanical sage, delivering 7.8:1 contrast on ground and 9.4:1 on white surface (exceeding WCAG AAA).
- **Muted (`#63776B`):** Supporting secondary tone for column headers and subtitles (5.1:1 contrast on white).
- **Signal (`#8FAF9D`):** Brand sage for active indicators and app launcher identity; filled actions use the text-safe deep sage `#567564`.
- **Soft Sage (`#EAF3EB`):** Subtle pill highlight for current contextual navigation and soft status chips.

## Typography
- System font stack prioritizing Inter with modern OS native fallbacks (`-apple-system`, `BlinkMacSystemFont`, `Segoe UI`, `Roboto`).
- Restrained scale: Page titles (22px), Section titles (16px), Body (14px), Tables & Subtitles (12-13px).

## Layout & Navigation Architecture
- **No permanent traditional sidebar**: Maximizes horizontal viewport for dense financial and sales data.
- **Contextual Topbar Navigation**: Header with App Launcher, Company Context, Search, Notifications, and Profile.
- **Contextual Module Navigation**: Module breadcrumb with horizontal sub-menu pills (`Overview`, `Quotations`, `Orders`, etc.).
- **Business Desktop Workspace Tabs**: Multi-document tab bar allowing parallel multitasking without losing state.
- **Contained Canvas**: Clean white workspace container on the ivory ground.

## Elevation & Depth
- Flat, tactile borders (`#E4EAE3`) preferred over artificial dropshadows.
- Minimal, diffused shadow only for floating dropdowns and modals (`0 8px 24px rgba(52, 76, 64, 0.08)`).

## Do's and Don'ts
- Do use the exact Sage & Charcoal design tokens across all views and components.
- Do ensure all interactive controls declare explicit `:focus-visible` styling (`outline: 2px solid var(--erp-focus-ring)`).
- Don't use dark navigation bars or dark page backgrounds.
- Don't use purple gradients, neon accents, or glassmorphism.
- Don't hardcode arbitrary colors outside the central design system tokens.
