# Phase 8 — Sales Management Architecture & Implementation Plan
## Quotations, Sales Orders, Order Lines & Sales Reporting

---

## 1. Executive Summary & Context

**Nusa ERP** is an independent modular ERP platform tailored for Indonesian SMEs/UMKM. The platform is architected as a **Modular Monolith** using NestJS, TypeScript, Prisma, PostgreSQL 16, Vue 3, Vuetify 3, and Pinia within a PNPM monorepo workspace.

**Phase 8** implements the **Sales Management** module (`sales`), delivering:
1. **Commercial Document Lifecycle**: Unified `SalesOrder` model powering both pre-confirmation Quotations (`DRAFT`, `SENT`) and confirmed Sales Orders (`CONFIRMED`, `CANCELLED`).
2. **Sales Order Lines**: Detailed line items with sequence ordering, product reference, UoM verification, unit prices, percentage discounts, line subtotals, and net totals.
3. **Price, Product & Customer Snapshots**: Immutable historical records preserving customer details, product name, SKU, and UoM descriptions at transaction time.
4. **Concurrency-Safe Document Numbering**: High-concurrency atomic counter (`core_document_sequences`) generating company-scoped sequence numbers (e.g., `SO/2026/000001`).
5. **Decoupled Cross-Module Integration**:
   - Master data consumption from `Contacts` (customers).
   - Master data & UoM consumption from `Products` (`canBeSold = true`, unit pricing).
   - Optional, graceful integration with `CRM` (`CrmRecord` Opportunity).
6. **Commercial Calculations Engine**: Precise monetary and quantity calculations using `Decimal(15, 2)` and `Decimal(15, 4)` with explicit rounding rules.
7. **Business OS User Experience**: Contextual Topbar, App Launcher, Command Palette, and Desktop Workspace Tabs adhering strictly to the **Sage & Ivory** palette (`#79A88B`, `#EAF3EB`, `#FAFAF6`, `#FFFFFF`, `#344C40`).

---

## 2. Repository Audit Findings (Phases 1–7)

| Domain | Architecture Finding | Impact on Phase 8 |
|---|---|---|
| **Module Registry** | Modules register via `@nusa-erp/core-manifest` with static manifests and permission catalogs. Runtime activation is enforced via `ModuleActiveGuard`. | `sales` will declare dependencies on `contacts` and `products`. CRM remains an optional integration. |
| **Multi-Tenancy** | Request-scoped tenant and company context resolved via `TenantContextInterceptor` and extracted via `@CurrentTenant()` and `@CurrentCompany()`. | All queries and mutations must include `tenantId` and `companyId`. Cross-company leaks are prohibited. |
| **Authentication & RBAC** | HttpOnly session cookies with SHA-256 tokens. Enforced via `@RequirePermissions(...)` and `PermissionsGuard`. | 7 dedicated Sales permissions will guard endpoints: `sales.read`, `sales.create`, `sales.update`, `sales.confirm`, `sales.cancel`, `sales.manage`, `sales.reports.read`. |
| **Monetary Convention** | PostgreSQL `Decimal` (`@db.Decimal(15, 2)`), manipulated via `Prisma.Decimal` or pure math helpers. | Order amounts, subtotals, and discounts avoid floating-point math. |
| **Contacts Module** | `Contact` model with `isCustomer` flag and `addresses`. | Sales will query existing contacts and snapshot customer details into document records. |
| **Products & UoM** | `Product` has `canBeSold`, `salePrice`, `baseUomId`, `purchaseUomId`. `Uom` belongs to `UomCategory`. | Validates that items are active and sellable. Validates that line UoMs belong to the same category as the base UoM. |
| **CRM Module** | `CrmRecord` has `recordType: OPPORTUNITY`. | Opportunities can link to sales quotations. Opportunity revenue can be reconciled with sales order totals. |
| **UI Components** | Shared components in `apps/web/src/components/common/` (`DataTable`, `LoadingState`, `EmptyState`, `ConfirmDialog`) and `fragments/` (`PaginationControl`, `SearchField`). | Reused across Quotation and Sales Order lists; no duplicated tables or pagination controls. |

