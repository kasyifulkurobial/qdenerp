# Phase 18 — Functional parity roadmap (reference: Odoo 19 Community + Enterprise)

Goal: close the functional gaps between Nusa ERP and Odoo 19 that matter for Indonesian SMEs. Odoo is the **feature
reference only** — AGENTS.md still applies: never copy Odoo's code, framework or UI. Each package below is designed and
built the Nusa way (Prisma + NestJS services, Vue pages with the record header, smart buttons, in-tab navigation,
English UI, Indonesian printed documents) and ships on its own with e2e tests and browser QA.

Sources of the gap analysis (2026-10-24): Odoo `odoo/addons` and `enterprise` (crm, sales_team, utm, sale,
sale_management, sale_stock, sale_subscription, purchase, stock, account*, point_of_sale, pos_restaurant, project, mrp)
compared with `apps/api/prisma/schema.prisma`, the API modules, web views and module manifests.

## Where Nusa stands
The core flows exist and are tested end to end: lead → opportunity → quotation → sales order → delivery → invoice →
payment; RFQ → PO → receipt → bill (three-way matching); double-entry ledger, period locks, financial reports; PPN with
DPP nilai lain and e-Faktur Coretax; POS with sessions, refunds, cash rounding; restaurant tables and kitchen; projects
with timesheets; multi-company and licensing. What is missing is mostly the **surrounding data and configuration**
(teams, tags, UTM, payment terms, pricelists on sales, templates), **shared foundations** (email, chatter, generic
activities, scheduler) and a few **accounting/stock fundamentals** (inventory valuation, PPh, lots/serials).

## Shared foundations (needed by several packages)
| Foundation | Used by | Size |
|---|---|---|
| Payment terms (net days, instalments) on partner, SO, PO, invoice due dates | Sales, Purchase, Invoicing | M |
| Shared pricelists (qty tiers, category/product scope, dates, formula) resolved for Sales as well as POS | Sales, POS, Retail | M |
| Salesperson + Sales Teams (members, leader, target) | CRM, Sales, reporting | S |
| UTM (campaign, medium, source) | CRM, Sales | S |
| Outbound email (SMTP per company, templates, send log) | quotations, invoices, reminders, follow-ups | M |
| Chatter: messages, log notes, tracked changes, attachments on any record | all documents | L |
| Generic activities with configurable types and plans (any record) | CRM, Sales, Purchase, Invoicing | M |
| Job scheduler (cron) | subscriptions, assignment, reminders, follow-ups | S |

## Phase 18 packages (proposed order)

### 18.1 CRM & Sales data model — **M** (first)
- CRM: Sales Teams, Tags, Lost Reasons (master), UTM campaign/medium/source, priority 0–3 stars, company/job/website/
  address on leads, closed and stage-change dates, stage options (won stage, folded, requirements); kanban folding,
  tags, stars, won/lost ribbons; duplicate detection by email/phone/company.
- Sales header and "Other Info": salesperson, team, customer reference, tags, invoice/delivery address, payment term,
  pricelist, warehouse, delivery date, source document, opportunity, campaign/medium/source.
- Order lines: sections and notes; optional products.
- Menus: CRM Sales (My Pipeline, My Activities, My Quotations, Teams, Customers), Reporting (Forecast, Pipeline, Leads,
  Activities), Configuration (Teams, Tags, Lost Reasons, UTM, Stages, Activity Types); Sales Orders / To Invoice /
  Products / Reporting / Configuration.
- Includes the payment term, pricelist, salesperson/team and UTM foundations.

#### 18.1 delivery steps
- **18.1a Foundations:** core `commercial` (Sales Teams with leader, members and invoicing target; Tags shared by CRM
  records and sales orders; UTM campaigns/mediums/sources) and core `payment-terms` (lines: percent or balance, days,
  end of month; schedule/due-date calculator in core-manifest), CRM Lost Reasons; seeded defaults per company;
  Configuration pages; grouped dropdown menus in the topbar (manifest navigation items get an optional `group` and
  `section`), CRM and Sales menus restructured like Odoo's (only items whose pages exist).
  Permissions: everyone in the company reads; teams/tags/UTM are edited with `crm.manage` or `sales.manage`, payment terms
  with `invoicing.manage`, `sales.manage` or `purchase.manage`, lost reasons with `crm.stages.manage`.

##### 18.1a Technical Specification & Scope
1. **Shared Contracts (`packages/core-manifest`)**:
   - `commercial.ts`: DTOs for `SalesTeam`, `SalesTeamMember`, `Tag`, `UtmCampaign`, `UtmMedium`, `UtmSource`, `CrmLostReason`.
   - `payment-terms.ts`: DTOs for `PaymentTerm`, `PaymentTermLine` (`valueType`: `PERCENT` | `FIXED` | `BALANCE`), and `computePaymentDueDates(term, baseAmount, invoiceDate)`.
   - `navigation.ts`: `NavigationItem` supports nested `children` for dropdown grouping in contextual navigation.
2. **Database Models (`apps/api/prisma/schema.prisma`)**:
   - `SalesTeam` (`name`, `leaderId`, `invoicingTarget`, `sequence`, `isActive`) & `SalesTeamMember` (`teamId`, `userId`).
   - `Tag` (`name`, `colorHex`) with link models `CrmRecordTag` and `SalesOrderTag`.
   - `UtmCampaign`, `UtmMedium`, `UtmSource` (company-scoped masters with `name`, `isActive`).
   - `CrmLostReason` (`name`, `sequence`, `isActive`).
   - `PaymentTerm` (`name`, `note`, `sequence`, `isActive`) & `PaymentTermLine` (`valueType`, `value`, `days`, `endOfMonth`, `sequence`).
3. **Backend API (`apps/api/src/core`)**:
   - `core/commercial`: controllers & services for sales-teams, tags, utm, crm-lost-reasons.
   - `core/payment-terms`: controller & service for payment-terms CRUD.
   - `core/bootstrap`: seed defaults for all new entities on dev company bootstrap.
4. **Frontend Web (`apps/web`)**:
   - `ContextualNav.vue`: support grouped dropdowns when navigation items contain `children`.
   - Manifests update for CRM & Sales to group topbar menus (Orders, Reporting, Configuration).
   - CRUD views for Payment Terms, Sales Teams, Tags, Lost Reasons, UTM.
5. **Verification (Completed)**:
   - Unit tests: `apps/api/test/payment-terms.unit.mjs` (6/6 passing).
   - E2E tests: `apps/api/test/commercial.e2e.mjs` (10/10 passing against live API).
   - Typecheck verification: `pnpm --filter @nusa-erp/web typecheck` (0 errors), `pnpm --filter @nusa-erp/api typecheck` (0 errors), `pnpm build:manifest` (0 errors).
   - Status: **Shipped and Verified (2026-10-24)**.

- **18.1b CRM Enhancements & Stage Configuration:**
  1. **Data Model Updates (`CrmRecord` & `PipelineStage` in `schema.prisma`)**:
     - `CrmRecord`: add `teamId` (FK `SalesTeam`), `priorityStars` (Int 0–3, stars), `tags` (`CrmRecordTag[]`), `contactTitle` / `jobPosition`, `website`, `street`, `street2`, `city`, `province`, `postalCode`, `lostReasonId` (FK `CrmLostReason`), `lostReasonDetail` (String), `dateClosed` (DateTime), `dateStageChange` (DateTime), `utmCampaignId`, `utmMediumId`, `utmSourceId`.
     - `PipelineStage`: add `isWonStage` (Boolean default false), `isFolded` (Boolean default false), `requirements` (String text instructions for moving to stage).
  2. **Backend API (`apps/api/src/modules/crm`)**:
     - Support filtering by `teamId`, `tagId`, `priorityStars`, `myOnly` (assigned to actor) in pipeline, leads, opportunities.
     - Lost modal endpoint: assign `lostReasonId` and `lostReasonDetail` when status is marked LOST; auto-disconnect on reopen.
     - Won transition: auto-set `dateClosed` and status `WON` when moving to a stage marked `isWonStage: true`.
     - Duplicate detection endpoint (`GET /crm/check-duplicate?email=...&phone=...&name=...`).
  3. **Frontend Web Views (`apps/web/src/views/crm`)**:
     - `PipelineKanbanView.vue`: fold/unfold collapsed columns (`isFolded`), won/lost ribbons, priority 0-3 star rating widget, tag chips, quick filter ("My Pipeline"), team select filter.
     - `CrmRecordFormView.vue` & `CrmRecordDetailView.vue`: Priority stars (0-3), Sales Team select, Tag multiple select with color chips, UTM fields in marketing section, contact address fields, duplicate detection warning banner.
     - `OpportunityLostModal.vue`: replace plain text note with master `CrmLostReason` select + optional detail note.
     - `PipelineStageFormView.vue` & `PipelineStagesView.vue`: "Won Stage" checkbox, "Folded in Kanban" checkbox, and "Stage Requirements" criteria textarea with visual badges.
  4. **Verification (Completed)**:
     - Automated E2E test suite: `apps/api/test/crm-parity.e2e.mjs` (11/11 passing, 100% pass).
     - Regression E2E test suite: `apps/api/test/commercial.e2e.mjs` (10/10 passing).
     - Typecheck verification: `pnpm --filter @nusa-erp/web typecheck` (0 errors), `pnpm --filter @nusa-erp/api typecheck` (0 errors).
     - Status: **Shipped and Verified (2026-10-24)**.

