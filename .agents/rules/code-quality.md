# Code Quality Rules

## 1. Strict TypeScript
- `strict: true` is enforced across all apps and packages.
- Avoid using `any`. Use proper interfaces, generics, or `unknown` with type narrowing.
- Always include return types on exported functions and service methods.

## 2. Engineering Principles
- **KISS (Keep It Simple, Stupid)**: Favor clear, straightforward code over clever abstractions.
- **DRY (Don't Repeat Yourself)**: Extract common patterns into shared packages or core utilities only when the pattern has proven itself across multiple places.
- **YAGNI (You Aren't Gonna Need It)**: Do NOT build features, fields, or abstractions ahead of actual requirements.

## 3. Formatting & Conventions
- 2-space indentation, UTF-8 encoding.
- PascalCase for Vue components, classes, and interfaces.
- camelCase for functions, variables, and property names.
- kebab-case for file names and directory names.