---

## 3. Sales Domain Model & Database Schema

### 3.1 Enums
```prisma
enum SalesOrderStatus {
  DRAFT
  SENT
  CONFIRMED
  CANCELLED
}
```

### 3.2 Models

#### 1. `SalesOrder` (`mod_sales_orders`)
Unified document model representing both Quotations and Sales Orders.
- `id`: UUID (Primary Key)
- `tenantId`: String (FK to Tenant)
- `companyId`: String (FK to Company)
- `documentNumber`: String (e.g. `SO/2026/000001`, unique per company)
- `customerId`: String (FK to Contact)
- `opportunityId`: String? (Optional FK to CrmRecord)
- `status`: SalesOrderStatus (`DRAFT`, `SENT`, `CONFIRMED`, `CANCELLED`)
- `quotationDate`: DateTime (default: `now()`)
- `expirationDate`: DateTime? (Validity period for quotations)
- `confirmedAt`: DateTime? (Timestamp when confirmed to order)
- `cancelledAt`: DateTime? (Timestamp when cancelled)
- `cancelReason`: String? (Mandatory on cancellation)
- `currencyCode`: String (default: `IDR`)
- `customerNameSnapshot`: String (Snapshot of customer name)
- `customerAddressSnapshot`: String? (Snapshot of customer address)
- `customerPhoneSnapshot`: String?
- `customerEmailSnapshot`: String?
- `subtotal`: Decimal(15, 2) (Gross sum of lines before discount)
- `discountTotal`: Decimal(15, 2) (Sum of all line discounts)
- `totalAmount`: Decimal(15, 2) (Net payable: subtotal - discountTotal)
- `notes`: String? (Internal sales notes)
- `termsAndConditions`: String? (Commercial terms for the customer)
- `version`: Int (Optimistic locking counter, default: 1)
- `createdById`: String?
- `updatedById`: String?
- `createdAt`: DateTime
- `updatedAt`: DateTime

#### 2. `SalesOrderLine` (`mod_sales_order_lines`)
- `id`: UUID (Primary Key)
- `tenantId`: String
- `companyId`: String
- `salesOrderId`: String (FK to SalesOrder, onDelete: Cascade)
- `sequence`: Int (Display ordering)
- `productId`: String? (FK to Product, onDelete: SetNull)
- `productNameSnapshot`: String
- `productSkuSnapshot`: String?
- `description`: String?
- `quantity`: Decimal(15, 4) (Allows fractional units, e.g., meters/kg)
- `uomId`: String (FK to Uom, onDelete: Restrict)
- `uomNameSnapshot`: String
- `unitPrice`: Decimal(15, 2)
- `discountPercent`: Decimal(5, 2) (0.00 to 100.00)
- `subtotal`: Decimal(15, 2) (Gross: quantity * unitPrice)
- `discountAmount`: Decimal(15, 2) (subtotal * discountPercent / 100)
- `totalAmount`: Decimal(15, 2) (subtotal - discountAmount)
- `createdAt`: DateTime
- `updatedAt`: DateTime

#### 3. `CompanyDocumentSequence` (`core_document_sequences`)
Safe atomic document numbering engine:
- `id`: UUID
- `tenantId`: String
- `companyId`: String
- `type`: String (e.g. `SALES_ORDER`)
- `year`: Int (e.g. 2026)
- `lastNumber`: Int (incremented atomically)
- `createdAt`: DateTime
- `updatedAt`: DateTime
- `@@unique([companyId, type, year])`

---

## 4. Business Workflow & State Transitions

```mermaid
stateDiagram-v2
    [*] --> DRAFT: Create Quotation
    DRAFT --> SENT: Mark as Sent (Manual)
    DRAFT --> CONFIRMED: Confirm Order
    DRAFT --> CANCELLED: Cancel Quotation
    
    SENT --> CONFIRMED: Confirm Order
    SENT --> CANCELLED: Cancel Quotation
    
    CONFIRMED --> CANCELLED: Cancel Order (Authorized with reason)
    CANCELLED --> [*]: Terminal State
```