- **18.1c Sales Order Enhancements & "Other Info" Parity:**
  1. **Data Model Updates (`apps/api/prisma/schema.prisma`)**:
     - `SalesOrder`: add `salespersonId` (FK `User`), `teamId` (FK `SalesTeam`), `customerReference` (String varchar 100), `invoiceAddressSnapshot` (String), `deliveryAddressSnapshot` (String), `paymentTermId` (FK `PaymentTerm`), `priceListId` (FK `PriceList`), `warehouseId` (FK `Warehouse`), `deliveryDate` (DateTime), `sourceDocument` (String varchar 100), `utmCampaignId` (FK `UtmCampaign`), `utmMediumId` (FK `UtmMedium`), `utmSourceId` (FK `UtmSource`).
     - `SalesOrderLine`: add `lineType` enum (`PRODUCT`, `SECTION`, `NOTE`, default `PRODUCT`), `isOptional` (Boolean default false).
     - `Invoice`: add `paymentTermId` (FK `PaymentTerm`).
  2. **Core Manifest & Shared Contracts (`packages/core-manifest/src/sales.ts`)**:
     - Update `SalesOrderLineDto` and inputs with `lineType` and `isOptional`.
     - Update `SalesOrderListItemDto`, `SalesOrderDetailDto`, and input DTOs with all "Other Info" fields and tag IDs.
  3. **Backend API (`apps/api/src/modules/sales`)**:
     - Sales line calculation: SECTION and NOTE lines bypass numerical pricing (0 quantity/subtotal/tax).
     - Pricelist integration: automatic price resolution from `PriceList` items if selected.
     - Tag associations: sync with `SalesOrderTag`.
     - Invoicing bridge: forward `paymentTermId` to generated invoices and calculate installment due dates.
  4. **Frontend Web Views (`apps/web/src/views/sales`)**:
     - `SalesOrderLines.vue`: add "Add a section" and "Add a note" actions; render section banner and note rows; optional product flag.
     - `SalesOrderFormView.vue`: add "Other Info" tab with Salesperson, Sales Team, Customer Reference, Tags, Addresses, Payment Terms, Pricelist, Warehouse, Delivery Date, Source Document, and UTM tracking. Full-width form container.
     - `SalesOrderDetailView.vue`: render "Other Info" tab and sections/notes hierarchy on lines.
  5. **Verification (Completed)**:
     - Automated E2E test suite: `apps/api/test/sales-parity.e2e.mjs` (8/8 passing, 100% pass covering Other Info, section/note lines, optional lines excluded from total, dynamic pricelist lookup, and invoicing due date calculation).
     - Regression E2E test suites: `apps/api/test/crm-parity.e2e.mjs` (11/11 passing), `apps/api/test/commercial.e2e.mjs` (10/10 passing).
     - Typecheck verification: `pnpm --filter @nusa-erp/web typecheck` (0 errors), `pnpm --filter @nusa-erp/api typecheck` (0 errors), `pnpm build:manifest` (0 errors).
     - Status: **Shipped and Verified (2026-10-24)**.

### 18.2 Quotation sending and invoicing status — **M**
- Outbound email foundation; "Send by email" with the quotation PDF; WhatsApp share link.
- Sales order invoice status (nothing / to invoice / invoiced / upselling); "To Invoice" menu; lock and "set to quotation".
- Quotation templates (lines, sections, optional lines, validity, terms).

#### 18.2 Technical Specification & Scope
1. **Data Model Updates (`apps/api/prisma/schema.prisma`)**:
   - `enum SalesOrderInvoiceStatus { NOTHING, TO_INVOICE, INVOICED, UPSELLING }`.
   - `SalesOrder`: add `invoiceStatus` (default `NOTHING`), `isLocked` (Boolean default false), `lockedAt` (DateTime), `lockedById` (FK `User`), `templateId` (FK `QuotationTemplate`).
   - `QuotationTemplate`: `id`, `tenantId`, `companyId`, `name`, `validityDays`, `notes`, `termsAndConditions`, `isActive`, `sequence`.
   - `QuotationTemplateLine`: `id`, `tenantId`, `companyId`, `templateId`, `sequence`, `lineType`, `productId`, `name`, `quantity`, `uomId`, `unitPrice`, `discountPercent`, `isOptional`.
   - `MailLog`: `id`, `tenantId`, `companyId`, `recipientEmail`, `recipientName`, `subject`, `bodyText`, `documentType`, `documentId`, `documentNumber`, `hasAttachment`, `attachmentName`, `status`, `sentAt`, `createdById`.
2. **Shared Contracts (`packages/core-manifest`)**:
   - `sales.ts`: DTOs for `SalesOrderInvoiceStatus`, `QuotationTemplate`, `QuotationTemplateLine`, `SendOrderEmailInput`, `SendOrderEmailResultDto`, `OrderWhatsAppShareDto`.
   - Update `SalesOrderDetailDto` and `SalesOrderListItemDto` with `invoiceStatus`, `isLocked`, `templateId`.
3. **Backend API (`apps/api/src`)**:
   - `core/mail`: `MailService` with logging to `MailLog` table and outbound email dispatch.
   - `modules/sales`:
     - Quotation Templates CRUD: `GET/POST /sales/quotation-templates`, `GET/PUT/DELETE /sales/quotation-templates/:id`.
     - Email Sending: `POST /sales/orders/:id/send-email` (generates PDF, logs mail, transitions `DRAFT` -> `SENT`).
     - WhatsApp Share: `GET /sales/orders/:id/whatsapp-share` (Indonesian localized greeting, document info, payment summary, and direct `wa.me` URL).
     - Order Locking: `POST /sales/orders/:id/lock` & `POST /sales/orders/:id/unlock`.
     - Set to Quotation: `POST /sales/orders/:id/set-to-quotation` (reverts confirmed/cancelled orders without active invoices back to `DRAFT`).
     - Automatic `invoiceStatus` calculation: compute status on confirm, delivery, and invoice creation/cancel.
     - Filter "To Invoice": `GET /sales/orders/to-invoice` (`invoiceStatus: TO_INVOICE`).
4. **Frontend Web Views (`apps/web/src/views/sales`)**:
   - `SalesOrderFormView.vue`: Quotation template selector that automatically fills lines, expiration date, and terms.
   - `SalesOrderDetailView.vue`:
     - Smart buttons: "Send by Email" modal (with email preview and PDF toggle), "WhatsApp Share" dialog with quick-copy and open link.
     - Header actions: "Lock" / "Unlock", "Set to Quotation" button with guard confirmation.
     - Invoice status badge (`Nothing`, `To Invoice`, `Invoiced`, `Upselling`) and Lock status indicator.
   - `SalesOrdersListView.vue`: Support filter by invoice status and visual status badges.
   - `OrdersToInvoiceView.vue` (under Sales > To Invoice > Orders to Invoice).
   - `QuotationTemplatesListView.vue` & `QuotationTemplateFormView.vue` (under Sales > Configuration > Quotation Templates).
   - Manifest navigation update for `sales.manifest.ts` to include "To Invoice" and "Quotation Templates".
5. **Verification (Completed)**:
   - Automated E2E test suite: `apps/api/test/sales-invoice-status.e2e.mjs` (12/12 passing, 100% pass covering templates CRUD, quotation from template, email send & DRAFT->SENT transition, WhatsApp share link, order confirmation & TO_INVOICE calculation, order locking & guard against editing, Orders to Invoice query, invoice creation & INVOICED transition, set to quotation guard & reversal).
   - Full regression test run: `sales-parity.e2e.mjs` (8/8 passing), `crm-parity.e2e.mjs` (11/11 passing), `commercial.e2e.mjs` (10/10 passing).
   - Typechecks across `core-manifest`, `apps/api` (`tsc --noEmit`), and `apps/web` (`vue-tsc --noEmit`): 0 errors.
   - Status: **Shipped and Verified (2026-10-25)**.


### 18.3 Activities and chatter — **L**
- Activity types (delay, chaining) and plans; activities on any record; "My Activities" across apps; reminders.
- Chatter on CRM records, quotations/orders, invoices, purchase orders, contacts (messages, log notes, tracked changes,
  attachments).

#### 18.3 Technical Specification & Scope
1. **Data Model Updates (`apps/api/prisma/schema.prisma`)**:
   - `ActivityType`: `id`, `tenantId`, `companyId`, `name`, `icon`, `sequence`, `defaultSummary`, `defaultDelayDays`, `nextActivityTypeId` (chaining), `isActive`.
   - `RecordActivity`: `id`, `tenantId`, `companyId`, `documentType` (`CRM_RECORD`, `SALES_ORDER`, `INVOICE`, `PURCHASE_ORDER`, `CONTACT`, etc.), `documentId`, `documentNumber`, `activityTypeId`, `summary`, `note`, `dueDate`, `assignedToId`, `createdById`, `status` (`PLANNED`, `DONE`, `CANCELLED`), `doneAt`, `feedback`.
   - `ChatterMessage`: `id`, `tenantId`, `companyId`, `documentType`, `documentId`, `messageType` (`NOTE`, `MESSAGE`, `TRACKING`), `body`, `trackingData` (Json), `authorId`, `createdAt`, `updatedAt`.
   - `ChatterAttachment`: `id`, `tenantId`, `companyId`, `documentType`, `documentId`, `messageId`, `fileName`, `fileSize`, `mimeType`, `fileData` (Text base64 data URI), `uploadedById`, `createdAt`.
2. **Shared Contracts (`packages/core-manifest`)**:
   - `collaboration.ts`: DTOs for `ActivityTypeDto`, `CreateActivityTypeInput`, `UpdateActivityTypeInput`, `RecordActivityDto`, `CreateRecordActivityInput`, `UpdateRecordActivityInput`, `MarkActivityDoneInput`, `ActivitySummaryDto`, `ChatterMessageDto`, `CreateChatterMessageInput`, `TrackingChangeItem`, `ChatterAttachmentDto`, `CreateChatterAttachmentInput`, `DocumentChatterFeedDto`.
3. **Backend API (`apps/api/src/core/collaboration`)**:
   - `ActivityTypesService` & `ActivityTypesController`: Activity types CRUD and auto-seeding defaults (Email, Call, Meeting, To-Do, Upload Document).
   - `RecordActivitiesService` & `RecordActivitiesController`: Activities query, summary counters (overdue, today, future), scheduling, mark-done with feedback & chaining suggestion, and cancellation.
   - `ChatterService` & `ChatterController`: Feed aggregation (ChatterMessages + MailLogs + completed activities in chronological order), posting notes & messages, field audit tracking helper, attachment upload and retrieval.
4. **Frontend Web Views & Components (`apps/web`)**:
   - `RecordChatter.vue`: Reusable bottom container for documents with tabs for Chatter timeline & Attachments, top action bar (Log note, Send message, Schedule activity), pending activity cards with Overdue/Today/Planned color indicators, inline "Mark Done" (with feedback modal) and "Cancel".
   - Embed into core record views: `CrmRecordDetailView.vue`, `SalesOrderDetailView.vue`, `InvoiceDetailView.vue`, `PurchaseOrderDetailView.vue`, `ContactDetailView.vue`.
   - `MyActivitiesView.vue`: Centralized activity dashboard with status filters (Overdue, Today, Future, Done), document type grouping, and direct navigation links to open record workspace tabs.
   - `GlobalTopbar.vue`: Activity icon with badge showing pending activities count and quick-access dropdown.
   - `ActivityTypesView.vue` & `ActivityTypeFormView.vue`: Master configuration for activity types and chaining.
