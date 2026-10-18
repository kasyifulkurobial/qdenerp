# UI/UX Consistency Rules

## 1. Business Operating System Model
- The interface must feel like a modern, responsive business desktop operating system.
- **Strict Prohibition**: Do NOT create a permanent traditional sidebar. The full horizontal width belongs to business transactions, tables, and dashboards.

## 2. Four Mandatory UI Pillars
1. **Contextual Topbar Navigation**:
   - Must contain App Launcher trigger, Tenant/Company switcher, quick search, health indicator, and user menu.
2. **Business Desktop Workspace Tabs**:
   - Multi-document workflow where opening modules or records creates a persistent tab without page reloads.
3. **Dynamic App Launcher**:
   - Modal/matrix view of all installed modules grouped by category with instant search.
4. **Command Palette (`Ctrl + K` / `⌘K`)**:
   - Rapid keyboard navigation across modules, companies, and actions.

## 3. Vuetify & Visual Polish
- Use consistent Vuetify 3 tokens (`surface`, `surface-variant`, `primary`, `secondary`, `accent`).
- Maintain dark/light harmonious business palettes.
- Support smooth micro-interactions (hover transitions, active tab indicators, loading spinners).
