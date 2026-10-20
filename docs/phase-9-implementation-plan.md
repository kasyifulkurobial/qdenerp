# Phase 9 — Purchase Management & ERP-Wide UX Enhancement Architecture Plan

---

## 1. Executive Summary & Context

**Nusa ERP** is an independent, modular ERP platform designed for Indonesian businesses (starting with SMEs/UMKM). Built completely from scratch without copying Odoo's framework or UI, the system leverages:
- **Backend**: NestJS, TypeScript, PostgreSQL 16, Prisma ORM, Helmet, Throttler.
- **Frontend**: Vue 3, TypeScript, Vite, Vuetify 3, Pinia, @mdi/font.
- **Design System**: Sage & Ivory aesthetic (`#79A88B`, `#EAF3EB`, `#FAFAF6`, `#FFFFFF`, `#344C40`), Contextual Topbar, Business Desktop Workspace Tabs, Dynamic App Launcher, and Command Palette.
- **Architecture**: Modular Monolith with strict isolation between ERP Core and Business Modules.

**Phase 9 Objectives**:
1. **Purchase Management**: Complete procurement lifecycle including Requests for Quotation (RFQ), confirmed Purchase Orders (PO), Purchase Order Lines, Vendor Selection, Vendor Price Lists, Purchase Alternatives, and Vendor Price Comparison.
2. **ERP-Wide UX Enhancement**:
   - Standardized View System (List, Kanban, Cards/Grid) with reusable `ViewSwitcher`.
   - Full-Page Form navigation for all primary master data and commercial documents (migrating away from restrictive modal forms for Contacts, Products, and CRM).
   - Reusable `RecordSmartButtons` component providing real, aggregate-queried relationship counters across modules.
   - High-fidelity server-side PDF generation for Sales Quotations, Sales Orders, Purchase RFQs, and Purchase Orders using `pdfkit`.
   - Functional CRM Pipeline drag-and-drop improvements with visual drop targets, keyboard fallback, and atomic rollback on failure.
   - Clear architectural contracts for future Inventory (Receipts, Deliveries) and Invoicing (Customer Invoices, Vendor Bills, Down Payments).

---

## 2. Repository Audit Findings (Phases 1–8)

| Module / Domain | Existing Implementation & Capabilities | Architectural Impact on Phase 9 |
|---|---|---|
| **Core & Multi-Tenancy** | `Tenant` and `Company` models with strict row-level isolation via `TenantContextInterceptor`. Global `CompanyDocumentSequence` counter. | Purchase orders must strictly isolate by `tenantId` and `companyId`. PO document numbering will utilize `CompanyDocumentSequence` (`type: 'PURCHASE_ORDER'`). |
| **RBAC & Security** | Session-based authentication (HttpOnly cookies with SHA-256 tokens). `@RequirePermissions()` and `PermissionsGuard`. | Purchase endpoints will be guarded by 8 granular permissions: `purchase.read`, `purchase.create`, `purchase.update`, `purchase.confirm`, `purchase.cancel`, `purchase.manage`, `purchase.pricelists.manage`, `purchase.reports.read`. |
| **Module Registry** | Static manifests in `@nusa-erp/core-manifest`. Enforced via `ModuleActiveGuard`. Reverse dependency check blocks disabling core modules. | Purchase will be registered as a Community module with dependencies on `contacts` and `products`. |
| **Contacts Module** | `Contact` model supporting `isCustomer` and `isVendor` flags, parent-child affiliations, and multiple addresses (`ContactAddress`). | Vendors are Contacts with `isVendor: true`. No separate vendor table is created. Historical vendor details will be snapshot into purchase documents. |
| **Products & UoM** | `Product` model with `canBeSold`, `canBePurchased`, `salePrice`, `purchasePrice`, and hierarchical `UomCategory` + `Uom` conversion ratios. | Purchase lines validate `canBePurchased: true` and enforce that selected line UoMs belong to the same category as the product's base UoM. |
| **CRM Module** | `CrmRecord` (Leads & Opportunities), `CrmStage`, `CrmActivity`, and Kanban board. | CRM opportunities can link to commercial documents. CRM Kanban board will receive enhanced drag-and-drop visual indicators and keyboard fallback. |
| **Sales Module (Phase 8)** | `SalesOrder` (`DRAFT`, `SENT`, `CONFIRMED`, `CANCELLED`) and `SalesOrderLine` with optimistic locking (`version`), Decimal arithmetic, snapshots, and full-page forms. | Purchase domain model will mirror the clean pattern of Sales, adapting commercial semantics for procurement. Both Sales and Purchase will integrate into the new PDF generation engine. |
| **UI Components** | Reusable `DataTable`, `ConfirmDialog`, `LoadingState`, `EmptyState`, `SearchField`, `FilterToolbar`, `PaginationControl`. | Reused directly in Purchase pages to maintain 100% DRY consistency. |