5. **Verification (Completed)**:
   - Automated E2E test suite: `apps/api/test/activities-chatter.e2e.mjs` (14/14 passing, 100% pass covering auto-seeding defaults, activity types chaining, scheduling activities on documents, summary counts, update, mark done with feedback note, next activity chaining recommendation, cancellation audit tracking, internal log notes, discussion messages, attachments upload/retrieval, and aggregated chatter feed).
   - Full regression test run: `sales-invoice-status.e2e.mjs` (12/12 passing), `sales-parity.e2e.mjs` (8/8 passing), `commercial.e2e.mjs` (10/10 passing).
   - Typechecks across monorepo: `core-manifest` (`tsc -b`), `apps/api` (`tsc --noEmit`), and `apps/web` (`vue-tsc --noEmit`): 0 errors.
   - Monorepo production build: `pnpm build` completed with code 0.
   - Visual QA verified in real browser:
     - Topbar Activities icon with badge indicator and quick activities menu.
     - Centralized "My Activities" dashboard (`/crm/activities` & `/activities/my`) with urgency tabs (Planned, Overdue, Today, Upcoming, Done, All), documents filter, team scope toggle, and schedule modal.
     - "Activity Types" master management (`/crm/activity-types` & `/sales/activity-types`) with chaining configuration and delay days.
     - Universal `RecordChatter` embedded on records (`CrmRecordDetailView`, `SalesOrderDetailView`, `InvoiceDetailView`, `PurchaseOrderDetailView`) with top action bar, urgency-badged pending activity cards, and aggregated chronological feed.
   - Status: **Shipped and Verified (2026-10-28)**.


### 18.4 Accounting and stock fundamentals — **L** (must-have for trading businesses)

#### 18.4a PPh Withholding (PPh 23, 4(2), 21) & Register Bukti Potong — Technical Specification & Scope
1. **Data Model Updates (`apps/api/prisma/schema.prisma`)**:
   - `enum WithholdingTaxType { PPH_23, PPH_4_2, PPH_21, PPH_22 }`.
   - `enum WithholdingCertificateStatus { POSTED, SETTLED, REPORTED, CANCELLED }`.
   - `WithholdingTaxCode` (`core_withholding_tax_codes`): `id`, `tenantId`, `companyId`, `code` (unique per company), `name`, `taxType` (`WithholdingTaxType`), `taxObjectCode` (DJP e-Bupot code, e.g. `24-104-01`), `scope` (`TaxScope`: `SALE` | `PURCHASE`), `rate` (Decimal 5,2), `isActive`.
   - `Invoice`: add `withholdingTaxTotal` (`Decimal(15,2) @default(0)`). `totalAmount` = `untaxedTotal + taxTotal - withholdingTaxTotal`.
   - `InvoiceLine`: add `withholdingTaxCodeId` (FK `WithholdingTaxCode`), `withholdingTaxNameSnapshot`, `withholdingTaxType` (`WithholdingTaxType?`), `withholdingTaxObjectCode`, `withholdingTaxRate` (`Decimal(5,2) @default(0)`), `withholdingTaxAmount` (`Decimal(15,2) @default(0)`).
   - `PurchaseOrder`: add `withholdingTaxTotal` (`Decimal(15,2) @default(0)`).
   - `PurchaseOrderLine`: add `withholdingTaxCodeId`, `withholdingTaxNameSnapshot`, `withholdingTaxType`, `withholdingTaxObjectCode`, `withholdingTaxRate`, `withholdingTaxAmount`.
   - `WithholdingCertificate` (`mod_invoicing_withholding_certificates`): `id`, `tenantId`, `companyId`, `certificateNumber`, `certificateDate`, `invoiceId`, `invoiceNumberSnapshot`, `direction` (`OUTBOUND_VENDOR` | `INBOUND_CUSTOMER`), `partnerId`, `partnerNameSnapshot`, `partnerTaxIdTypeSnapshot`, `partnerTaxIdSnapshot`, `partnerNitkuSnapshot`, `partnerAddressSnapshot`, `withholdingTaxCodeId`, `taxType`, `taxObjectCode`, `taxNameSnapshot`, `grossAmount` (DPP), `taxRate`, `taxAmount`, `status` (`WithholdingCertificateStatus`), `ntpn`, `settledAt`, `reportedPeriod` (`YYYY-MM`), `notes`, `createdById`.
2. **Shared Contracts (`packages/core-manifest`)**:
   - `tax-calc.ts`: Add `WithholdingTaxType`, `WithholdingTaxRule`, `WithholdingTaxCodeDto`, `WithholdingTaxCodeInput`, `WithholdingCertificateDto`, `WithholdingSummaryDto`. Update `computeTaxedLine` and `sumLineAmounts` to support optional `withholdingTax` (whole-Rupiah `round0(untaxedAmount * rate / 100)`), deducting `withholdingTaxTotal` from `totalAmount`.
   - `invoicing.ts` & `purchase.ts`: Extend line & document DTOs and payloads with withholding tax fields and Bukti Potong DTOs.
3. **Backend API (`apps/api/src`)**:
   - `core/taxes`: `WithholdingTaxesService` & endpoints (`GET/POST/PUT /taxes/withholding`) with auto-seeded defaults per company (`PPH23-JASA`, `PPH23-SEWA`, `PPH42-SEWA`, `PPH21-AHLI`, `PPH23-DIPOTONG`, `PPH42-DIPOTONG`). Available to both PKP and non-PKP companies.
   - `modules/invoicing/invoicing.constants.ts`: Add operational COA roles: `WITHHOLDING_PAYABLE_23` (`2320`), `WITHHOLDING_PAYABLE_4_2` (`2330`), `WITHHOLDING_PAYABLE_21` (`2340`), `WITHHOLDING_PAYABLE_22` (`2350`), `PREPAID_TAX_23` (`1420`), `PREPAID_TAX_4_2` (`1430`), `PREPAID_TAX_22` (`1440`).
   - `modules/invoicing/invoices.service.ts`:
     - Compute per-line withholding tax and deduct `withholdingTaxTotal` from `totalAmount`.
     - On `post()`: post balanced journal lines to the corresponding PPh Payable (`2320`/`2330`/`2340`) on vendor bills (credit) or Prepaid PPh (`1420`/`1430`) on customer invoices (debit), while Payable/Receivable carries the net `totalAmount`. Automatically create `WithholdingCertificate` records grouped by withholding code.
     - On `cancel()`: mark associated `WithholdingCertificate` rows as `CANCELLED`.
     - Credit notes copy and reverse the withholding snapshot.
   - `modules/invoicing/withholding.service.ts`: List & filter Bukti Potong register, update certificate number / NTPN / settlement date / SPT period (`PATCH /invoicing/withholding-certificates/:id`), and SPT Masa PPh + PPN summary (`GET /invoicing/withholding-certificates/summary`).
4. **Frontend Web (`apps/web`)**:
   - `InvoicingConfigurationView.vue` & `WithholdingTaxCodeFormView.vue`: Manage Withholding Tax Codes alongside PPN codes.
   - `InvoiceLinesEditor.vue`, `InvoiceFormView.vue`, `InvoiceDetailView.vue`: Withholding tax column on lines, summary rows (`Withholding Tax (PPh) − Rp ...`), and linked Bukti Potong smart button / section.
   - `WithholdingCertificatesView.vue` (`/invoicing/bukti-potong`): Bukti Potong Register with tabs (All, Vendor Bupot, Customer Bupot, SPT Tax Summary), status badges (`Posted`, `Settled / NTPN`, `Reported`), and modal to record e-Bupot number, NTPN (16 chars), and SPT Masa period.
5. **Verification (Completed)**:
   - Unit tests in `apps/api/test/tax-calc.unit.mjs` (7/7 passing) for PPh withholding calculations & net payable/receivable totals.
   - E2E test suite `apps/api/test/withholding-tax.e2e.mjs` (7/7 passing) covering seeded PPh codes (`PPH23-JASA`, `PPH23-SEWA`, `PPH42-SEWA`, `PPH21-AHLI`, `PPH23-DIPOTONG`, `PPH42-DIPOTONG`), custom PPh 22 code creation, vendor bill with PPN 12% (DPP 11/12) + PPh 23 (2%) and PPh Final 4(2) (10%), balanced ledger entries (`2320` / `2330` / `1420`), auto-generated Bukti Potong (`BUPOT/YYYY/000001`), recording 16-character NTPN & SPT Masa period, customer invoice with prepaid PPh 23, invoice cancellation reversing ledger & Bukti Potong, and SPT Masa PPh/PPN summary.
   - Regression suite `apps/api/test/efaktur.e2e.mjs` (9/9 passing).
   - Typechecks & production builds (`@nusa-erp/core-manifest`, `@nusa-erp/api`, `@nusa-erp/web`): 0 errors.
   - Status: **Shipped and Verified (2026-10-29)**.

#### 18.4b Inventory Valuation (AVCO, FIFO & Standard Cost) & Automatic Stock/COGS Journal Entries — Technical Specification & Scope
1. **Data Model Updates (`apps/api/prisma/schema.prisma`)**:
   - `enum CostingMethod { AVCO, FIFO, STANDARD }`.
   - `enum ValuationMode { AUTOMATED, MANUAL }`.
   - `ProductCategory`: add `costingMethod` (`CostingMethod @default(AVCO)`) and `valuationMode` (`ValuationMode @default(AUTOMATED)`).
   - `Product`: add `averageCost` (`Decimal(15, 2) @default(0.00)`).
   - `StockMovement`: add `unitCost` (`Decimal(15, 4) @default(0)`) and `totalValue` (`Decimal(15, 2) @default(0)`).
   - `JournalEntry`: add optional `stockOperationId` (`String?`) linking automated perpetual stock/COGS journal entries to `StockOperation`.
   - `StockValuationLayer` (`mod_inventory_valuation_layers`):
     - `id`, `tenantId`, `companyId`, `productId`, `movementId` (`@unique`), `operationId`, `journalEntryId` (`String?`).
     - `quantity` (`Decimal(20, 6)` signed base quantity), `remainingQty` (`Decimal(20, 6) @default(0)` for FIFO tracking), `unitCost` (`Decimal(15, 4)`), `totalValue` (`Decimal(15, 2)` signed Rupiah value), `description` (`String?`), `createdAt`.
2. **Shared Contracts (`packages/core-manifest`)**:
   - `product.ts` & `inventory.ts`: Add `CostingMethod`, `ValuationMode`, `StockValuationRowDto`, `StockValuationSummaryDto`, `StockValuationLayerDto`, plus valuation fields on `ProductCategoryDto`, `ProductDto`, `StockOperationDetailDto`, `StockMovementDto`, and `StockBalanceRowDto`.