### Transition Rules:
1. **DRAFT**: Editable. Users may add/remove lines, change customer, alter unit prices and discounts. Document number is assigned upon creation to guarantee stability.
2. **SENT**: Quotation has been delivered to customer. May still be updated if negotiations adjust pricing, or transitioned to `CONFIRMED` or `CANCELLED`.
3. **CONFIRMED**: Officially accepted commercial order. Lines and pricing become locked against ad-hoc mutations. Cancellation requires explicit reason and `sales.cancel` permission.
4. **CANCELLED**: Terminal state for Phase 8. Preserves line snapshots and audit trail.

---

## 5. Calculations Engine & Monetary Precision Rules

All commercial arithmetic is authoritative on the backend. The frontend calculates live previews, but backend recomputes all lines and totals prior to saving:

1. **Line Gross Amount**:
   $$\text{Line Subtotal} = \text{round}(\text{Quantity} \times \text{UnitPrice}, 2)$$
2. **Line Discount Amount**:
   $$\text{Line Discount} = \text{round}\left(\text{Line Subtotal} \times \frac{\text{DiscountPercent}}{100}, 2\right)$$
3. **Line Net Total**:
   $$\text{Line Total} = \text{Line Subtotal} - \text{Line Discount}$$
4. **Document Gross Subtotal**:
   $$\text{Subtotal} = \sum \text{Line Subtotal}$$
5. **Document Total Discount**:
   $$\text{Discount Total} = \sum \text{Line Discount}$$
6. **Document Total Amount**:
   $$\text{Total Amount} = \text{Subtotal} - \text{Discount Total}$$

---

## 6. Document Numbering Concurrency Strategy

To guarantee zero duplicate document numbers under high concurrency:
```ts
const seq = await prisma.companyDocumentSequence.upsert({
  where: {
    companyId_type_year: {
      companyId,
      type: 'SALES_ORDER',
      year,
    },
  },
  create: {
    tenantId,
    companyId,
    type: 'SALES_ORDER',
    year,
    lastNumber: 1,
  },
  update: {
    lastNumber: { increment: 1 },
  },
});
const documentNumber = `SO/${year}/${String(seq.lastNumber).padStart(6, '0')}`;
```
This PostgreSQL-level atomic operation runs inside a transaction, eliminating race conditions without manual table-level locking.

---

## 7. Backend API Contracts

Base path: `/api/v1/sales`

| Method | Endpoint | Permission | Description |
|---|---|---|---|
| `GET` | `/api/v1/sales/dashboard` | `sales.reports.read` | Aggregated sales metrics & recent orders |
| `GET` | `/api/v1/sales/quotations` | `sales.read` | Paginated list of quotations (`status IN (DRAFT, SENT)`) |
| `GET` | `/api/v1/sales/orders` | `sales.read` | Paginated list of orders (`status IN (CONFIRMED, CANCELLED)`) |
| `GET` | `/api/v1/sales/orders/:id` | `sales.read` | Get single quotation or sales order with lines |
| `POST` | `/api/v1/sales/orders` | `sales.create` | Create new quotation |
| `PATCH` | `/api/v1/sales/orders/:id` | `sales.update` | Update quotation lines and metadata |
| `POST` | `/api/v1/sales/orders/:id/mark-sent` | `sales.update` | Transition quotation from `DRAFT` to `SENT` |
| `POST` | `/api/v1/sales/orders/:id/confirm` | `sales.confirm` | Confirm quotation into active Sales Order |
| `POST` | `/api/v1/sales/orders/:id/cancel` | `sales.cancel` | Cancel quotation or order with reason |

---

## 8. Frontend Architecture & Workspace Tabs

