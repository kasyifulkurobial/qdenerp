---
version: alpha
name: Nusa ERP — Azure & Navy Design System
description: Independent modular ERP platform for Indonesian SMEs and enterprises, conveying visual calm, crisp legibility, and professional operational efficiency.
colors:
  ground: "#F5F7FB"        # cool canvas (main application background)
  surface: "#FFFFFF"       # White Surface (cards, tables, forms, topbar)
  ink: "#0E1B33"           # Navy (primary text, titles, headings)
  muted: "#5B6985"         # metadata, placeholders (5.2:1 on the canvas)
  signal: "#1664C0"        # Azure: the one action colour for every module (buttons, links, active indicators)
  signal-soft: "#E4EEFA"   # Azure tint (active navigation pills, selection)
  border: "#DDE3EE"        # cards, inputs, tabs
  divider: "#E8EDF5"       # row dividers
  hover: "#F0F3F9"         # hover state for rows, tabs, and menu buttons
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
Instead, it uses a clean **Azure & Navy** palette: one azure action colour shared by every module (as in Odoo), cool slate neutrals and navy ink.

## Colors
- **Ground (`#F5F7FB`):** Cool, neutral canvas that keeps long workdays comfortable without a colour cast.
- **Surface (`#FFFFFF`):** High-clarity white for data tables, transaction forms, the topbar and active workspace cards.
- **Ink (`#0E1B33`):** Navy, 14:1 contrast on the canvas.
- **Muted (`#5B6985`):** Secondary tone for column headers and metadata (5.2:1 on the canvas).
- **Signal (`#1664C0`):** The single action colour: filled buttons (white text 5.8:1), links, active indicators. Never differs per module.
- **Soft azure (`#E4EEFA`):** Current contextual navigation, selected rows and soft highlights.
- **Status:** success `#1B7048`, warning `#8A5A00`, error `#B3261E`, info/draft slate `#475569`, each on its own light tint.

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
- Do use the exact Azure & Navy design tokens across all views and components.
- Do ensure all interactive controls declare explicit `:focus-visible` styling (`outline: 2px solid var(--erp-focus-ring)`).
- Don't use dark navigation bars or dark page backgrounds.
- Don't use purple gradients, neon accents, or glassmorphism.
- Don't hardcode arbitrary colors outside the central design system tokens.