3. **Backend API (`apps/api/src`)**:
   - `modules/invoicing/invoicing.constants.ts`: Add operational account roles `INVENTORY_ASSET` (`1200 Persediaan Barang Dagang`), `COGS` (`5000 Harga Pokok Penjualan (HPP)`), `INVENTORY_ADJUSTMENT` (`5300 Selisih & Penyesuaian Persediaan`), and default journal `STK` (`Persediaan (Stok)`).
   - `modules/inventory/inventory-valuation.service.ts`:
     - Called inside the `StockOperationsService.validate()` and `postImmediate()` transaction under the per-product advisory lock (`lockProducts`).
     - Resolves each product's category `costingMethod` (`AVCO` default) and `valuationMode` (`AUTOMATED` default).
     - Computes incoming unit cost from linked `PurchaseOrderLine` (untaxed unit price converted to Base UoM) or fallback `product.averageCost > 0 ? product.averageCost : product.purchasePrice`.
     - Updates `product.averageCost` under `AVCO`, tracks/consumes `remainingQty` on `StockValuationLayer` under `FIFO`, and records a `StockValuationLayer` for every boundary-crossing movement (`SUPPLIER`/`CUSTOMER`/`INVENTORY_ADJUSTMENT` ↔ `INTERNAL`/`TRANSIT`).
     - When `valuationMode === 'AUTOMATED'` and `invoicing` is installed, posts a balanced `JournalEntry` in journal `STK`:
       - Goods Receipt (`SUPPLIER` → `INTERNAL`): Dr `1200 Persediaan Barang Dagang`, Cr `1300 Pembelian Persediaan (Belum Dinilai)`.
       - Delivery / POS Sale (`INTERNAL` → `CUSTOMER`): Dr `5000 Harga Pokok Penjualan (HPP)`, Cr `1200 Persediaan Barang Dagang`.
       - Customer Return (`CUSTOMER` → `INTERNAL`): Dr `1200 Persediaan Barang Dagang`, Cr `5000 Harga Pokok Penjualan (HPP)`.
       - Adjustment Gain (`INVENTORY_ADJUSTMENT` → `INTERNAL`): Dr `1200 Persediaan Barang Dagang`, Cr `5300 Selisih & Penyesuaian Persediaan`.
       - Adjustment Loss (`INTERNAL` → `INVENTORY_ADJUSTMENT`): Dr `5300 Selisih & Penyesuaian Persediaan`, Cr `1200 Persediaan Barang Dagang`.
   - `modules/inventory/inventory.controller.ts` & `inventory-reports.service.ts`:
     - `GET /inventory/valuation` (product valuation summary + total inventory value) and `GET /inventory/valuation/layers` (valuation layer ledger).
4. **Frontend Web (`apps/web`)**:
   - `ProductCategoryFormView.vue` & `ProductCategoriesView.vue`: Configure `Costing Method` (`AVCO`, `FIFO`, `STANDARD`) and `Inventory Valuation` (`AUTOMATED`, `MANUAL`).
   - `InventoryValuationView.vue` (`/inventory/valuation`): Valuation summary table (`On Hand`, `Unit Cost`, `Total Value`), total inventory asset KPI, and `Valuation Layers` tab with links to Stock Operations and Journal Entries.
   - `StockOperationDetailView.vue`: Show unit cost, total value, and linked Accounting Journal Entry smart button.
5. **Verification Plan & Results**:
   - E2E test suite `apps/api/test/inventory-lots-expiry.e2e.mjs` on `nusa_erp_test` verifying lot creation, expiry calculations, serial quantity restriction, lot movement ledger, and traceability report.
   - **Status**: Completed & 100% verified (10/10 automated tests passed in `inventory-lots-expiry.e2e.mjs`).

#### 18.5b Reordering Rules (Automated Min/Max Replenishment) — Technical Specification & Scope
1. **Data Model Updates (`apps/api/prisma/schema.prisma`)**:
   - `ReorderingRule` model (`mod_inventory_reordering_rules`):
     - `id`, `tenantId`, `companyId`, `productId`, `locationId`, `warehouseId`, `vendorId` (`String?`), `minQuantity` (`Decimal @db.Decimal(15, 4)`), `maxQuantity` (`Decimal @db.Decimal(15, 4)`), `multipleQuantity` (`Decimal @default(1) @db.Decimal(15, 4)`), `leadTimeDays` (`Int @default(0)`), `isActive` (`Boolean @default(true)`), `createdAt`, `updatedAt`.
     - `@@unique([companyId, productId, locationId])`.
     - Relations to `Tenant`, `Company`, `Product`, `StockLocation`, `Warehouse`, `Contact`.
2. **Shared Contracts (`packages/core-manifest`)**:
   - `ReorderingRuleDto`, `CreateReorderingRulePayload`, `UpdateReorderingRulePayload`, `ReplenishmentSuggestionDto`, `RunReplenishmentResultDto`.
3. **Backend API (`apps/api/src/modules/inventory`)**:
   - `reordering-rules.service.ts` & `reordering-rules.controller.ts`:
     - `GET /inventory/reordering-rules`: list rules with product, location, vendor names and computed current stock.
     - `POST /inventory/reordering-rules`, `PUT /inventory/reordering-rules/:id`, `DELETE /inventory/reordering-rules/:id`.
     - `GET /inventory/replenishment`: compute suggested replenishment orders based on on-hand, reservations, and incoming receipts against min/max.
     - `POST /inventory/replenishment/order`: trigger automated creation of draft RFQ in Purchase module.
4. **Frontend Web (`apps/web`)**:
   - `ReorderingRulesListView.vue` (`/inventory/reordering-rules`): Master table of min/max rules, add/edit modal, current stock indicator.
   - `ReplenishmentView.vue` (`/inventory/replenishment`): Suggestions workbench with one-click "Order" button creating Purchase RFQ.
5. **Verification Plan**:
   - Automated E2E test `apps/api/test/inventory-reordering.e2e.mjs` on `nusa_erp_test`.
     - PO receipt #1 (10 pcs @ Rp 100.000) and PO receipt #2 (10 pcs @ Rp 140.000) → AVCO becomes Rp 120.000/pcs, `1200 Persediaan` debited Rp 2.400.000, `1300 Pembelian Belum Dinilai` credited Rp 2.400.000; posting the Vendor Bill debits `1300` so the clearing account nets to 0.
     - Sales Delivery (5 pcs) → valued at AVCO Rp 120.000/pcs = Rp 600.000, Dr `5000 HPP` Rp 600.000, Cr `1200 Persediaan` Rp 600.000.
     - FIFO category product: Receipt #1 (5 pcs @ Rp 50.000) + Receipt #2 (5 pcs @ Rp 80.000), then Delivery of 7 pcs → consumes 5 @ Rp 50.000 + 2 @ Rp 80.000 = Rp 410.000 COGS, leaving 3 pcs @ Rp 80.000 = Rp 240.000.
     - Inventory Adjustment gain/loss posting to `5300 Selisih & Penyesuaian Persediaan`.
     - Valuation summary and layer endpoints accuracy.
   - Automated E2E test suite `apps/api/test/inventory-valuation.e2e.mjs` (6/6 passing on `nusa_erp_test`) verified AVCO, FIFO, adjustment valuation, and automatic journal `STK` postings (`1200`, `1300`, `5000`, `5300`).
   - Typechecks & production builds (`@nusa-erp/core-manifest`, `@nusa-erp/api`, `@nusa-erp/web`): 0 errors; synced to `nusa_erp`.
   - Status: **Shipped and Verified (2026-10-30)**.

#### 18.4c Aged Receivable/Payable Buckets, Partner Ledger & Bank Statement CSV Import (BCA/Mandiri/BRI) — Technical Specification & Scope
1. **Shared Contracts (`packages/core-manifest`)**:
   - `invoicing.ts` & `accounting.ts`:
     - Extend `PartnerBalanceRowDto` with 5 aging buckets (`current`, `days1To30`, `days31To60`, `days61To90`, `daysOver90`) and `AgedPartnerBalanceDto` (rows + column totals + `asOf` date).
     - Add `PartnerLedgerPartnerDto`, `PartnerLedgerLineDto`, and `PartnerLedgerDto` for per-partner receivable/payable ledger with opening balance, chronological debit/credit movements, running balance, and closing balance.
     - Add `BankCsvPreset` (`'AUTO' | 'BCA' | 'MANDIRI' | 'BRI' | 'GENERIC'`), `ImportBankCsvPayload`, and `ImportBankCsvResult`.
2. **Backend API (`apps/api/src`)**:
   - `modules/invoicing/invoicing-reports.service.ts` & `invoicing.controller.ts`:
     - Upgrade `partnerBalances(actor, side, asOf)` to compute exact 5-bucket aging (`Current`, `1–30 Days`, `31–60 Days`, `61–90 Days`, `> 90 Days`) relative to `asOf`.
     - Add `partnerLedger(actor, query)` (`GET /invoicing/reports/partner-ledger`) over posted `RECEIVABLE` (`1100`), `PAYABLE` (`2100`), and `CUSTOMER_DOWN_PAYMENT` (`2200`) journal lines.
   - `modules/accounting/reports.service.ts`, `bank.service.ts` & `accounting.controller.ts`:
     - Expose `GET /accounting/reports/aged-balances` and `GET /accounting/reports/partner-ledger`.
     - Implement Indonesian Bank CSV parser (`parseBankStatementCsv`) and `POST /accounting/bank/import-csv` supporting KlikBCA/myBCA (`CR`/`DB` suffix or column, Indonesian/English decimals), Mandiri Kopra/MCM (`Debit`/`Credit` columns), BRI CMS/QLola (`Debet`/`Kredit` columns), and generic CSV.
3. **Frontend Web (`apps/web`)**:
   - `InvoicingReportingView.vue`: Upgrade with tabs for **Aged Receivables**, **Aged Payables**, and **Partner Ledger**, `As of` date picker, 5 aging bucket columns (`Not Due`, `1–30d`, `31–60d`, `61–90d`, `>90d`, `Total`), and drill-down into Partner Ledger.
   - `FinancialReportsView.vue`: Add **Aged AR/AP** and **Partner Ledger** tabs to Accounting Financial Reports.
   - `BankStatementsView.vue`: Add **"Import CSV (BCA / Mandiri / BRI)"** modal with bank format selector, `.csv` file upload / paste area, live parsed preview table, and one-click statement line creation.