---

## 3. Reusable Shared Components & Missing Capabilities

### 3.1 Existing Reusable Components
- `apps/web/src/components/common/DataTable.vue`: Enterprise table with custom headers, sorting, and slot projections.
- `apps/web/src/components/common/ConfirmDialog.vue`: Dialog for deletion, cancellation, and discard confirmations.
- `apps/web/src/components/common/LoadingState.vue`: Elegant circular loading state with custom messaging.
- `apps/web/src/components/common/EmptyState.vue`: Empty illustration with title, subtitle, and primary action.
- `apps/web/src/components/fragments/SearchField.vue`: Debounced search input with focus-within ring and clean styling.
- `apps/web/src/components/fragments/FilterToolbar.vue`: Reusable filter pills and action slots.
- `apps/web/src/components/fragments/PaginationControl.vue`: Pagination with page sizing and page jump controls.

### 3.2 Missing Capabilities to Build in Phase 9
1. **Shared View System (`ViewSwitcher.vue`)**: Multi-mode selector (List, Kanban, Grid/Cards) declared per module.
2. **Reusable Smart Buttons (`RecordSmartButtons.vue`)**: Compact metric tiles displayed in document headers that query real related counts and navigate with pre-applied filters.
3. **Reusable Status Bar (`RecordStatusBar.vue`)**: Generalized workflow ribbon displaying document stages (`DRAFT`, `SENT`/`RFQ_SENT`, `CONFIRMED`, `CANCELLED`).
4. **Full-Page Form Architecture**: Migration of Contacts, Products, CRM Leads, and CRM Opportunities from modal dialogs to dedicated workspace tab views.
5. **Server-Side PDF Engine (`PdfService`)**: Pure Node.js PDF rendering library (`pdfkit`) producing A4 commercial documents with company branding, itemized tables, totals, and signatures.
6. **Purchase Module**:
   - Backend controller, service, repository, and DTOs.
   - Database models for `PurchaseOrder`, `PurchaseOrderLine`, and `VendorProductPrice`.
   - Concurrency-safe PO numbering.
   - RFQ Alternatives and Price Comparison table.
   - Frontend views: Overview, RFQs, Orders, Order Detail, Order Form, Vendor Price Lists, and Price Comparison.

---

## 4. Purchase Domain Design & Database Schema

### 4.1 Prisma Enums & Models