### 8.1 Views & Components
Directory: `apps/web/src/views/sales/` and `apps/web/src/features/sales/`
- `SalesOverviewView.vue`: KPI cards (Quotations count, Confirmed Orders count, Total Confirmed Value, Sent Quotations Value) and recent transaction table.
- `QuotationsListView.vue`: Shared `DataTable` for quotations with status filter chips and new quotation modal/page.
- `SalesOrdersListView.vue`: Shared `DataTable` for confirmed and cancelled sales orders.
- `SalesOrderFormView.vue`: Full commercial document editor:
  - Customer selection autocomplete (with phone, email, and address preview).
  - Quotation date, expiration date, and currency.
  - Interactive line items table (product selector, SKU, description, quantity, UoM, unit price, discount %, line total, delete action).
  - Add line button and grand total summary box.
- `SalesOrderDetailView.vue`: Clean enterprise document sheet with status ribbon, customer details, line breakdown, and action buttons (`Kirim Penawaran`, `Konfirmasi Pesanan`, `Batalkan`).
- `CancelOrderModal.vue`: Dialog prompting for cancellation reason.

### 8.2 Workspace Tab Integration
- Document tabs open distinctly:
  - `title: SO/2026/000001` or `Penawaran: PT Maju Bersama`
  - `path: /sales/orders/:id`
  - Re-clicking an open order focuses the existing tab.

---

## 9. Testing Strategy

### Backend E2E Test Suite (`apps/api/test/sales.e2e.mjs`)
1. Reject unauthenticated access (401 Unauthorized).
2. Authenticate admin and verify Sales permissions.
3. Concurrency-safe document numbering verification.
4. Create draft quotation with lines, verifying subtotal, discount, and total.
5. Snapshot preservation: product name, SKU, UoM, and customer name.
6. UoM category validation (rejects incompatible UoM conversions).
7. Non-sellable product rejection (`canBeSold = false`).
8. Update quotation lines and recompute totals.
9. Mark quotation as `SENT`.
10. Confirm quotation into `CONFIRMED` sales order.
11. Rejection of line mutations on `CONFIRMED` order.
12. Cancel order with cancellation reason.
13. Rejection of invalid status transitions (e.g. moving `CANCELLED` to `CONFIRMED`).
14. Optional CRM opportunity linkage.
15. Multi-company isolation enforcement (Company B cannot view Company A's sales orders).
16. RBAC rejection: staff without `sales.confirm` or `sales.cancel` are blocked (403 Forbidden).
17. Disabled module guard: requests blocked when Sales is disabled for company.
18. Sales dashboard KPI aggregation.

---

## 10. Implementation Sequence

1. **Phase 8 Plan**: Documented in `docs/phase-8-sales-plan.md` (completed).
2. **Schema & Migration**: Add `SalesOrder`, `SalesOrderLine`, and `CompanyDocumentSequence` models to `schema.prisma`. Update `Tenant`, `Company`, `Contact`, `Product`, `Uom`, `User`, `CrmRecord` relations.
3. **Core Manifest & Registry**: Add Sales DTOs and permissions in `@nusa-erp/core-manifest`. Update `sales.manifest.ts`.
4. **Backend Implementation**: Build `sales.dto.ts`, `sales.repository.ts`, `sales.service.ts`, `sales.controller.ts`, and `sales.module.ts`. Register in `app.module.ts`.
5. **Bootstrap Seeding**: Add seed data (demo quotations and confirmed sales orders) in `bootstrap.service.ts`.
6. **Backend Automated Tests**: Implement `apps/api/test/sales.e2e.mjs` and add to `package.json` test runner.
7. **Frontend API & Store**: Create `apps/web/src/features/sales/api/sales.service.ts` and `apps/web/src/stores/sales.ts`.
8. **Frontend Views**: Implement `SalesOverviewView.vue`, `QuotationsListView.vue`, `SalesOrdersListView.vue`, `SalesOrderFormView.vue`, `SalesOrderDetailView.vue`, and `CancelOrderModal.vue`.
9. **Navigation & Routes**: Register routes in `apps/web/src/router/index.ts`.
10. **Monorepo Verification**: Execute `pnpm typecheck`, `pnpm build`, test suites, and browser subagent verification.