4. **Verification Plan**:
   - E2E test suite `apps/api/test/aged-ledger-bank-csv.e2e.mjs` (6/6 subtests passing on `nusa_erp_test`) verified 5-bucket Aged Receivable & Payable calculations (`Current`, `1–30d`, `31–60d`, `61–90d`, `>90d`), Partner Ledger opening/period/running/closing balances, and CSV bank statement imports across BCA (`CR`/`DB`), Bank Mandiri (`Debit`/`Credit`), and BRI (`Mutasi Debet`/`Mutasi Kredit`).
   - Typechecks & production builds (`@nusa-erp/core-manifest`, `@nusa-erp/api`, `@nusa-erp/web`): 0 errors.
   - Status: **Shipped and Verified (2026-10-30)**.

#### 18.4d Purchase Billing Control (Received/Billed Quantities & Policy), Partner Bank Accounts & Customer Credit Limit — Technical Specification & Scope
1. **Data Model Updates (`apps/api/prisma/schema.prisma`)**:
   - `enum PurchaseBillingPolicy { ORDERED, RECEIVED }`.
   - `Product`: add `purchasePolicy` (`PurchaseBillingPolicy @default(ORDERED)`).
   - `Contact`: add `creditLimit` (`Decimal(15, 2) @default(0.00)`) and relation `bankAccounts ContactBankAccount[]`.
   - `ContactBankAccount` (`mod_contact_bank_accounts`):
     - `id`, `tenantId`, `companyId`, `contactId`, `bankName` (`VarChar(100)`), `accountNumber` (`VarChar(60)`), `accountHolder` (`VarChar(150)`), `branch` (`String? @db.VarChar(100)`), `isPrimary` (`Boolean @default(false)`), `createdAt`, `updatedAt`.
2. **Shared Contracts (`packages/core-manifest`)**:
   - `contacts.ts`: Add `ContactBankAccountDto` and expose `creditLimit?: string` and `bankAccounts?: ContactBankAccountDto[]` on `ContactListItemDto` and `ContactDetailDto`.
   - `products.ts`: Add `PurchaseBillingPolicy = 'ORDERED' | 'RECEIVED'` and `purchasePolicy?: PurchaseBillingPolicy` on `ProductListItemDto` and `ProductDetailDto`.
   - `purchase.ts`: Add `receivedQuantity?: string`, `billedQuantity?: string`, and `purchasePolicy?: 'ORDERED' | 'RECEIVED'` on `PurchaseOrderLineDto`.
   - `invoicing.ts`: Add `creditLimit?: string`, `availableCredit?: string`, and `creditExceeded?: boolean` on `ContactInvoicingSummaryDto`.
3. **Backend API (`apps/api/src`)**:
   - `modules/contacts`: Accept and persist `creditLimit` and `bankAccounts` in `CreateContactDto` / `UpdateContactDto`, returning them in `findAll` and `findOne`.
   - `modules/products`: Accept and persist `purchasePolicy` (`ORDERED` | `RECEIVED`) in `CreateProductDto` / `UpdateProductDto`, returning it in `findAll` and `findById`.
   - `modules/purchase`: Enrich `PurchaseRepository.findById` with computed `receivedQuantity` (from completed `StockMovement` rows linked via `StockOperationLine.purchaseOrderLineId`), `billedQuantity` (from `InvoiceLine` rows on `DRAFT`/`POSTED` vendor bills & vendor credit notes), and `purchasePolicy` per PO line.
   - `modules/invoicing`:
     - `OrderQuantitiesService` & `OrderInvoicingService`: When generating or posting a Vendor Bill from a Purchase Order, enforce `RECEIVED` billing policy for any line whose `product.purchasePolicy === 'RECEIVED'` (when Inventory is installed) or when `dto.basis === 'RECEIVED'`, capping billable quantity at received quantity (`shippedQuantities`).
     - `OrderInvoicingService.contactSummary`: Return `creditLimit`, `availableCredit`, and `creditExceeded` alongside `receivableDue` and `payableDue`.
4. **Frontend Web (`apps/web`)**:
   - `ContactFormView.vue` & `ContactDetailView.vue`: Add **Credit Limit (IDR)** input/display and **Bank Accounts** section (`bankName`, `accountNumber`, `accountHolder`, `branch`, `isPrimary`).
   - `ProductFormView.vue` & `ProductDetailView.vue`: Add **Purchase Billing Policy** (`Ordered quantities` vs `Received quantities`).
   - `PurchaseOrderDetailView.vue` & `PurchaseOrderLines.vue`: Display **Received** (`receivedQuantity`) and **Billed** (`billedQuantity`) columns on confirmed Purchase Orders.
   - `SalesOrderFormView.vue` & `InvoiceFormView.vue`: Display live **Credit Limit Warning** banner when selected customer's `creditLimit > 0` and `receivableDue + currentTotal > creditLimit`.
5. **Verification Plan**:
   - E2E test suite `apps/api/test/purchase-policy-partner-bank-credit.e2e.mjs` (4/4 subtests passing on `nusa_erp_test`) verified Partner Bank Accounts (`mod_contact_bank_accounts`) & Customer Credit Limit CRUD, `creditExceeded` and `availableCredit` calculations on `GET /invoicing/integrations/contacts/:id`, `purchasePolicy: 'RECEIVED'` blocking unreceived vendor billing and capping billable quantities at received quantities (`receivedQuantity` / `billedQuantity` on PO lines), and rejecting inflated draft bills at post time.
   - Typechecks & production builds (`@nusa-erp/core-manifest`, `@nusa-erp/api`, `@nusa-erp/web`): 0 errors.
   - Status: **Shipped and Verified (2026-10-30)**.
- Inventory valuation (AVCO first, FIFO later) with automatic stock/COGS journal entries.
- PPh withholding (23, 4(2), 21 basics) on bills and payments, bukti potong register, SPT PPN summary.
- Aged receivable/payable buckets and partner ledger; bank statement import (CSV/Excel, BCA/Mandiri/BRI layouts).
- Received/billed quantities on PO lines and bill-on-received policy; partner bank accounts and credit limit.

### 18.5 Stock depth — **L**
- Lots/serial numbers with expiry; reordering rules (min/max) that create RFQs; scrap; product packaging.

#### 18.5a Lots & Serial Numbers with Expiration & Traceability — Technical Specification & Scope
1. **Data Model Updates (`apps/api/prisma/schema.prisma`)**:
   - `enum TrackingMethod { NONE, LOT, SERIAL }`.
   - `Product`: add `trackingMethod` (`TrackingMethod @default(NONE)`), `useExpirationDate` (`Boolean @default(false)`), `expirationTimeDays` (`Int?`), `useTimeDays` (`Int?`), `removalTimeDays` (`Int?`), `alertTimeDays` (`Int?`).
   - `LotSerial` model (`mod_inventory_lots_serials`):
     - `id`, `tenantId`, `companyId`, `productId`, `lotNumber` (`VarChar(100)`), `expirationDate`, `useDate`, `removalDate`, `alertDate`, `notes`, `createdAt`, `updatedAt`.
     - `@@unique([companyId, productId, lotNumber])`.
   - `StockOperationLine` & `StockMovement`: add `lotId` (`String?`) and `lotNumberSnapshot` (`String? @db.VarChar(100)`).
2. **Shared Contracts (`packages/core-manifest`)**:
   - `products.ts` & `inventory.ts`:
     - Add `TrackingMethod = 'NONE' | 'LOT' | 'SERIAL'`.
     - Add `LotSerialDto`, `LotTraceabilityRowDto`, `LotTraceabilityReportDto`, `CreateLotSerialPayload`, `UpdateLotSerialPayload`.
     - Extend `ProductListItemDto` and `ProductDetailDto` with tracking & expiry configuration.
     - Extend `StockOperationLineDto` and `StockMovementDto` with `lotId` and `lotNumberSnapshot`.
3. **Backend API (`apps/api/src/modules/inventory`)**:
   - `lots.service.ts` & `lots.controller.ts`:
     - `GET /inventory/lots` (list with filters for `productId`, `search`, `expirationStatus`), `GET /inventory/lots/:id` (detail & on-hand per location), `POST /inventory/lots`, `PATCH /inventory/lots/:id`.
     - `GET /inventory/lots/:id/traceability`: upstream/downstream chronological ledger from supplier receipt through internal transfers to customer deliveries.
   - `StockOperationsService.validate` & `postImmediate`:
     - Resolve or create `LotSerial` for lines of tracked products; auto-populate expiration dates based on product shelf-life on receipts from `SUPPLIER`.
     - Enforce `doneQuantity === 1` per serial number for `SERIAL` tracked products.
     - Verify lot on-hand balance at source location on outgoing transfers and deliveries.
4. **Frontend Web (`apps/web`)**:
   - `ProductFormView.vue` & `ProductDetailView.vue`: Configure Tracking Method (`NONE`, `LOT`, `SERIAL`) and optional expiration/alert durations in days.
   - `StockOperationDetailView.vue`: Display and input `Lot / Serial Number` on operation lines for tracked products.
   - `InventoryLotsView.vue` (`/inventory/lots`) & `LotDetailView.vue` (`/inventory/lots/:id`): Lot master table with status badges (`Good`, `Expiring Soon`, `Expired`), search, and full Traceability Ledger.
5. **Verification**:
   - E2E test suite `apps/api/test/inventory-lots-expiry.e2e.mjs` (9/9 subtests passing) verifying lot creation, expiry calculations, serial quantity restriction (`doneQuantity === 1`), lot movement ledger, and upstream/downstream traceability report.
   - Status: **Shipped and Verified (2026-10-30)**.

#### 18.5b Reordering Rules (Automated Min/Max Replenishment) — Technical Specification & Scope
1. **Data Model Updates (`apps/api/prisma/schema.prisma`)**:
   - `ReorderingRule` (`mod_reordering_rules`):
     - `id`, `tenantId`, `companyId`, `productId`, `locationId`, `minQuantity`, `maxQuantity`, `multipleQuantity`, `triggerMode` (`AUTO` | `MANUAL`), `vendorId`, `leadDays`, `isActive`, `createdAt`, `updatedAt`.
     - `@@unique([companyId, productId, locationId])`.
2. **Shared Contracts (`packages/core-manifest`)**:
   - `inventory.ts`: `ReorderingRuleDto`, `ReplenishmentSuggestionDto`, `CreateReorderingRulePayload`, `UpdateReorderingRulePayload`, `ExecuteReplenishmentPayload`.
3. **Backend API (`apps/api/src/modules/inventory`)**:
   - `reordering-rules.service.ts` & `reordering-rules.controller.ts`:
     - CRUD endpoints: `GET /inventory/reordering-rules`, `POST /inventory/reordering-rules`, `PATCH /inventory/reordering-rules/:id`, `DELETE /inventory/reordering-rules/:id`.
     - Replenishment intelligence: `GET /inventory/reordering-rules/replenishments` (computes on-hand, incoming forecasted, deficit, and suggested order quantity rounded to `multipleQuantity`).
     - Replenishment execution: `POST /inventory/reordering-rules/execute-replenishments` (auto-generates draft Purchase Orders grouped by vendor).