```prisma
enum PurchaseOrderStatus {
  DRAFT
  RFQ_SENT
  CONFIRMED
  CANCELLED
}

model PurchaseOrder {
  id                      String              @id @default(uuid())
  tenantId                String
  companyId               String
  documentNumber          String              @db.VarChar(50)
  vendorId                String
  vendorReference         String?             @db.VarChar(100)
  status                  PurchaseOrderStatus @default(DRAFT)
  orderDate               DateTime            @default(now())
  expectedArrivalDate     DateTime?
  confirmedAt             DateTime?
  cancelledAt             DateTime?
  cancelReason            String?
  currencyCode            String              @default("IDR") @db.VarChar(10)
  vendorNameSnapshot      String              @db.VarChar(255)
  vendorAddressSnapshot   String?
  vendorPhoneSnapshot     String?             @db.VarChar(50)
  vendorEmailSnapshot     String?             @db.VarChar(255)
  subtotal                Decimal             @default(0.00) @db.Decimal(15, 2)
  discountTotal           Decimal             @default(0.00) @db.Decimal(15, 2)
  totalAmount             Decimal             @default(0.00) @db.Decimal(15, 2)
  notes                   String?
  termsAndConditions      String?
  alternativeGroupId      String?             @db.VarChar(100)
  version                 Int                 @default(1)
  createdById             String?
  updatedById             String?
  createdAt               DateTime            @default(now())
  updatedAt               DateTime            @updatedAt

  tenant    Tenant              @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  company   Company             @relation(fields: [companyId], references: [id], onDelete: Cascade)
  vendor    Contact             @relation(fields: [vendorId], references: [id], onDelete: Restrict)
  lines     PurchaseOrderLine[]

  @@unique([companyId, documentNumber])
  @@index([tenantId, companyId, status])
  @@index([tenantId, companyId, orderDate])
  @@index([vendorId])
  @@index([alternativeGroupId])
  @@index([documentNumber])
  @@map("mod_purchase_orders")
}

model PurchaseOrderLine {
  id                  String        @id @default(uuid())
  tenantId            String
  companyId           String
  purchaseOrderId     String
  sequence            Int           @default(0)
  productId           String?
  productNameSnapshot String        @db.VarChar(255)
  productSkuSnapshot  String?       @db.VarChar(100)
  description         String?
  quantity            Decimal       @default(1.0000) @db.Decimal(15, 4)
  uomId               String
  uomNameSnapshot     String        @db.VarChar(50)
  unitPrice           Decimal       @default(0.00) @db.Decimal(15, 2)
  discountPercent     Decimal       @default(0.00) @db.Decimal(5, 2)
  subtotal            Decimal       @default(0.00) @db.Decimal(15, 2)
  discountAmount      Decimal       @default(0.00) @db.Decimal(15, 2)
  totalAmount         Decimal       @default(0.00) @db.Decimal(15, 2)
  leadTimeDays        Int?          @default(1)
  createdAt           DateTime      @default(now())
  updatedAt           DateTime      @updatedAt

  tenant        Tenant        @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  company       Company       @relation(fields: [companyId], references: [id], onDelete: Cascade)
  purchaseOrder PurchaseOrder @relation(fields: [purchaseOrderId], references: [id], onDelete: Cascade)
  product       Product?      @relation(fields: [productId], references: [id], onDelete: SetNull)
  uom           Uom           @relation(fields: [uomId], references: [id], onDelete: Restrict)

  @@index([purchaseOrderId, sequence])
  @@index([tenantId, companyId])
  @@index([productId])
  @@map("mod_purchase_order_lines")
}

model VendorProductPrice {
  id           String    @id @default(uuid())
  tenantId     String
  companyId    String
  vendorId     String
  productId    String
  minQuantity  Decimal   @default(1.0000) @db.Decimal(15, 4)
  uomId        String
  currencyCode String    @default("IDR") @db.VarChar(10)
  unitPrice    Decimal   @default(0.00) @db.Decimal(15, 2)
  leadTimeDays Int       @default(1)
  validFrom    DateTime?
  validTo      DateTime?
  isActive     Boolean   @default(true)
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt

  tenant  Tenant  @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  company Company @relation(fields: [companyId], references: [id], onDelete: Cascade)
  vendor  Contact @relation(fields: [vendorId], references: [id], onDelete: Cascade)
  product Product @relation(fields: [productId], references: [id], onDelete: Cascade)
  uom     Uom     @relation(fields: [uomId], references: [id], onDelete: Restrict)

  @@index([tenantId, companyId, vendorId, productId])
  @@index([tenantId, companyId, isActive])
  @@map("mod_vendor_product_prices")
}
```

### 4.2 Document Numbering & Workflow Transitions
1. **Document Numbering**: Atomic counter via `CompanyDocumentSequence` with `type: 'PURCHASE_ORDER'`.
   - Format: `PO/{YEAR}/{SEQUENCE:06d}` (e.g. `PO/2026/000001`).
   - RFQs share the same sequence to maintain an unbroken commercial audit trail upon confirmation.
2. **State Machine**:
   - `DRAFT` $\rightarrow$ `RFQ_SENT`: Transitions RFQ to vendor inquiry.
   - `DRAFT` / `RFQ_SENT` $\rightarrow$ `CONFIRMED`: Finalizes legal procurement commitment; captures `confirmedAt`.
   - `DRAFT` / `RFQ_SENT` / `CONFIRMED` $\rightarrow$ `CANCELLED`: Terminal state with mandatory `cancelReason`.
3. **Calculations**: Handled strictly via backend Decimal arithmetic:
   $$\text{subtotal} = \sum (\text{qty} \times \text{unitPrice})$$
   $$\text{discountAmount} = \text{subtotal} \times \frac{\text{discountPercent}}{100}$$
   $$\text{totalAmount} = \text{subtotal} - \text{discountAmount}$$

---

## 5. Shared View System Design (`ViewSwitcher.vue`)

### 5.1 Component Architecture
`apps/web/src/components/common/ViewSwitcher.vue`:
- Supports view modes: `'list' | 'kanban' | 'grid'`.
- Props: `availableViews: ('list' | 'kanban' | 'grid')[]`, `modelValue: string`.
- Emits: `update:modelValue`.
- Visual styling: Compact button pill group adhering to Sage & Ivory theme tokens.

