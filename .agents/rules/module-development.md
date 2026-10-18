# Module Development Rules

## 1. Module Manifest Contract
- Every business module must provide a valid `ModuleManifest` adhering to `@nusa-erp/core-manifest`.
- Manifests must explicitly declare:
  - Unique ID (e.g. `core.system`, `crm.contacts`)
  - SemVer version
  - Module edition (`community` or `enterprise`)
  - Functional category
  - Prerequisites and dependencies
  - Permission definitions
  - Navigation links and hierarchies

## 2. Dynamic Navigation
- Navigation menus must NEVER be hardcoded into static sidebars or templates.
- Navigation is dynamically derived from installed modules and the active user's permissions.

## 3. Edition Parity
- Community and Enterprise modules must share the exact same manifest structure.
- Enterprise features extend the capabilities cleanly without altering the fundamental contracts of Community modules.

## 4. No Untrusted Runtime Plugins
- Do not dynamically evaluate or load untrusted third-party code at runtime.
- All modules must be compiled and verified within the workspace.