4. **Frontend Web (`apps/web`)**:
   - `ReorderingRulesListView.vue` (`/inventory/reordering-rules`): Master table of min/max rules with live stock, auto/manual trigger tags, and modal editor.
   - `ReplenishmentView.vue` (`/inventory/replenishments`): Interactive replenishment workbench allowing batch execution of purchase replenishment orders.
5. **Verification**:
   - E2E test suite `apps/api/test/inventory-reordering.e2e.mjs` (11/11 subtests passing) verifying min/max validation, forecasted quantity calculation, replenishment deficit suggestion, and automated draft PO generation.
   - Status: **Shipped and Verified (2026-10-30)**.

#### 18.5c Scrap Orders & Virtual Scrap Location — Technical Specification & Scope
1. **Data Model Updates (`apps/api/prisma/schema.prisma`)**:
   - `enum ScrapOrderStatus { DRAFT, DONE, CANCELLED }`.
   - `LocationType` enum extended with `SCRAP`.
   - `ScrapOrder` (`mod_scrap_orders`):
     - `id`, `tenantId`, `companyId`, `scrapNumber` (unique sequence `SCR/YYYY/MM/XXXXX`), `productId`, `sourceLocationId`, `scrapLocationId`, `quantity`, `uomId`, `lotId`, `lotNumberSnapshot`, `origin`, `reason`, `status`, `scrappedAt`, `scrappedById`, `stockOperationId`, `createdAt`, `updatedAt`.
2. **Shared Contracts (`packages/core-manifest`)**:
   - `inventory.ts`: `ScrapOrderDto`, `CreateScrapOrderPayload`.
3. **Backend API (`apps/api/src/modules/inventory`)**:
   - `scrap.service.ts` & `scrap.controller.ts`:
     - Virtual Scrap Location: Auto-provisions internal `SCRAP` virtual location (`Virtual Locations/Scrap`) per company.
     - Scrap Order lifecycle: `GET /inventory/scraps`, `POST /inventory/scraps` (with immediate or draft creation), `POST /inventory/scraps/:id/validate`, `POST /inventory/scraps/:id/cancel`.
     - Stock integration: Creates completed `INTERNAL` stock operation and stock movement records, deducting from source location, crediting scrap virtual location, and writing valuation layer with AVCO unit cost.
4. **Frontend Web (`apps/web`)**:
   - `ScrapOrdersListView.vue` (`/inventory/scraps`): Scrap register with status badges, create/validate modal, scrap reason tracking, and direct links to products/lots.
5. **Verification**:
   - E2E test suite `apps/api/test/inventory-scrap.e2e.mjs` (10/10 subtests passing) verifying draft/done/cancelled lifecycle, on-hand insufficiency rejection, lot tracking, stock movement deduction, and virtual scrap location routing.
   - Status: **Shipped and Verified (2026-10-30)**.

#### 18.5d Product Packaging & Barcode Scanning — Technical Specification & Scope
1. **Data Model Updates (`apps/api/prisma/schema.prisma`)**:
   - `ProductPackaging` (`mod_product_packagings`):
     - `id`, `tenantId`, `companyId`, `productId`, `name`, `quantity`, `barcode`, `isDefaultSales`, `isDefaultPurchase`, `sequence`, `createdAt`, `updatedAt`.
     - `@@unique([companyId, productId, name])`, `@@unique([companyId, barcode])`.
2. **Shared Contracts (`packages/core-manifest`)**:
   - `products.ts`: `ProductPackagingDto`, `CreateProductPackagingPayload`, `UpdateProductPackagingPayload`, `BarcodeLookupResultDto`.
3. **Backend API (`apps/api/src/modules/products`)**:
   - `product-packagings.service.ts` & `product-packagings.controller.ts`:
     - Packaging CRUD: `GET /products/:productId/packagings`, `POST /products/:productId/packagings`, `PATCH /products/packagings/:id`, `DELETE /products/packagings/:id`.
     - Unified Barcode Lookup: `GET /products/lookup-barcode/:barcode` (resolves packaging barcodes to type `PACKAGING` with parent product & multiplier, and product barcodes to type `PRODUCT`).
4. **Frontend Web (`apps/web`)**:
   - `ProductPackagingSection.vue` integrated directly into `ProductDetailView.vue`: Multi-tier packaging list, default indicators, barcode chips, and modal packaging editor.
5. **Verification**:
   - E2E test suite `apps/api/test/product-packagings.e2e.mjs` (15/15 subtests passing) verifying packaging CRUD, name/barcode uniqueness, and barcode lookup resolution.
   - Unified Phase 18.5 E2E run: 49/49 tests passing across all 4 suites (`inventory-lots-expiry`, `inventory-reordering`, `inventory-scrap`, `product-packagings`).
   - Typechecks & production builds (`@nusa-erp/core-manifest`, `@nusa-erp/api`, `@nusa-erp/web`): 0 errors.
   - Status: **Shipped and Verified (2026-10-30)**.

#### 18.5e Return Picking (Retur Pengiriman & Penerimaan — Odoo 19 stock.return.picking Parity) — Technical Specification & Scope
1. **Data Model Updates (`apps/api/prisma/schema.prisma`)**:
   - `StockOperation`:
     - `origin String? @db.VarChar(120)` (documents original reference, e.g. "Return of WH/OUT/2026/000001").
     - `returnOfId String?` & relation `returnOf StockOperation?` / `returns StockOperation[]` with `@@index([returnOfId])`.
   - `StockOperationLine`:
     - `returnOfLineId String?` linking directly to the line of the returned document.
2. **Shared Contracts (`packages/core-manifest`)**:
   - `inventory.ts`: `CreateReturnLinePayload`, `CreateReturnOperationPayload`, and extend `StockOperationDetailDto` with `origin`, `returnOfId`, `returnOf`, and `returns`.
3. **Backend API (`apps/api/src/modules/inventory`)**:
   - `stock-operations.service.ts` & `inventory.controller.ts`:
     - Endpoint: `POST /inventory/operations/:id/return`.
     - Inverts location pair based on original operation type:
       - `DELIVERY` (Customer delivery) -> creates `RECEIPT` from `CUSTOMER` to internal stock.
       - `RECEIPT` (Vendor receipt) -> creates `DELIVERY` from internal stock back to `SUPPLIER`.
       - `INTERNAL_TRANSFER` -> creates reversed `INTERNAL_TRANSFER`.
     - Quantities: Tracks prior returns across lines, rejecting any return quantity exceeding remaining returnable balance.
     - Validation: Bypasses initial order caps on return receipt, enforces physical stock sufficiency at internal location on vendor return deliveries.
4. **Frontend Web (`apps/web`)**:
   - `ReturnPickingModal.vue`: Odoo 19-style return wizard displaying original document lines, done quantity, return quantity inputs, "Retur Semua" button, and return reason.
   - `StockOperationDetailView.vue`: Added "Return" header action for completed transfers, bi-directional Smart Buttons ("Returns" count on source transfer, "Original Transfer" on return transfer), and document origin badge.
5. **Verification**:
   - Automated E2E test suite `apps/api/test/inventory-return.e2e.mjs` (12/12 subtests passing) verifying Customer Delivery return flow, Vendor Receipt return flow, maximum returnable balance checks, and bi-directional smart button linkage.
   - Typechecks & production builds (`@nusa-erp/core-manifest`, `@nusa-erp/api`, `@nusa-erp/web`): 0 errors.
   - Status: **Shipped and Verified (2026-10-30)**.

### 18.6 Sales and CRM automation, subscriptions — **L**
- Recurring plans and subscriptions (renewal, upsell, close reasons, MRR, recurring invoicing via the scheduler).
- Rule-based lead assignment; simple lead scoring; forecast and won/lost analysis reports; margin on orders.

#### 18.6a Sales Subscriptions & Recurring Invoicing (Odoo 19 sale_subscription Parity) — Technical Specification & Scope
1. **Data Model Updates (`apps/api/prisma/schema.prisma`)**:
   - `enum BillingPeriodUnit { WEEK, MONTH, YEAR }`
   - `enum SubscriptionState { DRAFT, IN_PROGRESS, PAUSED, CLOSED, RENEWED }`
   - `SubscriptionPlan` model (`mod_subscription_plans`):
     - `id String @id @default(uuid())`
     - `tenantId String`
     - `companyId String`
     - `name String @db.VarChar(120)`
     - `billingPeriodValue Int @default(1)`
     - `billingPeriodUnit BillingPeriodUnit @default(MONTH)`
     - `autoCloseLimit Int @default(15)`
     - `sequence Int @default(10)`
     - `isActive Boolean @default(true)`
     - `createdAt DateTime @default(now())`
     - `updatedAt DateTime @updatedAt`
     - Relations to `Tenant`, `Company`, `salesOrders SalesOrder[]`
     - `@@unique([companyId, name])`
     - `@@index([tenantId, companyId, isActive])`
   - `SubscriptionCloseReason` model (`mod_subscription_close_reasons`):
     - `id String @id @default(uuid())`
     - `tenantId String`
     - `companyId String`
     - `name String @db.VarChar(150)`
     - `sequence Int @default(10)`
     - `isActive Boolean @default(true)`
     - `createdAt DateTime @default(now())`
     - `updatedAt DateTime @updatedAt`
     - Relations to `Tenant`, `Company`, `salesOrders SalesOrder[]`
     - `@@unique([companyId, name])`
     - `@@index([tenantId, companyId, isActive])`
   - `SalesOrder` model additions:
     - `isSubscription Boolean @default(false)`
     - `subscriptionPlanId String?`
     - `subscriptionState SubscriptionState?`
     - `subscriptionStartDate DateTime?`
     - `nextInvoiceDate DateTime?`
     - `subscriptionEndDate DateTime?`
     - `recurringMonthly Decimal @default(0.00) @db.Decimal(15, 2)` (MRR)
     - `closeReasonId String?`
     - `closeReasonDetail String?`
     - `subscriptionParentId String?`
     - Relations: `subscriptionPlan SubscriptionPlan?`, `closeReason SubscriptionCloseReason?`, `subscriptionParent SalesOrder?`, `subscriptionRenewals SalesOrder[] @relation("SubscriptionRenewals")`
     - Indexes on `[tenantId, companyId, isSubscription, subscriptionState]`, `[nextInvoiceDate]`.