### 5.2 Module View Mappings
- **Contacts**: List (`mdi-format-list-bulleted`), Cards/Grid (`mdi-view-grid-outline`).
- **Products**: List (`mdi-format-list-bulleted`), Cards/Grid (`mdi-view-grid-outline`).
- **CRM Opportunities**: Kanban Pipeline (`mdi-view-column-outline`), List Table (`mdi-format-list-bulleted`).
- **Sales & Purchase**: List Table (`mdi-format-list-bulleted`), Status Kanban (`mdi-view-column-outline`).

---

## 6. Smart Button Architecture (`RecordSmartButtons.vue`)

### 6.1 Component Design
`apps/web/src/components/common/RecordSmartButtons.vue`:
- Displayed in the top right of record detail views.
- Contract per button item:
  ```typescript
  interface SmartButtonItem {
    id: string;
    icon: string;
    label: string;
    count?: number | null;
    to?: { path: string; query?: Record<string, string> };
    permission?: string;
    module?: string;
    disabled?: boolean;
    disabledTooltip?: string;
  }
  ```
- If target module is uninstalled, button is completely hidden.
- If user lacks permission, button is hidden or disabled.
- Clicking a button invokes `workspaceStore.openTab()` with query parameters filtering the target view.

### 6.2 Cross-Module Relationship Queries
All counts are backed by real database aggregate queries (`count` / `groupBy`):
1. **Contact Smart Buttons**:
   - Total Sales Orders: `prisma.salesOrder.count({ where: { tenantId, companyId, customerId: contact.id } })`
   - Total Purchase Orders: `prisma.purchaseOrder.count({ where: { tenantId, companyId, vendorId: contact.id } })`
   - Active Opportunities: `prisma.crmRecord.count({ where: { tenantId, companyId, contactId: contact.id, status: 'ACTIVE' } })`
2. **Product Smart Buttons**:
   - Sales Order Lines count: `prisma.salesOrderLine.count({ where: { tenantId, companyId, productId } })`
   - Purchase Order Lines count: `prisma.purchaseOrderLine.count({ where: { tenantId, companyId, productId } })`
3. **Sales Order Smart Buttons**:
   - Customer Link: Direct navigation to `/contacts/:customerId`.
   - Opportunity Link (if linked): Direct navigation to `/crm/opportunities/:opportunityId`.
4. **Purchase Order Smart Buttons**:
   - Vendor Link: Direct navigation to `/contacts/:vendorId`.
   - Alternatives Count: `prisma.purchaseOrder.count({ where: { tenantId, companyId, alternativeGroupId: po.alternativeGroupId } })`

---

## 7. Full-Page Form Migration Plan

### 7.1 UX Convention
To eliminate congested modal dialogs for complex business records:
- Clicking **"Buat Baru"** (New) opens a full content page in a Workspace Tab (`/module/new`).
- Clicking **"Ubah"** (Edit) opens the existing record in edit mode (`/module/:id/edit`).
- Every full-page form includes:
  - Top header: Record Title, Document Badges, Action Buttons ("Simpan", "Batal").
  - Unsaved changes dirty state detection.
  - Discard confirmation dialog if unsaved modifications exist.
  - Keyboard shortcut: `Ctrl + S` to save.

### 7.2 Forms Migrated in Phase 9
1. **Contacts**: Migrated from `ContactFormModal.vue` to `ContactFormView.vue` (`/contacts/new`, `/contacts/:id/edit`).
2. **Products**: Migrated from `ProductFormModal.vue` to `ProductFormView.vue` (`/products/new`, `/products/:id/edit`).
3. **CRM Leads**: Migrated from `LeadFormModal.vue` to `LeadFormView.vue` (`/crm/leads/new`, `/crm/leads/:id/edit`).
4. **CRM Opportunities**: Migrated from `OpportunityFormModal.vue` to `OpportunityFormView.vue` (`/crm/opportunities/new`, `/crm/opportunities/:id/edit`).
5. **Purchase Orders**: Built from inception as `PurchaseOrderFormView.vue` (`/purchase/orders/new`, `/purchase/orders/:id/edit`).

---

## 8. Document PDF Generation Architecture

### 8.1 PDF Engine: `pdfkit`
`pdfkit` is selected for server-side generation:
- Pure JavaScript runtime: Zero external binaries or OS-specific Chromium headless browsers required.
- Robust streaming: Directly pipes generated PDF buffers to Express `res` stream with `Content-Type: application/pdf`.
- Native vector graphics, tables, precise millimeter/point positioning, custom font weights, and pagination (`bufferPages: true`).