2. **Shared Contracts (`packages/core-manifest`)**:
   - `subscriptions.ts`:
     - Enums: `BillingPeriodUnit`, `SubscriptionState`.
     - DTOs: `SubscriptionPlanDto`, `CreateSubscriptionPlanPayload`, `UpdateSubscriptionPlanPayload`.
     - DTOs: `SubscriptionCloseReasonDto`, `CreateSubscriptionCloseReasonPayload`, `UpdateSubscriptionCloseReasonPayload`.
     - DTOs: `SubscriptionListItemDto`, `SubscriptionDetailDto`, `SubscriptionSummaryKpiDto`, `ProcessRecurringInvoicesResultDto`.
     - Helpers: `calculateMrr(amount, billingPeriodValue, billingPeriodUnit)` and `computeNextInvoiceDate(fromDate, billingPeriodValue, billingPeriodUnit)`.
   - Update `sales.ts`: Export subscription types, and add subscription fields to `SalesOrderDetailDto` and `SalesOrderListItemDto`.
3. **Backend API (`apps/api/src/modules/sales`)**:
   - `subscriptions.service.ts` & `subscriptions.controller.ts`:
     - Subscription Plans CRUD: `GET/POST /sales/subscriptions/plans`, `PATCH/DELETE /sales/subscriptions/plans/:id`.
     - Close Reasons CRUD: `GET/POST /sales/subscriptions/close-reasons`, `PATCH/DELETE /sales/subscriptions/close-reasons/:id`.
     - Subscriptions Query & KPIs: `GET /sales/subscriptions` (list with filters for status, plan, customer, and search) and `GET /sales/subscriptions/kpis` (Active count, Total MRR, ARR, Churned count).
     - Subscriptions Lifecycle Endpoints:
       - Confirm Quotation as Subscription: sets `subscriptionState = IN_PROGRESS`, initializes `subscriptionStartDate` and `nextInvoiceDate`, calculates `recurringMonthly` MRR, creates first cycle invoice.
       - Pause Subscription: `POST /sales/subscriptions/:id/pause`.
       - Resume Subscription: `POST /sales/subscriptions/:id/resume`.
       - Close Subscription: `POST /sales/subscriptions/:id/close` (stores close reason & date).
       - Create Renewal Quote: `POST /sales/subscriptions/:id/renew`.
       - Generate Current Period Invoice: `POST /sales/subscriptions/:id/generate-invoice`.
       - Batch Process Due Subscriptions: `POST /sales/subscriptions/process-recurring`.
4. **Frontend Web (`apps/web`)**:
   - Navigation: Add `Subscriptions` under `Orders` menu; Add `Subscription Plans` and `Close Reasons` under `Configuration` menu in `sales.manifest.ts`.
   - `SubscriptionsListView.vue` (`/sales/subscriptions`):
     - Segmented view switcher: List and Kanban.
     - Top KPI cards: Active Subscriptions, Total Monthly Recurring Revenue (MRR), Annual Run Rate (ARR), Churn Rate.
     - Status badges: `In Progress` (Forest Green), `Paused` (Ochre), `Closed` (Charcoal/Muted), `Draft` (Slate).
     - Left-aligned data table (`DataTable`) with `.wp-num` tabular numbers for MRR.
   - `SubscriptionDetailView.vue` (or integrated in `SalesOrderDetailView.vue`):
     - Recurring banner showing Plan, Next Invoice Date, and MRR.
     - Smart Buttons: Invoices, Renewals, MRR.
     - Header Actions: Generate Invoice, Pause/Resume, Close Subscription (with Close Reason modal).
   - `SubscriptionPlansView.vue` & `SubscriptionCloseReasonsView.vue`: Master configuration tables with modal editors.
5. **Verification**:
   - Automated E2E test suite: `apps/api/test/sales-subscription.e2e.mjs` verifying subscription plan CRUD, close reasons, subscription order confirmation, MRR computation, recurring invoice generation, next invoice date advancement, pause/resume, and close with churn reason.
   - Typechecks across `core-manifest`, `apps/api`, and `apps/web`.
   - Production build verification.
- Recurring plans and subscriptions (renewal, upsell, close reasons, MRR, recurring invoicing via the scheduler).
- Rule-based lead assignment; simple lead scoring; forecast and won/lost analysis reports; margin on orders.

### 18.7 Purchase procurement parity (Odoo 19 `purchase`) — **M**

Scope: menu structure, two-step PO approval, mass actions, purchase analysis.
1. **Navigation** (manifest, mirrors Odoo): Orders (RFQ, Purchase Orders, Vendors at `/purchase/vendors`), Products (Products, Product Variants), Reporting (Purchase Analysis, Vendors, Products, Buyers), Configuration (Settings, Vendor Price Lists). The Overview page stays reachable at `/purchase/overview`.
2. **Approval** (`purchase.approve`): `PurchaseSettings` per company (`doubleValidation`, `doubleValidationAmount`, default Rp 20.000.000). Confirming an order at or above the amount by a user without `purchase.approve` sets `TO_APPROVE` (listed with RFQs); `POST /purchase/orders/:id/approve` confirms it and records `approvedAt/approvedById`. Approvers (and `purchase.manage`) confirm directly. A `TO_APPROVE` order can be cancelled.
3. **Mass actions**: `POST /purchase/orders-bulk/:action` (`send|confirm|approve|cancel`, up to 100 ids), permission per action, per-order result (`succeeded`/`failed`). List view: checkbox column (`DataTable` `selectable` / `v-model:selected`) and an action bar.
4. **Purchase analysis**: `GET /purchase/reports/analysis?groupBy=purchase|vendor|product|buyer&startDate&endDate`; confirmed orders only, untaxed total excludes PPN; bar, line and donut views.
5. **Verification**: `apps/api/test/purchase-approval-bulk-analysis.e2e.mjs` (7 steps) plus `purchase`, `purchase-policy-partner-bank-credit` and `modules` suites on `nusa_erp_test`: all pass. Needs `pnpm db:push` on the dev database (new enum value, 3 `PurchaseOrder` columns, table `mod_purchase_settings`). Browser QA with `tools/ui-qa/shot.mjs` is still to do.

### 18.8 Analytic accounting and customer follow-ups (Odoo 19 `analytic`, follow-ups) — **M**

1. **Model**: `AnalyticPlan`, `AnalyticAccount`, `AnalyticLine` (insert-only; `amount` = (credit − debit) × percent, `kind` INCOME/EXPENSE fixed at creation), `DunningLevel`, `DunningLog`; `analyticDistribution` JSON `{accountId: percent}` on `InvoiceLine` and `PurchaseOrderLine` (max 100 per plan, validated by `core/analytics/analytic-distribution.ts`).
2. **Posting**: `LedgerService.post` creates the analytic rows for lines that carry a distribution; `reverseEntries` mirrors them, so a cancelled invoice lowers income instead of showing as expense. Vendor bills created from a PO copy its tags; credit notes copy the original's.
3. **Accounting API**: `/accounting/analytic/{plans,accounts,report}` (`accounting.analytic.manage` to write), `/accounting/follow-ups` (list, levels, log, `POST :partnerId/send`; `accounting.followups.manage`). Report = income, expense and profit per analytic account, filter by plan and date.
4. **Follow-ups**: three levels (Reminder 1 day, Urgent 15, Final Notice 30; editable, must escalate). The level comes from the oldest overdue posted customer invoice; sending emails the Indonesian template through `MailService` (placeholders `{{partner}} {{company}} {{amount}} {{invoices}}`) or records it without sending, and logs it.
5. **Web**: Analytic Accounts (list, form), Analytic Report, Follow-ups (overdue customers, levels, history); Analytic column on invoice/bill lines and PO lines (`AnalyticDistributionField`).
6. **Verification**: `apps/api/test/analytic-followups.e2e.mjs` (9 steps), plus `invoicing`, `accounting`, `purchase-approval-bulk-analysis` on `nusa_erp_test`: all pass. Also shipped: Indonesian PDF reminder letter (`GET /accounting/follow-ups/:partnerId/letter`, attached to the email) and analytic tags on Sales Order lines (copied to the invoice). Schema pushed to the dev database.

### 18.9 Cash Flow Statement (Odoo 19 `account_reports` cash flow, direct method) — **M**

Odoo 19 reference: `enterprise/account_reports/models/account_cash_flow_report.py` (direct method; layout: opening balance, net increase split in operating / investing / financing / unclassified with "cash in" and "cash out" lines, closing balance, "Unexplained Difference"; filters: date range, journals, unfold). The indirect method is not part of Odoo's report and is not implemented.
1. **Model**: `FinancialAccount.cashFlowActivity` (OPERATING / INVESTING / FINANCING, optional). Without it the activity follows the report group (current assets/liabilities, revenue, expenses = operating; fixed/other assets = investing; long-term liabilities, equity = financing); accounts without a report group are unclassified.
2. **Algorithm** (`accounting/cash-flow.service.ts`): every entry that touches a bank/cash account (default accounts of the selected journals, default all BANK/CASH) is split over its other lines, cash in positive. Payments of invoices and bills are attributed to the accounts of the settled document in proportion to the amount allocated (Odoo "reconciled moves"); the part of a payment beyond its allocations is an advance payment; transfers between liquidity accounts are ignored; a cancelled payment's reversal is attributed the same way with the opposite sign.
3. **API**: `GET /accounting/reports/cash-flow?dateFrom&dateTo&journalIds=` (sections, account drill-down lines, months with cash in/out/net/closing balance, cash ratio = cash / current liabilities) and `/export` (CSV). Permission `accounting.reports.read`.
4. **Web**: tab "Cash Flow Statement" in Financial Reports (`CashFlowPanel.vue`): filters, summary strip, liquidity trend (bar, line, table; 420px SVG, scrolls inside its card on phones), statement table with account rows that open the General Ledger, CSV export; "Cash flow activity" select on the account form.
5. **Verification**: `apps/api/test/cash-flow.e2e.mjs` (9 steps, dedicated 2019-03 window), plus `analytic-followups` pass; UI probes (`tables`, `overflow`) clean at 1440/1280/820/390.

### 18.10 Landed Costs (Odoo 19 `stock_landed_costs`) — **M**