### 8.2 Standard Document Layout
- **Page Size**: A4 (`[595.28, 841.89]`), 40pt margins.
- **Header**: Company Name, Company Code, Address, Phone, Email, Currency badge.
- **Document Title**: e.g., "PENAWARAN HARGA (QUOTATION)", "SURAT PESANAN PENJUALAN (SALES ORDER)", "PERMINTAAN PENAWARAN HARGA (RFQ)", "SURAT PESANAN PEMBELIAN (PURCHASE ORDER)".
- **Metadata Grid**: Document Number, Date, Valid Until / Expected Date, Created By.
- **Customer / Vendor Snapshot Block**: Name, Address, Contact details.
- **Line Items Table**: Number, Product Name & SKU, Description, Quantity, Satuan (UoM), Unit Price, Discount (%), Subtotal.
- **Summary**: Subtotal, Total Diskon, Grand Total in IDR currency formatting (`Rp X.XXX.XXX`).
- **Footer**: Notes, Terms & Conditions, Dual Signature Blocks (Prepared By, Authorized By / Approved By), Page Numbers ("Halaman X dari Y").

### 8.3 Endpoints
- `GET /api/v1/sales/orders/:id/pdf?type=quotation`
- `GET /api/v1/sales/orders/:id/pdf?type=order`
- `GET /api/v1/purchase/orders/:id/pdf?type=rfq`
- `GET /api/v1/purchase/orders/:id/pdf?type=po`

---

## 9. Future Integration Contracts (Inventory & Invoicing)

### 9.1 Delivery Orders & Goods Receipts (Inventory Module)
- **Sales Confirmation Event**: When `salesOrder.confirm()` is executed, it does NOT alter stock balances. Once the Inventory module is created in a future phase, it will consume `sales.order.confirmed` to spawn a `StockPicking(type: OUTGOING)`.
- **Purchase Confirmation Event**: When `purchaseOrder.confirm()` is executed, it does NOT alter stock balances. The future Inventory module will consume `purchase.order.confirmed` to spawn a `StockPicking(type: INCOMING)`.
- **Phase 9 Contract**: Smart buttons for "Pengiriman" (Delivery) and "Penerimaan Barang" (Receipts) remain hidden or marked with an informational tooltip until the Inventory module is activated.

### 9.2 Invoicing, Down Payments & Vendor Bills (Accounting Module)
- **Down Payment Invoices**: Require real invoicing entities with tax accounting, ledger lines, and balance reconciliation. They are not simulated or mocked.
- **Vendor Bill 3-Way Matching**: Requires comparison between Purchase Order, Goods Receipt, and Vendor Bill.
- **Phase 9 Contract**: Future contracts for `createInvoiceFromSalesOrder()` and `createBillFromPurchaseOrder()` are formally specified as TypeScript interfaces in `@nusa-erp/core-manifest` without fabricating fake database records.

---

## 10. Testing & Verification Plan

### 10.1 Automated Backend Tests
- `apps/api/test/purchase.e2e.mjs`:
  - Complete lifecycle: `DRAFT` $\rightarrow$ `RFQ_SENT` $\rightarrow$ `CONFIRMED`.
  - Cancellation rules and validation checks.
  - Multi-tenant and company isolation enforcement.
  - Atomic sequence generation under high concurrency.
  - Vendor price list lookup and deterministic price selection.
  - Alternative RFQs creation and price comparison aggregations.
- `apps/api/test/pdf.e2e.mjs`:
  - Validates PDF generation HTTP 200 responses with `application/pdf` binary headers for Sales and Purchase documents.

### 10.2 Frontend Build & TypeScript Verification
- `pnpm --filter @nusa-erp/core-manifest build`
- `pnpm --filter @nusa-erp/api build`
- `pnpm --filter @nusa-erp/web build`
- `pnpm typecheck` across all workspace projects.

### 10.3 Manual Browser Verification Checklist
1. **Katalog Aplikasi**: Verify Purchase appears in `/admin/apps` with dependencies on Contacts and Products.
2. **Purchase Workflow**:
   - Create new RFQ via full-page form.
   - Add lines with UoM and vendor price suggestions.
   - Send RFQ (`RFQ_SENT`), confirm PO (`CONFIRMED`).
   - Print PDF for RFQ and PO.
3. **Vendor Price Comparison**:
   - Create alternative RFQ for different vendor.
   - Compare pricing in `/purchase/comparison`.
4. **Full-Page Form Navigation**:
   - Verify Contacts, Products, CRM Leads, and CRM Opportunities open in full tabs/pages.
   - Verify unsaved changes confirmation dialog.
5. **Smart Buttons**:
   - Open Contact detail, verify live counts of Sales and Purchase orders.
   - Click smart button, verify target tab opens with active filters.
6. **CRM Pipeline**:
   - Verify drag-and-drop between stages with visual drop zone highlights and keyboard stage menu.