Odoo reference: `stock_landed_costs/models/stock_landed_cost.py` (+ `account_move.py`, `product.py`, `views/stock_landed_cost_views.xml`; menu Inventory > Operations > Landed Costs).
1. **Model**: `LandedCost` (DRAFT / POSTED / CANCELLED, number `LC/yyyy/nnnnnn`), `LandedCostOperation` (the receipts), `LandedCostLine` (product, description, split method, account, amount), `LandedCostAdjustment` (valuation lines per cost line and received line: quantity, weight, volume, former cost, additional cost, remaining quantity at posting). `Product.landedCostOk`, `landedCostSplitMethod`, `weight`, `volume`; `StockValuationLayer.landedCostAmount`. New account role `LANDED_COST_CLEARING` = 1310 "Akrual Biaya Masuk (Clearing)".
2. **Split methods** (Odoo): Equal, By Quantity, By Current Cost (value), By Weight, By Volume; a method whose total is zero falls back to Equal; the cent rounding difference goes to the last row so every cost line adds up exactly.
3. **Validate**: layers, movements and the product average cost grow (FIFO: layer unit cost, so later deliveries use it). Journal `STK`: Dr 1200 for the share still in stock, Dr 5000 for the share already sold, Cr the cost line account (default 1310). The share in stock is the FIFO remaining quantity, or for average cost the on-hand stock assigned newest receipt first. Negative amounts reverse. Posted costs cannot be cancelled or edited (Odoo: reverse with a negative landed cost). STANDARD cost products are not eligible.
4. **Vendor bills**: bill lines of landed cost products are debited to 1310 instead of the purchase expense, so a bill and its landed cost net to zero on 1310; "Create landed costs" and a Landed Costs smart button on the vendor bill (`POST /inventory/landed-costs/from-bill/:invoiceId`, `GET bill-status/:invoiceId`).
5. **API** `/inventory/landed-costs` (list, detail, eligible-operations, create, patch, delete draft, compute, validate, cancel); permission `inventory.landed-costs.manage`.
6. **Web**: Landed Costs list and form/detail (Compute, Validate, Cancel, valuation adjustments), product form (landed cost flag, default split, weight, volume), vendor bill action and smart button.
7. **Verification**: `apps/api/test/landed-costs.e2e.mjs` (13 steps); `inventory-valuation`, `invoicing`, `accounting`, `products`, `inventory`, `pos`, `purchase` pass; UI probes clean at 1440/820/390.

### 18.11 FEFO, expiry confirmation and two-way lot traceability (Odoo 19 `stock_lot` + `product_expiry`) — **S**

Builds on 18.5a (lots, serials, expiration dates). Odoo reference: `product_expiry` (`stock_quant._get_removal_strategy_order` = removal date, `stock_picking` expiry confirmation, `confirm_expiry` wizard).
1. **FEFO**: `GET /inventory/lots/fefo?productId&locationId&quantity[&includeExpired]` returns the lots to take, earliest removal date first (then expiration date, then age; lots without dates last); expired lots and lots past their removal date are skipped unless asked for; serial numbers are taken one unit each. `POST /inventory/lots/assign-fefo/:operationId` ("Assign lots (FEFO)" on a draft delivery or transfer) splits every lot-less line of a tracked product into one line per lot; what no lot covers stays on a line without lot. Ready operations must go back to draft first. Permission per operation type, like the other operation actions.
2. **Expiry confirmation**: validating a delivery that takes an expired lot, or one past its removal date, answers `409 EXPIRED_LOTS` naming the lots until `confirmExpired: true` is sent (the "Deliver expired products?" dialog on the operation). Receipts and transfers are not blocked.
3. **Traceability**: the report of a lot (`GET /inventory/lots/:id/traceability`) now carries `upstream` (vendor, purchase order, quantity, where it was put away), `downstream` (customer, sales order, quantity, where it left from) and a `direction` per ledger row; the lot page shows "Received from / In stock now / Delivered to" above the ledger.
4. **Verification**: `apps/api/test/inventory-fefo.e2e.mjs` (8 steps) plus the existing inventory suites; UI probes clean at 1440/390.

### 18.12 POS loyalty at the till, restaurant split bill and table transfer (Odoo 19 `pos_loyalty` + `pos_restaurant`) — **S**
Ownership: the loyalty backend (`pos-loyalty.service.ts`, `loyalty/*` routes, `LoyaltyProgram`, `PosOrder.loyalty*`) was started by Antigravity;
this package hardened it and added the screens. Pull before touching `pos-orders.service.ts` checkout or `restaurant.service.ts`.
1. **Checkout is server-authoritative**: promotion, voucher (`couponCode`) and points (`loyaltyPointsSpent`) are recomputed in `PosOrdersService.checkout`;
   `loyaltyDiscountAmount` sent by a client is ignored. The reward is spread over every line as an extra share, so revenue, PPN and the journal entry stay
   balanced (the first version lowered `totalAmount` only, which left the ledger entry unbalanced). Invalid voucher, too many points, or points without a
   member are rejected. The idempotency hash covers the voucher and points.
2. **Register**: member points, "Redeem" input, voucher code with chip, "Promotion, voucher and points" and "Points earned" rows; the preview uses the same
   shared tax calculator as the server, so the amount sent to the payment dialog matches. Receipt (`PosReceipt.vue`) prints program, voucher, discount,
   points earned, points redeemed and remaining points.
3. **Restaurant**: `POST /restaurant/orders/:id/transfer` moves an open order to a free table; `POST /restaurant/orders/:id/split` (mode `LINES` or `EQUAL`, 2–10 parts)
   creates new orders at the same table, carrying kitchen-sent quantities along. Each bill is charged separately. The table stays seated by the oldest open bill
   (`releaseTable`) until the last one closes. No schema change.
4. **Verification**: `apps/api/test/pos-loyalty-restaurant.e2e.mjs` (7 steps), `pos.e2e.mjs` and `umkm.e2e.mjs` unchanged and green; register and split dialog checked with `shot.mjs`.
5. **Follow-up round** (schema: additive, pushed to `nusa_erp_test` only; the dev database `nusa_erp` still needs `db push`):
   - Points are moved by a guarded update when a sale completes, so two pending sales cannot spend the same points (409, the sale stays pending).
   - `LoyaltyProgram.usageLimit` / `perCustomerLimit` (cancelled sales do not count), `spendPerPoint` / `pointValue` on the newest active LOYALTY_CARD replace the hard-coded rates; the register shows server values.
   - `PosOrder.loyaltyBalanceAfter` keeps the balance of the sale for the receipt; refunds take back earned points and hand back spent points in proportion (`loyaltyPointsReversed/Restored`, balance never below 0).
   - Loyalty management: `GET/POST/PUT /pos/loyalty/manage` (`pos.config.manage`), POS > Loyalty list and form.
   - Restaurant: a bill is charged with member, voucher and points; a line moved whole by split keeps its kitchen ticket lines; `POST /restaurant/orders/:id/merge` (items and tickets move, the other order closes, table released).
6. **Verification**: `pos-loyalty-restaurant.e2e.mjs` 15 steps (16 tests) green; `pos`, `umkm`, `sales-margin-crm-assignment`, `licensing` green; screenshots of the loyalty list/form and the merge dialog.
7. **Still open**: kitchen printers (needs hardware/print service), a unit test for the screen-vs-server rounding of rewards on PPN-exclusive prices.

### 18.13 Manufacturing: bills of materials, work orders, production costing (Odoo 19 `mrp`) — **M**
Ownership: new optional module `manufacturing` (Claude); it touches Inventory only through `StockOperationsService.postProduction` and the valuation hook below.
Antigravity: pull before editing `inventory-valuation.service.ts`, `stock-operations.service.ts` or `inventory.constants.ts`.
1. **Data (additive, pushed to `nusa_erp_test` only; dev `nusa_erp` still needs `db push`)**: `MrpWorkCenter` (hourly cost), `MrpBom` + lines + operations, `MrpProduction` + components + work orders. Enum values `StockOperationType.PRODUCTION` and `StockLocationType.PRODUCTION` (virtual location `VIRTUAL/PRODUCTION`). New account roles `WIP` (1250) and `PRODUCTION_ABSORBED` (5400).
2. **Flow**: MO Draft → Confirmed → In progress → Done (or Cancelled). Components and work orders are copied from the recipe and scaled at creation, so a later BoM edit does not change an open order. Done needs every work order finished and enough stock at the component location.
3. **Costing**: consumption moves components to the Production location (valued at their cost, Dr WIP / Cr Inventory); work-order minutes x work-center rate go Dr WIP / Cr Production Absorbed; the finished goods enter stock at components + work orders (the valuation uses the cost the order set instead of the average cost; AVCO average is updated, FIFO gets a layer). WIP nets to zero per order. Partial production scales consumption; consumed quantities can be overridden.
4. **UI** (Odoo menus: Operations / Products / Configuration): Manufacturing Orders (list, record page with components availability, work orders, cost, smart buttons to the two stock documents), Bills of Materials (list, form with cost at current prices), Work Centers.
5. **Verification**: `apps/api/test/manufacturing.e2e.mjs` (11 steps) plus inventory, valuation, return, scrap, routing, operation types, kanban, FEFO, lots, reordering, landed costs, POS, UMKM, accounting, invoicing and modules suites green; screenshots at 1440 and 390.
6. **Follow-up round** (schema additive, test DB only): by-products (`MrpBomByProduct`, `MrpProductionByProduct`; each takes a cost share, the finished product keeps the rest and WIP still clears to the cent); backorders (`MrpProduction.backorderOfId`: a partly produced order can open a new confirmed order for the rest, with smart buttons both ways); production movements always journal through WIP, so a finished-goods category on manual valuation no longer leaves WIP uncleared (labor journal included). Tests 09-11 in `manufacturing.e2e.mjs` (11 steps); inventory, valuation, return, scrap, landed costs, FEFO, POS, UMKM and accounting suites green.
7. **Not done**: lots/serials and expiry on consumed components and finished goods, kits (phantom BoM), subcontracting, scrap during production, reservation of components at confirmation, MO from a sales order (MTO), BoM versions, per-worker time tracking.

### Later (should / nice to have)
Fixed assets, analytic accounts, follow-ups/dunning, landed costs, real multi-currency, POS loyalty/promotions/combos,
restaurant split/merge bill and printers, invoicing from timesheets, purchase agreements and PO approvals, budgets,
cash flow statement, routes/putaway, barcode app, QR self-order, Gantt, garment BoM and material consumption.

Out of scope on purpose: Odoo IAP lead mining/enrichment (paid Odoo service), fiscal positions (PPN is handled per line),
online signature/payment portal (needs a payment gateway decision, e.g. Midtrans/Xendit).

## Working rules for every package
- Plan section per package in this file (scope, data model, API, web, verification) before code; results after.
- Additive Prisma changes only; ask before every `db push` to the dev database `nusa_erp`.
- e2e suite per package on `nusa_erp_test`; full regression; browser QA with `tools/ui-qa/shot.mjs` at 1440/390.
