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
5. **Verification**: `apps/api/test/manufacturing.e2e.mjs` (27 steps) plus inventory, valuation, return, scrap, routing, operation types, kanban, FEFO, lots, reordering, landed costs, POS, UMKM, accounting, invoicing and modules suites green; screenshots at 1440 and 390.
6. **Follow-up round** (schema additive, test DB only): by-products (`MrpBomByProduct`, `MrpProductionByProduct`; each takes a cost share, the finished product keeps the rest and WIP still clears to the cent); backorders (`MrpProduction.backorderOfId`: a partly produced order can open a new confirmed order for the rest, with smart buttons both ways); production movements always journal through WIP, so a finished-goods category on manual valuation no longer leaves WIP uncleared (labor journal included). Tests 09-11 in `manufacturing.e2e.mjs` (27 steps); inventory, valuation, return, scrap, landed costs, FEFO, POS, UMKM and accounting suites green.
7. **Lots and component reservation** (schema additive; `StockHold`, `MrpProductionComponentLot`, `MrpProductionComponent.reservedQuantity`, `MrpProduction.finishedLotNumber`):
   - Confirming an order *holds* what is on hand of each component (`StockHoldService`, Inventory). Holds count as reserved in every availability computation (delivery/transfer validation, POS catalog, stock report, product totals), so nothing else can take them; "Check availability" holds what was short; done and cancel release. The order's own hold never blocks its own consumption.
   - Tracked components take the lots given, else the earliest-expiring lots that have not expired (`LotFefoService.autoPick`); expired lots are skipped. The finished product gets a lot (default: the order reference; or the lot typed in Mark done) with expiry, use, removal and alert dates from the product, or one serial per unit (`PREFIX-001`...). By-products follow the same rule.
   - Genealogy: `GET /manufacturing/productions/lot-genealogy/:lotId` (made from which lots / used in which orders), shown on the lot page when Manufacturing is installed.
   - Tests 12-14 in `manufacturing.e2e.mjs` (14 steps); inventory, valuation, return, scrap, routing, reordering, operation types, kanban, FEFO, lots, landed costs, POS, sales, purchase and UMKM suites green.
8. **Kits, revisions, scrap, make to order, worker time** (schema additive; `MrpBom.type/makeToOrder/revision`, `MrpBomRevision`, `MrpProduction.bomRevision/origin/originKey`, `MrpProductionScrap`, `MrpWorkOrderTime`):
   - Kit: a BoM of type PHANTOM is never built; any order that needs the product consumes its components, exploded recursively and merged (`bom-explosion.ts`). A kit has no operations, by-products or make-to-order; a product is either built or a kit; a kit that would end up inside itself is refused when saved. BoM cost counts a kit line as the cost of its components.
   - Revisions: every saved change of a recipe stores the previous version (`GET boms/:id/revisions`, `POST boms/:id/revisions/:id/restore` restores as a new revision, history is never deleted); orders show the revision they were planned with and do not follow later edits.
   - Scrap: `POST productions/:id/scrap` scraps a component through Inventory's scrap (loss posted there, not in the finished goods' cost); the order's hold is lifted for the scrap and taken again.
   - Make to order: a NORMAL BoM flagged make-to-order makes `sales.order.confirmed` open a DRAFT order for the quantity sold (one per sales line via the origin key); `sales.order.cancelled` cancels the ones that have not started. Done in `manufacturing-integration.listener.ts`; Sales never imports Manufacturing and nothing happens while the module is not installed.
   - Worker time: clock in / clock out per worker on a work order (`work-orders/:id/clock-in|out`, no version needed so several workers can use one order); finishing sums the workers' minutes unless minutes are given by hand; labor cost follows the actual minutes.
   - Tests 15-19 in `manufacturing.e2e.mjs` (27 steps) plus the full e2e regression.
9. **Subcontracting** (ported from Odoo 19 `mrp_subcontracting` + `mrp_subcontracting_account`, read from the local Odoo source; schema additive: `MrpBomType.SUBCONTRACT`, `MrpBomSubcontractor`, `MrpProduction.subcontractorId/serviceCost`):
   - A SUBCONTRACT bill of materials names the vendors that may build the product; no operations, by-products or make-to-order (Odoo's constraint); the finished product must use average or FIFO costing; it may coexist with a built recipe, an in-house order always uses the built one.
   - Every subcontractor has its own INTERNAL system location `SUBCON/<vendor id>` named after the vendor (created by the first resupply or receipt; Odoo's per-partner subcontractor location), so components sent stay owned stock, show in the stock report, and it is clear what each vendor holds. Resupply (`POST /manufacturing/subcontracting/resupply`, needs the vendor) is an internal transfer from a chosen company location, with FEFO lots for tracked components; Subcontracting screen and a smart button on the purchase order (what remains to receive, what the vendor holds, what to send).
   - A recipe flagged "Send components when a purchase order is confirmed" (Odoo "Resupply Subcontractor on Order") sends only the shortfall when the PO is confirmed (event `purchase.order.confirmed`, from the first active warehouse); if stock is short the order stays confirmed and the PO screen shows what is left to send.
   - The BoM cost estimate of a subcontract recipe adds the cheapest valid Vendor Price of its subcontractors (price tier, validity and unit respected), as Odoo adds the seller price.
   - A receipt that completed a subcontract order cannot be returned to the vendor (hook `stock-return.before-create`): the goods carry the components' cost while the payable only knows the price.
   - Validating a purchase receipt from one of the recipe's vendors (hook `stock-receipt.validated`, inside the validation transaction; Inventory never imports Manufacturing) consumes the components for the quantity received from the Subcontracting location (Dr WIP / Cr Inventory at cost, lots FEFO), then adds their cost to the receipt layer (Dr Inventory / Cr WIP): the goods are worth the vendor's price + components, average cost updated, WIP clear. A DONE order is recorded (vendor, service cost, material cost, lots) for cost and genealogy. If the vendor does not hold the components the receipt is refused with a clear message and nothing is created; a vendor that is not a subcontractor of the recipe gets a plain receipt.
   - Tests 20-26 in `manufacturing.e2e.mjs` (27 steps).
10. **Holds per lot** (schema additive: `StockHold.lotId`): tracked components are held lot by lot at confirmation, earliest expiry first, skipping expired lots and lots another document holds (`StockHoldService`, `LotFefoService.autoPick` net of holds). A delivery, transfer, subcontract resupply or another order cannot take a lot that is held for an open order (lot balance checks subtract holds; the FEFO suggestion leaves held lots out); the order's own hold never blocks it. Mark done consumes the held lots first (a later lot with an earlier expiry does not take over), then free lots for what the holds did not cover; explicit lots must be free or held by this order. Cancel and done release the holds. The order screen shows the lots held. Test 27 in `manufacturing.e2e.mjs` (27 steps).
11. **Returning subcontracted goods** (analysed in Odoo 19 `mrp_subcontracting`: wizard `stock.return.picking` sends the return to the partner's subcontractor location, the return move is no longer a subcontract move, and unbuild of a subcontracted MO is forbidden): a return of a receipt that completed a subcontract order is an INTERNAL transfer from the receipt's location to the vendor's own subcontracting location (hook `registerReturnRoute`, Inventory never imports Manufacturing), validated like any transfer: no value leaves the company, no journal entry, lots follow. Subcontracted and other goods of one receipt cannot be returned together. Along the way a bug that affected every return was fixed: the quantity received / delivered of an order line (Purchase received, Sales shipped, matching, remaining-quantity guard) added the quantity of returns instead of subtracting it; returns now reduce it, as Odoo's `qty_received` does.
12. **Not done**: nothing left in Manufacturing from the list above.

### Later (should / nice to have)
Fixed assets, analytic accounts, follow-ups/dunning, landed costs, real multi-currency, POS loyalty/promotions/combos,
restaurant split/merge bill and printers, invoicing from timesheets, purchase agreements and PO approvals, budgets,
cash flow statement, routes/putaway, barcode app, QR self-order, Gantt, garment BoM and material consumption.

Out of scope on purpose: Odoo IAP lead mining/enrichment (paid Odoo service), fiscal positions (PPN is handled per line),
online signature/payment portal (needs a payment gateway decision, e.g. Midtrans/Xendit).

### 18.14 Audit fixes: security (S1–S7) and integrity (B1–B7) — **M**
From the full-system audit; no schema change. Suites: `security-hardening.e2e.mjs` (11 tests) and `order-cancel-return-scrap.e2e.mjs` (8 tests); full regression 46 suites green.
1. **Security**: `users.manage` can no longer grant `system-admin` or change a system administrator (password, activation, roles); a new password or deactivation deletes the user's sessions; `system-admin` is read from the ACTIVE company membership only (a creator of a company keeps it there); notes, attachments and activities follow the read permission of their document type (unknown types refused; activity types need `crm.manage`); quotation templates have permissions; Purchase, Sales subscriptions, quotation templates and product packagings answer only while their app is installed; account lockout from the audit trail (10 failures in 15 min), login ceiling 30/min per IP (`LOGIN_RATE_LIMIT` raises it for test runs).
   Production (`NODE_ENV=production`) never seeds `admin@nusa.erp` / `staff@nusa.erp`: the first administrator comes from `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` (12+ characters), and a leftover default password is logged as an error at boot. Demo records (contacts, categories, products, CRM records, sales documents) are seeded only outside production, or when `BOOTSTRAP_SEED_DEMO=true`; a production tenant starts with units of measure, roles, permissions and CRM stages only (verified on an empty database booted with `NODE_ENV=production`: 0 contacts, products, CRM records and orders, 10 units, 8 stages, one administrator).
2. **Cancel an order** (Odoo `purchase_order.button_cancel`, `sale_order._action_cancel`), through new hooks `purchase-order.before-cancel` / `sales-order.before-cancel` answered by `OrderCancelGuardService` (Invoicing): a purchase order with a posted vendor bill is refused; a sales order that is locked is refused; draft invoices of a cancelled sales order are cancelled, posted ones stay. Both run in one transaction conditional on the status that was checked. Done receipts/deliveries do NOT block (Odoo only posts a message).
3. **Purchase `updateOrder`** replaces the lines and updates the header in one transaction.
4. **Count by lot**: a lot- or serial-tracked product is counted lot by lot (difference against the stock of that lot, reserved check on the product total after the count, a product may repeat with other lots, new lots are created); reducing a lot by a count used to check the balance at the wrong location and always failed.
5. **Returns**: the backorder of a return keeps `returnOfId`, `returnOfLineId` and the lot; returned quantities count what a DONE return really returned (`doneQuantity`) and what an open one plans, so a partial return plus its backorder is not counted twice. A return is valued at the unit cost of the movement it returns (AVCO and FIFO customer returns, AVCO vendor returns, which also re-average what stays).
6. **Scrap**: validation claims the order with a conditional update inside the transaction (a double click scraps once); cancel is conditional on DRAFT.
7. **Second round (B8–B15)**, no schema change; suites `accounting-integrity-fixes.e2e.mjs` (7 tests) plus new steps in `sales-subscription` (9b), `manufacturing` (28), `pos-loyalty-restaurant` (17, 18) and `withholding-tax` (7); full regression 47 suites green.
   - **Sales delivery** leaves from the warehouse of the order (`SalesOrder.warehouseId`). Purchase orders have no warehouse column, so a receipt still goes to the default warehouse.
   - **Subscriptions**: `OrderInvoicingService.recurringFromSalesOrder` bills the whole order every period (basis `RECURRING`), keyed by order + period (`sub-<order>-<yyyy-mm-dd>`), so a period is billed once and the next gets its own invoice even if the previous is still a draft; `nextInvoiceDate` moves with a conditional update on the date that was read; the order stays "to invoice". Before, period 2 found nothing left to invoice and the batch swallowed the error.
   - **Locked periods**: cancelling an invoice, bill or payment whose entries sit in a locked period is refused (`LedgerService.assertOriginalsInOpenPeriod`); the manual "reverse entry" keeps its own date and is not affected.
   - **Aged balances** (`partnerBalances`) rebuild the state as of a past date: documents dated up to it (a document cancelled later was still open), paid = allocations dated up to it that were still in force (payment date, or the date a credit note was applied; a reversal after the date does not count).
   - **Payments**: cancelling one that is matched with a bank statement line is refused until it is unmatched; after a payment is cancelled, posted credit notes with an unapplied balance settle the document again (`InvoicesService.reapplyCreditNotes`); an invoice with posted credit notes cannot be cancelled.
   - **PPh**: the tax period summary takes the withholding of posted credit notes off (rows, totals); the Bukti Potong of the original document is not changed.
   - **Manufacturing labor**: without logged minutes the plan is charged for the quantity actually made (`plannedMinutes x produced / ordered`); the Finish button no longer sends the planned minutes as worked minutes.
   - **POS loyalty**: the register's walk-in customer collects no points and shares no per-customer voucher limit (only a member the cashier picked does); a `POINTS` voucher gives its bonus points to the member (refused without one; `appliedCoupon.bonusPoints`); points that only paid for the capped part of a discount are not charged.
8. **Third round: medium findings, architecture notes, routes.** No schema change. Suites `hardening-round3.e2e.mjs` (10 tests), `inventory-routes.e2e.mjs` (6 tests) and `module-boundaries.unit.mjs`; full regression 49 e2e suites + the unit test green.
   - **Permissions**: `RequireAnyPermission` (core/auth) for shared configuration (tags, UTM, sales teams, lost reasons, payment terms: whoever manages EITHER app); `RequirePermissions` stays "all". Reading sales teams needs `sales.read` or `crm.read`. Packagings use `products.update` (`products.manage` was never declared, so only `system-admin` could manage them).
   - **Lists** sort by the keys the screens send, through `common/sorting.ts` (`resolveOrderBy`) and a key->column map per list (`sales-sort.ts`, `crm-sort.ts`, `purchase-sort.ts`); an unknown key or status is a 400. Sorting sales by Customer used to be a server error; the Purchase list ignored `sortBy`.
   - **Purchase** status moves are conditional (`PurchaseRepository.transition`): a confirm that lost a race to a cancel is a 409 and never flips CANCELLED to CONFIRMED. The order form keeps the PPh code of each line instead of dropping it on save.
   - **Ids of another company** (`core/commercial/ownership.ts`, `assertOwned`): price list, payment term, warehouse, team, salesperson, tags, UTM, lost reason, stage, contact are checked on Sales and CRM create/update/lost.
   - **Product / unit guards** through hooks `product.before-structure-change` and `uom.before-factor-change` (answered by Inventory, Purchase, Sales): a product with stock moves or open stock documents keeps its unit, tracking and type; a unit used on stock moves, order lines or vendor prices keeps its factor; a product barcode cannot equal a packaging barcode; an invalid rounding precision is refused.
   - **Sales**: reports leave PPN out of revenue; set-to-quotation is one transaction conditional on the state read and resets a subscription; editing an order claims it on the state that was checked; a subscription renewal is refused while one is open, is numbered in the same transaction and copies every line field.
   - **Sales team limit**: the team's `assignmentMax` is written to each member (on create, on member changes and when the limit is edited); the assignment run reads the member's limit, so a team limit other than 30 now applies (existing members keep their value until the team is saved).
   - **Standard cost price difference** (Odoo purchase_stock `property_price_difference_account_id`): new account role `PURCHASE_PRICE_DIFFERENCE` (5110). When a vendor bill is posted, each goods line of a category with `STANDARD` costing and automated valuation posts the goods to the purchase clearing (1300) at the standard price (`purchasePrice` x billed quantity in the base unit), the same value the receipt used, and the bill minus standard difference to 5110 (debit when dearer, credit when cheaper); a vendor credit note mirrors it. Lines at exactly the standard price, other costing methods, manual valuation, services and landed cost products are unchanged, and a bill posts as before when the 5110 account is inactive (Odoo skips the line too). Suite `inventory-standard-price-difference.e2e.mjs`. Receipts remain valued at the standard price whatever the PO price says.
   - **Negative Bukti Potong** (`WithholdingCertificate.correctsCertificateId`): posting a credit note that carries PPh issues a correction certificate (number `BUPOT-KOR/…`) per tax code with negative gross and tax amounts, in the same direction as the credited document, pointing at the original certificate and copying its partner identity. The period summary counts it like any certificate; credit notes posted before this change (no certificate of their own) are still taken off by their lines, so history is unchanged. A correction has no payment (an NTPN or SETTLED status on it is a 400, the register hides the NTPN action and marks it "Correction"); cancelling the credit note cancels its correction; the original certificate stays as issued. Tests 7–9 of `withholding-tax.e2e.mjs` (customer and vendor side).
   - **Restaurant table after a transfer/QRIS payment**: confirming the last pending payment of a POS order (or cancelling the POS draft) now emits `pos.order.completed` / `pos.order.cancelled` after the commit (`DomainEventsService`; POS never imports Restaurant); `RestaurantIntegrationListener` settles the restaurant order that points at that POS order, so the bill closes and the table is released (or the bill is freed for a new attempt) without anybody pressing "check payment". The manual `settle` endpoint stays and is idempotent. Test 19 of `pos-loyalty-restaurant.e2e.mjs`.
   - **Warehouse on purchase orders** (Odoo "Deliver To"): `PurchaseOrder.warehouseId` (additive column), set on create/update with the same ownership check as Sales (`assertOwned`), shown in the order form ("Deliver to") and detail. The receipt created for a confirmed order goes to that warehouse (its receipt operation type, locations and multi-step route); without one it keeps using the default receiving warehouse. Replenishment RFQs are grouped per vendor and receiving warehouse (the warehouse of the reordering rule). Test 10 of `hardening-round3.e2e.mjs`.
   - **Vendor price selection** (Odoo `_select_seller`, `findApplicableVendorPrice`): the price that applies to a purchase line is now chosen by currency (only prices in the order currency; there is no conversion, so others are skipped), validity on the date asked (`date`, default today), and the minimum quantity compared in the unit of the price (ordered quantity converted with the unit factors); the best tier wins (highest minimum, then lowest price). `GET /purchase/pricelists/suggest` takes `uomId` and `date` and returns the price per the unit asked for (a price kept per dozen is returned per piece for a line in pieces); the alternative RFQ clone uses the same rule. The order form asks again when the quantity or unit of a line changes, as long as its price is still the one the price list (or the product) gave it, so a typed price is never overwritten. Subcontract recipe costs ignore prices in other currencies. Test 11 of `hardening-round3.e2e.mjs`. Not done: converting prices of another currency, and a per-vendor sequence/priority of price rows.
   - **Optional dependencies in the manifests**: `ModuleManifest.optionalDependencies` (also on the catalog item) lists the modules an app works with when they are installed, without needing them: Inventory (Invoicing for valuation and landed cost entries, Purchase for reordering RFQs), Sales (Invoicing for subscription renewals), Restaurant and Garment (Invoicing for the ledger). They never change the install order or the "cannot disable while used" rule; the boot validation refuses an unknown module, the module itself, or one that is also a hard dependency. `module-boundaries.unit.mjs` now requires every import of another module to be a dependency or an optional dependency (the KNOWN_UNDECLARED list is gone), and its manifest parser was fixed: it used to pair navigation ids with the next module's dependencies, which hid that `restaurant->pos` and `garment->sales` were already declared.
   - **Contacts and CRM audit against Odoo 19** (first pass, Contacts and CRM only; the other modules are not audited again yet). Fixed, with suite `contacts-crm-parity.e2e.mjs`:
     - Contacts: a contact with only a street and a city can be saved (province and postal code are optional; documents join the non-empty parts of an address); clearing the email, phone, mobile, website or notes on an edit really clears them (the form sends null); the same bank account twice on one contact is refused; **contact tags** (`ContactTag`, the shared commercial tags) can be put on contacts, shown in the list and detail and filtered on (`tagId`), checked against the company; **typed addresses** (`ContactAddress.type`: CONTACT, INVOICE, DELIVERY, OTHER; the form has an "Other addresses" section): a sales order takes its invoice and delivery address from the customer's typed addresses (the main address when none), a new customer on a draft order brings its own addresses, and a customer invoice is addressed to the invoice address (`common/contact-address.ts`).
     - CRM: the status of a lead or opportunity is no longer written through an update (400; use won, lost, reopen, archive); won, lost and reopen are guarded by the current status (a won one cannot be lost, a lost one cannot be won, an archived one is restored as it was); the forecast uses the probability of each opportunity, an explicit 0% included; the default stage cannot be deactivated or stop being the default, a stage that any record still uses cannot be deleted, and a record never ends up without a stage (the first open stage is the fallback); confirming a quotation raises the expected revenue of its opportunity to the untaxed amount of the order when that is larger (Odoo sale_crm, `CrmIntegrationListener` on `sales.order.confirmed`); converting a lead links the customer that already has its email instead of creating a second one.
     - Second round (same suite): **duplicates and merge of contacts** (`ContactMergeService`): `GET /contacts/duplicates` (email, tax number as digits, name; the form warns while a contact is entered and links to the one found) and `POST /contacts/:id/merge` ("Merge duplicates" in the detail, needs contacts.update and contacts.archive): the chosen contacts are archived, and their sales and purchase orders, leads, stock operations, POS orders, projects, vendor prices, reordering rules, analytic records, subcontract recipes, sub-contacts, addresses, bank accounts (not repeated) and tags move to the kept contact, which fills its empty email, phone, mobile, website and tax identity from them. A contact with accounting records (invoices, payments, journal items, manual entries, withholding certificates, reminders) cannot be merged: the ledger is never rewritten, so it is archived instead. **Leads can be marked lost and reopened** (`POST /crm/leads/:id/lost|reopen`; an archived lead is restored by reopening it; a lost lead cannot be converted). **Lead assignment**: a lead no team rule fits stays unassigned (it used to go to the first team), a rule on the city or the source is not met by a lead that does not say, and the assignment now also runs on a schedule (`CrmAssignmentScheduler`, every `CRM_ASSIGNMENT_INTERVAL_MINUTES`, default 360, 0 switches it off; it only acts on teams that opted in, and the same conditional update as the button claims each lead). Verified once with an API instance on a 3-second interval (the lead was assigned by the schedule); the e2e suites do not run the timer.
     - Found while doing it: the web called PUT on the contact, product and unit-of-measure update routes, which only answer PATCH, so saving an edit of any of them from the screens failed with a 404 (no e2e suite noticed: they call the API directly). Fixed in the web services, and `web-api-methods.unit.mjs` now matches every `apiClient` call of the web to a controller route and fails when the path exists with another method. `deleteOrder` of the purchase store calls a route that does not exist but no screen uses it.
     - Bug round (same suite, tests 16–18): converting a lead straight into a won stage wins it (it used to sit in the won column as an active opportunity); an opportunity always has a stage (a null stage is a 400), changes stage only while it is open (an archived one no longer slips through) and its stage date moves only when the stage does; the tags and the record of a lead or opportunity are saved in one transaction; changing the members of a sales team removes only the ones that left and adds only the new ones, so the ones that stay keep their own limit and count; saving a contact keeps its bank account rows (same id and creation date, new details) instead of deleting and recreating them; a credit limit belongs to a customer (a contact that is not one has none). Browser check: all 30 Contacts and CRM screens open without console errors, failed requests or overflow, and saving a contact, a lead and an opportunity, won, lost and reopen from the screens were driven in the browser and confirmed in the database and the audit trail.
     - Still open from this pass (Contacts): commercial and address sync between a parent and its children, title, job position, industry, ref, language, salesperson and country fields, kanban and group-by, chatter on the detail page, Titles, Industries and Bank Accounts under Configuration. (CRM): recurring revenue and prorated revenue, predictive lead scoring, a CRM settings page, stages per team, the Forecast, Pipeline, Leads and Activities reports and the Odoo filters and group-bys, the next won stage instead of the first.
   - **Sales and Purchase audit, bug round** (suite `sales-purchase-fixes.e2e.mjs`, 9 tests). Sales: optional lines no longer count in the delivery, the draft invoice, the manufacturing trigger, the product report, the down-payment tax or the PDF tax rows; a catalog price and cost follow the unit chosen on the line (a dozen of a product priced per piece costs 12 pieces; a typed price is left alone; the web form reprices when the unit changes); `invoiceStatus` now follows the invoices (TO_INVOICE, INVOICED, UPSELLING; a cancelled draft or a posted credit note takes it back); date filters cover the whole last day in Jakarta time (`common/date-range.ts`); the quotations and orders lists keep to their own statuses; cancelling a subscription order closes its subscription; pause, resume and close need a confirmed order and a closed one cannot be closed again; a cancelled document is not sent by email; a quotation template only takes products of the company. Purchase: a vendor price is valid through its last day and its unit must be of the product's unit category (create and update); the suggest endpoint takes the order currency and refuses a quantity that is not a positive number; a lead time or minimum of 0 stays 0; editing an order sends and checks `version` (409) and claims the row on the status read, so a confirmation in between is not overwritten; an alternative RFQ can only be made from an open RFQ and the vendor is checked before anything is written. Feature gap from the audit that stays open: editing a confirmed order in Sales and Purchase. Found in the browser check: the unit change on a sales line whose product is not among the loaded catalog left the price unchanged; it now reads the product itself.
   - **Receipt and billing status on the purchase order list** (suite `purchase-status.e2e.mjs`): `PurchaseOrder.receiptStatus` (NOTHING, PENDING, PARTIAL, FULL) and `invoiceStatus` (NOTHING, TO_INVOICE, INVOICED) are columns of the order, shown as "Receipt" and "Billing" in the list (the dashboard's recent orders carry them too). `OrderQuantitiesService.refreshPurchaseStatus` works both out: receipt from the quantities Inventory received (goods lines only, only with Inventory), billing from the bills (draft and posted, minus posted credit notes) against what can be billed (the ordered quantity, or only what was received for a product billed on receipt; nothing to bill yet shows NOTHING). It runs inside the transaction of every bill created, posted or cancelled and of every credit note posted, and after the events `purchase.order.confirmed`, `purchase.order.cancelled` and the new `inventory.order-operation.validated` (emitted post-commit when Inventory validates a delivery or receipt linked to an order; `OrderStatusListener` in Invoicing). The same event now also refreshes the sales order's invoicing status, so UPSELLING follows a delivery too. Confirmed orders from before the columns existed are worked out once at start-up. The list has "To receive" (receipt PENDING or PARTIAL) and "To bill" (billing TO_INVOICE) presets, backed by the `receiptStatus` and `invoiceStatus` query parameters (one value or a comma-separated list; an unknown value is a 400), and the order detail shows both. The purchase form also keeps the name of a product that is not among the loaded ones (the select showed its id).
   - **Editing confirmed Sales and Purchase orders** (suite `confirmed-order-edit.e2e.mjs`, 6 tests): `PATCH /sales/orders/:id` and `PUT /purchase/orders/:id` accept a CONFIRMED order. Lines are edited in place by `id` (a line with an id is updated, one without is new, one left out is removed), so stock documents and invoices keep pointing at them; totals are recomputed. Fixed once confirmed: customer/vendor, currency, price list, payment term, warehouse (a different value is a 400); free: lines, notes, terms, customer reference / vendor reference, delivery date / expected arrival. Subscription orders and locked orders cannot be edited. Rules (hook `order.before-lines-update`, answered by Invoicing inside the transaction): a quantity cannot go below what is delivered/received or invoiced (draft and posted bills count), a line that moved stock or was billed cannot be removed, its product or unit cannot change, and its price cannot change once invoiced. Lines of cancelled documents let go of a removed order line. After the commit the event `order.lines-updated` makes Inventory adjust the open delivery/receipt to what is still outstanding (`syncOpenOperationsWithOrder`: shrink or grow lines, add new ones, cancel an emptied document, reserve again, or create a new document when everything was already delivered and the order was increased) and Invoicing refresh the invoicing / billing and receipt statuses. The edit pages show a banner, lock the fixed fields and read "Save changes"; the detail pages offer Edit on confirmed orders. Not done: manufacturing orders created by a confirmed sales order are not changed by an edit, multi-step routes assume every open step asks for the same outstanding quantity, and the unit price of a line that was only delivered (not invoiced) may change.
   - **Invoicing and Accounting audit, bug round** (audit against Odoo 19 `account`; suite `invoicing-accounting-fixes.e2e.mjs`, 8 tests). Invoicing: the invoicing status of a sales order is worked out by quantity (an order with PPN never reached INVOICED because invoiced line amounts were compared with a total that includes tax), and the amounts that cap a down payment are in the units of the order total (`regularInvoicedAmount`: untaxed + PPN - PPh); a down payment that was credited has nothing left to deduct on the final invoice; invoicing by delivered quantity is no longer capped at the ordered quantity for sales (the excess of an upsell can be invoiced); a draft's due date follows its payment term when the invoice date changes and cannot precede the invoice date; down-payment invoices carry the payment term; a posted invoice with a settled or reported withholding certificate cannot be cancelled. Dates: every ledger entry is dated with the Jakarta calendar day (`jakartaDay` in `common/date-range.ts`, applied once in `LedgerService.post` and `reverseEntries`), so period locks, entry numbers (year), reports and reversals agree for the hours between midnight Jakarta and midnight UTC; default invoice and payment dates, certificate periods, aged balances and the report "today" use it too. Accounting: reversing an entry works when its accounts or journal were archived since (`isReversal`), the stock journal (STK) cannot be deactivated, changing an account type is refused while sub-accounts have another type, a manual entry of a locked period cannot be reversed, the partner ledger keeps reversed documents and their reversals (it ties to the General Ledger), the analytic report includes its last day, a bank CSV with an impossible date (31/02) is a 400 instead of a 500, and a file imported again is not doubled (`skippedDuplicates`; two equal lines inside one file stay two transactions). Existing tests that read "today" in UTC (`accounting`, `cash-flow`) now read the Jakarta day. Second pass (same suite, tests 9-10, plus `analytic-followups`): the balance sheet shows "Previous years earnings" apart from "Current year earnings" (the fiscal year is the calendar year); credit notes age by their own due date in the aged balances instead of always sitting in "current"; the same follow-up level is not sent to the same customer twice within 7 days (`sendAgain` overrides it on purpose); an invoice already exported for e-Faktur is corrected with a credit note, not cancelled; a bank CSV date written as day/month without a year is never in the future (a date more than a month ahead is the year before). Not done, they need a design of their own (unallocated/advance payments and over-payment were done afterwards, see below): early-payment discount, reconcile models and write-offs, Odoo-style lock dates (fiscal-year, tax, sale, purchase), the trial balance resetting income and expense openings at the fiscal-year start, aged balances built from the ledger instead of the documents, the invoice date filled at posting time, and zero-total documents (the ledger refuses an entry without two positive lines).
   - **Advance payments, overpayments and outstanding credits** (Odoo 19 `account.payment.register` + the outstanding credits widget of an invoice; suite `payment-credits.e2e.mjs`, 7 tests; no schema change). Register Payment takes an `amount`: more than the allocations is "Keep open" (the rest stays on the partner as a credit; less than the allocations is a 400); a payment can have no document at all (`partnerId` + `partnerType`: customers pay us, we pay vendors) and is then an advance. The rest is posted on the receivable (payable) account with the partner, like the unreconciled line of an Odoo payment, so applying it later is an allocation only, no entry. `GET /invoicing/invoices/:id/credits` lists what can be applied to an open invoice or bill (payments with an unapplied amount, and posted credit notes with a balance, of the same partner; a credit note is no longer tied to its own invoice); `POST /invoicing/invoices/:id/credits` (Add: `paymentId` or `creditNoteId`, optional `amount`, defaults to the smaller of what is due and what the credit holds) and `POST .../credits/:allocationId/remove` (Remove: the amount is open again). `Payment.unallocatedAmount` (amount minus active allocations) is in the payment DTOs, the list has an "Open credit" filter (`unallocated=true`) and column, the detail shows it. Cancelling a payment still takes back every allocation, the applied credits included. What open credits change elsewhere: the aged receivable/payable and the overview show them as negative balances aged by the payment date (also as of a past date), the credit limit of a customer works on the net balance, and a customer whose open credit covers what is overdue is not in the follow-ups. The invoice detail has the "Outstanding credits" panel (Add) and a Remove button on applied payments and credit notes; the Register Payment dialog and the New payment page accept more than is due and say what stays open. Second pass (same suite, tests 8-9; schema: `Payment.refundOfId`, `Payment.writtenOffAmount`, both additive): **refund of an open credit** (`POST /invoicing/payments/:id/refund`, "Refund open credit" on the payment): an outgoing payment to the customer (an incoming one from the vendor) that takes its amount off the credit of the payment it refunds and posts cash against the partner's receivable/payable account; a payment whose credit was partly refunded is cancelled after the refund, cancelling a refund gives the credit back, a refund holds no credit itself, and the detail shows "Refund of" and "Refunded". **Payment difference handling** like the Odoo wizard: `differenceHandling` OPEN (keep an overpayment open, the default) or WRITE_OFF ("Mark as fully paid") with a difference account (an active account that is not a receivable or payable control account): short, the document is paid in full and the loss is debited to the account; over, the surplus is credited to it instead of kept as a credit (`writtenOffAmount`); a shortfall without write-off is still a 400. The Register Payment dialog and the New payment page offer both choices with the account select, the contact's Payments button shows its open credit (`customerCredit`, `vendorCredit` in the invoicing summary), and the New payment page warns that an advance has no tax invoice (an advance tied to an order goes through the down-payment invoice, which carries the PPN). Date defaults of these dialogs are the Jakarta day. Reconcile models were done afterwards (see the next entry). Still not done: PPN invoicing of a free advance payment.
   - **Reconciliation models** (Odoo 19 `account.reconcile.model`, the "button to generate counterpart entry" kind; suite `reconcile-models.e2e.mjs`; schema: `ReconcileModel`, `ReconcileModelLine`, additive). A model is a named recipe of counterpart lines (account, label, percentage of what is left on the statement line or a fixed amount), optionally tied to one bank or cash journal; accounts must be active, of the company, not a receivable/payable control account and not a bank or cash account; a model of percentages has to make 100%. `POST /accounting/bank/statement-lines/:id/apply-model` settles what is left of a statement line with a model in one step: an entry is posted on the line's bank journal (the bank account against the model's accounts, dated the line's date, period locks apply), and the line is matched with its bank leg, so it becomes RECONCILED; percentages are taken of what is left, the last line takes the rounding cent, and the model has to cover all of it (a fixed model that does not is a 400 and nothing is posted). Unmatching puts the line back; the entry stays on the books and is reversed like any entry. CRUD under `/accounting/reconcile-models` (`accounting.journals.manage`; archived models are not offered or applied). The Accounting configuration lists the models (name, journal, lines, active switch), a full-page form edits them, and the Reconciliation screen shows the models of the line's journal as "Settle with a model" buttons. The balance of a credit note is paid back to the customer with Register Payment on the credit note (covered by `payment-credits.e2e.mjs`). Not done: model types that suggest or match by themselves (invoice matching rules, regex on the statement label), taxes on model lines, and PPN invoicing of a free advance payment (it needs a tax decision: an advance tied to an order goes through the down-payment invoice).
   - **Lock dates, fiscal year in the trial balance, automatic matching** (suite `accounting-locks-automatch.e2e.mjs`, 7 tests; schema: `AccountingLockDates`, additive). Odoo 19 lock dates per company: **fiscal year** (no entry of any journal on or before it), **tax** (no entry that carries PPN: it touches VAT_OUTPUT or VAT_INPUT), **sales** and **purchase** (only the journals of that type), and **hard** (everyone, can only move forward, never back or away and never into the future). They are enforced in `LedgerService.assertPeriodOpen` for every posting and, for what is already posted, in `assertOriginalsInOpenPeriod` (a document or manual entry on a locked date cannot be cancelled or reversed: issue a credit note or refund). `GET/PUT /accounting/lock-dates` (`accounting.periods.manage` to change), the Accounting Periods screen has the card with the five dates; the per-period locks stay as they were. **Trial balance:** income and expense start over with the fiscal year (the calendar year), so the opening balance of a range that starts after 1 January carries only that year; what earlier years made is one equity line, "Previous years unallocated earnings", so opening, period and closing totals stay equal (the balance sheet already separated previous years). **Auto-match** (`POST /accounting/bank/auto-match`, "Auto-match" on the Reconciliation screen): a statement line with exactly one open journal item of the same remaining amount, in the same direction and within a week, is matched with it; several candidates or none leave the line to a person (the journal items are read once per run, about 0.2 s for a busy account). Not done, they need a decision or design of their own: early-payment discount (it changes the tax base, which in Indonesia is a tax decision), zero-total documents (the ledger refuses an entry without two positive lines), the invoice date filled at posting time (it needs a nullable date on drafts), PPN invoicing of a free advance payment, aged balances built from the ledger instead of the documents (they tie out now that credits are included), and matching rules by label (regex) or partner.
   - **Inventory audit, bug round** (audit against Odoo 19 `stock`, `stock_account`, `product_expiry`; suite `inventory-audit-fixes.e2e.mjs`, 5 tests). **Editing a confirmed order** (`syncOpenOperationsWithOrder`, rewritten): every step of a route has to move the whole ordered quantity, so what a step still asks for is the ordered quantity minus what that step already moved (the delivery or receipt step net of returns, the others by their own movements); an edit used to compare every open document with what was delivered or received and could cancel the put-away of goods that had already arrived (2-step receipt) or over-plan pick/pack/ship backorders. A step that already moved what was ordered is left alone; when the first step has nothing open but something left to move, a new chain is created for exactly that quantity (`ensureOperationForOrder(…, only)`); only the lines whose quantity or product changed are touched (the event carries `lineIds`: a price edit never creates or changes a document), a document emptied by a removed line is cancelled, and a document line of a product that was swapped is replaced. **Lots:** use, removal and alert dates are the expiration date minus the days of the product (`lotDatesFor`, receipts and manufacturing output), not today plus the days, so a lot is no longer "expired" 30 days after it arrived; the lot list and its filters treat a past removal date as expired like FEFO does; a serial that is already in stock cannot be received again; the lines of one validation add up per lot (a lot on two lines cannot leave twice); a line of the original operation can be returned once per return (the returns list is reachable: `returnOfId` filter and the smart button). **Valuation:** a receipt is valued without the PPN that the PO price includes. **Reordering:** the forecast counts a waiting draft delivery only for what it still lacks (its partial reservation was subtracted twice), counts RFQs per destination warehouse, a rule's warehouse has to belong to the company, and running the replenishment needs the purchase permission too. **Other:** waiting operations are only touched (version bump) when something was reserved, the landed-cost receipt picker filters in the query instead of after the newest 100 (and leaves out customer returns), and the moves report, the movement list, the operation dashboard buckets and the document and scrap number years follow the Jakarta day. Found by the regression meanwhile, in Invoicing: the credit note of a down payment was numbered `DP/year/n` from the credit note counter while the down payments use the same prefix from the invoice counter, so a number could collide (a 500 at random, depending on the counters); it is `RDP/year/n` now. Not done, they need a decision or design of their own: reservation and availability through the location hierarchy (stock in sub-locations), the operation type settings (reservation method, create/use existing lots) that are stored but not used, a guard or revaluation when the costing method of a category changes with stock on hand and a revaluation when a standard price changes, lots on POS sales of tracked products (POS has no lot picker), cost data for users with only `inventory.read`, Validate filling the done quantity from the reservation, backorders keeping their reservation, rounding of quantities to the unit precision, and putaway rules.
   - **Location hierarchy and operation type settings** (Odoo `stock`: `child_of` locations, `reservation_method`, `use_create_lots`, `use_existing_lots`; suite `inventory-hierarchy.e2e.mjs`, 10 tests). **Hierarchy:** the stock of a location counts its internal sub-locations (`StockLedgerRepository.subtreeIds`, balance methods take `exact` for a count that is made at one location). A delivery or transfer reserves from the source location first, then from the sub-locations that hold the stock, lot by lot earliest expiry first (`freePieces`, `LotFefoService.lotsAt` per lot and location); its lines are split per location and pinned (`StockOperationLine.sourceLocationId`, new nullable column) and each movement leaves from the pinned sub-location, so no location goes negative. Releasing a reservation frees the pins; validating a delivery that was never reserved reserves it first and spreads the typed done quantity over the split lines; operations waiting for stock wake up when stock arrives in a sub-location (`withAncestors`). The same spread applies to immediate postings (POS and other modules), transfers, subcontract and production component consumption and scrap. **Operation type settings:** `reservationMethod` is applied: AT_CONFIRM reserves when the order creates the document (it did not before: a sales delivery stayed a draft until Check availability; short of stock it now waits and reserves when stock arrives), MANUAL leaves it to Check availability, BY_DATE to a scheduler (`InventoryReservationScheduler`, every `INVENTORY_RESERVATION_INTERVAL_MINUTES` minutes, default 60, 0 = off) and to `POST /inventory/operations/reserve-due` (Odoo "Run scheduler"), which reserves the documents whose scheduled date is within `reservationDaysBefore` days. `useCreateLots` / `useExistingLots` are enforced when a receipt (not a return) is validated; a lot made by one line of the receipt counts as new for its other lines. A manufacturing run caught a mismatch meanwhile: the lots held for an order are now keyed per lot and location like the FEFO picker. Not done: putaway rules, per-location display of the split lines on the web form, count (adjustment) per sub-location in the UI, and the other items listed in the previous bullet.
   - **Costing, putaway, rounding and POS lots** (Odoo `stock`, `stock_account`; suite `inventory-costs-putaway.e2e.mjs`, 9 tests). **Revaluation:** a new standard price (the purchase price of a product whose category values at standard cost) or a new costing method (a product moved to another category, or the category's method edited) revalues the stock on hand in the same transaction (`product.cost-changed` and `product-category.cost-method-changed` hooks, answered by `InventoryRevaluationService`; Products never imports Inventory). The books carry the valuation layers plus earlier revaluations; the difference to what the stock is worth at the new cost is stored as a `StockRevaluation` and posted Dr/Cr Inventory (1200) against the new role `INVENTORY_REVALUATION` (5310). Average cost carries on from what the stock is worth (no entry); FIFO rebuilds the open layers from the stock on hand (a standard-cost layer was never drawn down) and values at them; products without stock are left alone. Listed on the Valuation page (tab Revaluations, `GET /inventory/valuation/revaluations`). **Validate** fills the done quantity itself: what is reserved for a delivery or transfer (a document that holds nothing is reserved first), what was planned for a receipt; the web form prefills the same. **A backorder keeps the reservation** of what was not delivered. **Rounding:** quantities typed on an operation (create, edit, validate, count) are rounded half-up to the precision of the line unit and refused when smaller than it; immediate postings of other modules (POS) are not rounded because they also price the sale, and base conversions are not rounded (a 2500.5 g line is 2.5005 kg). **Putaway rules** (`PutawayRule`, `/inventory/putaway-rules`, page Inventory > Putaway Rules): a rule for a product, a category (the closest parent category wins) or any product, from a location to a location below it; applied when an operation is validated (not to deliveries), the closest location with a matching rule wins, then product, category, any, then the sequence; the line keeps the location it was stored at (`StockOperationLine.destinationLocationId`). **Cost data** (unit cost, value, valuation totals, scrap cost) is null in every response of the Inventory and Scrap controllers for a user without `inventory.reports.read` or `inventory.manage` (`CostVisibilityInterceptor`). **POS lots:** a sale of a tracked product takes the earliest-expiring free lots, or the lot the cashier chose in the register (new `PosOrderLine.lotId`, `GET /pos/registers/:id/lots`); stock the lots cannot cover leaves without a lot instead of stopping the sale; a refund restocks into the lots of the sale. Not done: putaway by storage category or package, capacity checks, the lot of a POS return split over earlier partial refunds, location of the putaway line shown on the web form, and manual revaluation of a product with an explicit value.
   - **Storage categories, manual revaluation, refund lots** (suite `inventory-costs-putaway.e2e.mjs`, tests 8 to 10). **Storage categories** (`StorageCategory`, `StorageCapacity`, `StockLocation.storageCategoryId`, `/inventory/storage-categories`, pages Inventory > Storage Categories and the field on the location form): capacity of a product (base unit) and "allow new product" (empty only, same product only, mixed); a putaway rule skips a location that cannot take the goods and the next rule is tried, lines of one document count against the capacity together, and goods nobody can take stay at the destination of the operation. **Manual revaluation** (`POST /inventory/valuation/revaluations`, permission `inventory.manage`, page Valuation > Revaluations > Revalue stock): sets what the stock on hand of an average-cost product is worth, posts the difference and the average cost follows; standard-cost and FIFO products, products without stock and an unchanged value are refused. **POS refunds** take back the lots of the sale in the order they were sold, less what earlier partial refunds already returned. The operation form shows where a putaway rule stored a line. Not done: putaway by package (Nusa has no packages) and the maximum weight of a storage category.
   - **Security audit fixes (T, W, F, C, Y, E, D)**: a named lot on `postImmediate` counts what the same call already draws (no double draw); a credit note's lines may not exceed the quantity left on the origin lines and keep their tax/withholding; one allocation of a written-off short pay cannot be removed alone; a company logo PNG is validated (size, chunks, bounded inflate) on upload and before a PDF embeds it; a withholding certificate cannot be lowered in status or lose its NTPN; a price/costing change that revalues stock needs `inventory.manage`; the cost-data mask (`CostVisibilityInterceptor`) also covers landed costs and manufacturing. Sales margin and product `averageCost`/`purchasePrice` stay visible by policy. Verified by the full regression (68 suites) plus new assertions in payment-credits, withholding-tax and tax-identity; T, W, E, D have no dedicated test yet.
   - **Security audit run-2 fixes (C2, C3, C6, C7, C10) and run-1 leads (A, H, I, J, K, L, M, N, O, P, Q, R, U, V, Z)**: a credit-note line may not credit a higher price after discount than its origin line; an invoice with a recorded NSFP cannot be cancelled; changing a category's valuation mode (or moving a product across modes) needs `inventory.manage`; `isActive` is no longer a product edit field (archive routes only); a limited automatic POS promotion is skipped once its cap is used and never stacks with a voucher; `users.manage` is confined to the companies the actor administers; project task edits and reassignment follow the assignee rule; payment-term, quotation template, subscription plan, UoM, activity type and assignee ids are ownership-checked; chatter stores only base64 data URIs, writes only NOTE/MESSAGE from requests, links only same-document files, deletes only own uploads, feeds metadata only and caps files per document; login failures lock per source address (10) and per account (50) under an advisory lock; bulk and single approve both need `purchase.approve`; the invoicing accounts balance needs `accounting.read`; scrap location must be an inventory-adjustment location; raising a confirmed purchase order above the approval threshold needs `purchase.approve`; unlock needs `sales.manage` and set-to-quotation from CONFIRMED needs `sales.cancel`. New suite `security-fixes-2.e2e.mjs`; full regression passes. Not covered by a dedicated test: C2 price bound, C10, H, U, V, set-to-quotation permission.
   - **Security audit policy items (C1, C4, C5, C8, C9)**: a deactivated company is out of reach for its members (guard, login, `/auth/me`, switch-company); a landed cost line cannot credit a receivable/payable control account or a bank/cash account; unmatching a match made by a reconcile model reverses the entry that model posted (so apply, unmatch, apply leaves one entry); scrap on a manufacturing order stays within the planned quantity of the component (a larger write-off is an Inventory scrap); approving a bill matching exception is the new permission `accounting.matching.approve` (`accounting.reconcile` no longer approves). Subcontract resupply was left as is: it only moves the components of the chosen BOM. Tests: `security-fixes-2.e2e.mjs` (C1, C9), `reconcile-models.e2e.mjs` (C5); C4 and the C8 cap have no dedicated test.
   - **Security audit run-3 fixes (R1, R2, R3, V3, V4, V6, K1, K2, K3, K5, I1, I2, I3, A2, S1, M6)**: the logo PNG validator accepts one IHDR, contiguous IDAT, no interlacing, an exact inflated size and valid filter bytes (pdfkit decodes in an uncatchable callback); a password or the active flag can only be changed by an administrator of every company the user works in, and the user list shows only the people of the caller's companies; a category move to or from "none" counts as AUTOMATED for the valuation-mode guard; module install/disable/enable/plan are for a system administrator (module state is tenant-level); set-to-quotation refuses a locked order; kit BOM explosion merges per level and has an expansion budget (20,000 kit lines, shared across a BOM list); MO scrap takes a per-order advisory lock for its cap check and write-off; the CRM forecast needs `crm.reports.read` (the overview dashboard stays on `crm.read`); `actualMinutes` is capped at 31 days; a return cannot be returned again, a split return line keeps `returnOfLineId` and its share of the done quantity; scrap subtracts lot reservations and holds and never posts an unallocated rest for a lot; an activity type that is in use (or followed by another) cannot be deleted; the sales loyalty routes need `pos.config.manage` as well and refuse a percentage above 100 and bad dates; list limits are capped (customers 100, subscriptions 100, scraps 200). Tests: `security-fixes-2.e2e.mjs` (R2, V3, R3, A2, V4, K3, M6, K5, S1, V6), `tax-identity.e2e.mjs` (R1), `manufacturing.e2e.mjs` (K1 kit expansion budget, K2 eight parallel scrap requests: exactly one passes), `inventory-costs-putaway.e2e.mjs` (I1 split return moves exactly the returned quantity, I2 return of a return refused, I3 reserved lot not scrappable). Decided as Odoo parity or by design and left as is: cancel after delivery/receipt, free documents to customer/supplier locations, reconcile-model posting under `accounting.reconcile`, invoicing.manage account rename, subscription invoice drafts under sales.manage, `averageCost` for products.read.
   - **Hardening round (after run-3)**: `PermissionsGuard` now refuses a handler that declares no permission unless it carries the new `@Authenticated()` marker (31 handlers marked: own session, company-scoped catalogues, chatter/activities whose services check the document type); `test/route-permissions.unit.mjs` scans every controller so a forgotten decorator fails a test. The login response carries the session token outside production only; the demo accounts of the login view (pre-filled and listed) exist in dev builds only. `ParseUUIDPipe` on 76 entity-id params, `@ArrayMaxSize` on 24 line/id arrays, bank CSV import bounded (90,000 characters, 500 lines, amount range), `x-correlation-id` kept only as a short plain token, `noopener` on the remaining `window.open` calls, and a `data:` check before the chatter download. Not done (deployment decisions): CORS localhost trust, CSP, Postgres published on 0.0.0.0, `NODE_ENV` seeding gate, `trust proxy`. The MO scrap cap now claims its room under a short per-order lock (a pending claim row) instead of holding a connection for the whole write-off.
   - **Mutation check of the run-3 tests**: with the fixes reverted one by one in a throw-away build, the tests for K1 (kit budget), K2 (eight parallel scraps all passed), I1 (split return), I2 (return of a return), I3 (reserved lot scrapped) and V6 (locked order reopened) all fail; they pass on the fixed code.
   - **Security audit run-4 fixes (W2, X1, X2, Y1, Y2, Y3, Y4, X3, X4, W3, W4)**: the quantity delivered/received that feeds delivered-basis invoicing, purchase receipt status and 3-way matching counts only DELIVERY/RECEIPT operations and their returns (the pick/pack/store steps of a multi-step route carry the same order line and counted the goods once per step); the stock advisory lock is one shared helper (`common/sql/stock-lock.ts`) used by every stock posting, the revaluation and the product update that changes a cost or category, always before any product row (no more two lock keys, no inversion); a purchase confirmation is conditioned on the version its approval decision was based on; a bank match and the reversal/cancel of the same entry both take the entry lock; withholding certificate and NSFP writes are conditional on the state that was read, and an e-Faktur export refuses when an invoice changed meanwhile; a POS refund changes the loyalty balance with one relative statement; a manufacturing scrap re-holds the components only under the order lock and only for a running order; a restaurant payment claim (paymentKey) blocks line edits, split, merge and cancel from the moment it is made, and a failed charge gives the claim back; a delivered line of a confirmed sales order cannot be made optional; the approval settings and `ensureDefaults` no longer need a second pooled connection inside a transaction. Tests: one deterministic test per fix (a transaction holds the lock or the row while the request waits), in `inventory-routing-analysis`, `inventory-costs-putaway`, `purchase-approval-bulk-analysis`, `efaktur`, `withholding-tax`, `accounting`, `pos-loyalty-restaurant`, `manufacturing`, `confirmed-order-edit`. With the fixes reverted in a throw-away build each of these tests fails. W4 (pool) has no dedicated test. W1 is fixed separately: `companies.read` no longer lifts the membership scope of GET /companies, /companies/:id and /companies/:id/logo (only system-admin and `companies.manage` read every company of the tenant), and the seeded `employee` role no longer holds `companies.read` (existing installations keep the grant, which is now harmless). `tax-identity.e2e.mjs` asserts that staff of JKT01 get 404 for HQ and see only their own company in the list.
   - **Security audit run-5 fixes (Z1-Z6)**: a credit note of a down payment that a final invoice already deducted is refused (at creation and at posting; crediting that final invoice gives the deduction back and makes the down payment creditable once) because the money would otherwise go back twice; a recurring (subscription) invoice is posted against the order quantity of ONE period, so periods 2, 3, ... post (earlier periods no longer use up the quantity) and a subscription order stays TO_INVOICE while it runs; a POS cash refund rounds on the cumulative cash refunded of the order (the payouts add up to what was paid) and only when the order was paid entirely in cash, like the sale; the lots already picked by earlier wants of one stock-hold call are tracked by `lotId|locationId` (a regression of the lot-by-location change: a manufacturing order with two wants of one tracked product held one lot beyond its quantity); production bootstrap only creates what is missing (company names, unit rounding/active, CRM stages are no longer reset on every start) and a demoted bootstrap administrator no longer gets the system-admin role back (the role is granted when the account is created or to a company nobody administers); a price-list item with a minimum quantity applies only from that quantity (`PriceQuery.quantities`, base units per product; the POS catalog and estimates price one piece). Tests: `stock-hold.unit.mjs`, `bootstrap-production.e2e.mjs`, and new cases in `vat-pos` (Z3), `invoicing-accounting-fixes` (Z1, Z1b), `sales-subscription` (9c, posts three periods out of order) and `umkm` (04b); with the fixes reverted in a throw-away build each of them fails. Audit: `run-5/REPORT.md` lists the other verified findings (Z7-Z30).
   - **Security audit run-5 fixes (Z8-Z10)**: a final invoice that down payments cover in full totals 0 and now posts (revenue against the released deposit liability, no receivable line, payment state PAID); a zero document without a deposit deduction is still refused. An invoice that deducted a down payment is credited in full and once (the deduction is a fixed amount copied whole onto the credit note, so a partial credit note handed it back for part of the goods and every further one again); to return part of such goods, credit the whole invoice and invoice the rest again. A request key returns the draft it created only for the same order and the same kind (down payment or regular invoice): another order or kind gets a 409 instead of that invoice, and the `sub-` prefix of the server-derived subscription period keys is reserved (a client key that mimicked `sub-<order>-<period>` could make a subscription skip a period). Tests in `invoicing-accounting-fixes` (Z8, Z9, Z10); with the fixes reverted in a throw-away build each fails.
   - **Security audit run-5 fixes (Z7, Z16-Z18, Z20, Z21, Z25, Z26)**: an e-Faktur export stamps the invoices in one transaction that is rolled back when an invoice changed meanwhile (the others no longer stay flagged as exported and uncancellable without a file); `LedgerService.reverseEntries` takes the entry locks itself before it decides what to reverse (the unmatch of a reconcile model reversed from a stale read, and a bank match could land on the reversed entry); a serial number is one BASE unit (a dozen on one serial is refused) and the same serial cannot come in on two lines of one document; a pick, pack or storage step of an order cannot be returned (it carried the order link and counted as goods back from the customer), and the four order-quantity queries count a return only when its source is a delivery or a receipt; a POS refund of two lines of one lot-tracked product returns each line to its own lot (the lots the refund already used are tracked across lines); cancelling a kitchen ticket never leaves a negative or oversized sent quantity after a split; "Assign lots (FEFO)" takes the operation row lock (then the stock lock) and reads the status under it, and the order-edit sync locks the open documents of the order first and re-reads them (a document validated meanwhile is no longer rewritten or set back to open): the lock order is document, then order, then stock lock, as in a validation; a change of tracking, unit or type of a product runs its "no stock moves yet" check under the stock lock in the transaction of the update. Not done: the unit-of-measure conversion factor guard (`uom.before-factor-change`) still checks without a lock (it only matters for a unit used on document lines alone); the advisory-lock/order-row inversion of Z19 is untouched. Tests: `efaktur` (Z16), `reconcile-models` (Z17), `inventory-lots-expiry` (Z20), `inventory-routing-analysis` (Z7), `pos-loyalty-restaurant` (Z25, Z26), `confirmed-order-edit` (Z18), `inventory-fefo` (Z18b), `inventory-costs-putaway` (Z21): the lock ones hold a row or the stock lock in a transaction while the request waits; with the fixes reverted in a throw-away build each fails.
   - **Security audit run-5 fixes (audit trail: Z11-Z14, Z28)**: the Purchase module now writes audit rows (it wrote none): order created/updated/sent/confirmed/approved/approval requested/cancelled, the approval settings (with the old and the new threshold), vendor prices created/changed (old and new)/deleted. `AuditService.logIn(tx, …)` writes a row INSIDE the transaction of the change and does not swallow a failure (the change rolls back with it); it is used for the actions whose repudiation matters: role assignment and user deactivation/reactivation/password reset, manual entry post and reverse, payment register/refund/cancel, invoice post and cancel, purchase order cancel, e-Faktur NSFP update, loyalty program delete. `log` stays for the rest. `changesOf(before, after, keys)` puts `{ before, after }` in the payload: company tax identity (NPWP, NITKU, PKP), tax codes and withholding codes, NSFP and transaction code, product prices and structure, the roles a user had before an assignment, user active state; payment register also records the write-off account and amount. The audit redaction now matches secret keys by pattern (newPassword, accessToken, apiKey, client_secret…), not by exact name. A loyalty program that discounted a POS sale cannot be deleted (deactivate it; its sales keep the link and the usage count), create and delete are audited. A manufacturing scrap claim left `pending:` by a request that stopped is settled the next time the order scraps (linked to the validated write-off that was posted for it, else dropped), a claim is no longer given back once the write-off happened (the link is retried three times), and an in-flight claim is not listed as a scrap line. Tests: `purchase-approval-bulk-analysis` (Z11), `security-fixes-2` (Z12/Z13: a trigger makes the audit insert fail and the role change must roll back; company tax identity), `pos-loyalty-restaurant` (Z14), `manufacturing` (Z28); with the fixes reverted in a throw-away build each fails. Audit rows that are still written after the commit (and swallowed): everything not listed above.
   - **Sales order edit version**: `PATCH /sales/orders/:id` takes the `version` the editor loaded; an older one is a 409 ("changed by another user") and the web form sends it. The field is optional so existing API clients keep working; without it the edit is still claimed on the version read inside the request.
   - **CRM** auto-assignment touches leads only, counts a member's load from what was really assigned in the last 30 days (the stored counter never reset) and assigns conditionally.
   - **Architecture**: no module imports a module that depends on it (checked by `module-boundaries.unit.mjs`, which also lists the optional, undeclared integrations and fails on a new one). Shared helpers moved from POS to `common/module-support.ts`, so Manufacturing, Garment, Restaurant and Retail no longer import POS for them.
   - **Inventory returns**: a return needs the permission of the document it creates; the returnable quantity is checked again under a row lock (two returns at once); validating a return cannot exceed what it was created for.
   - **Inventory routes** (`routeSteps`): delivery `pick_ship` / `pick_pack_ship` and reception `two_steps` / `three_steps` create chained documents; each step is DRAFT until the previous one is done, then takes the quantity and lot that really moved and is ready when its stock is reserved; the first step reserves at creation or waits as a draft when stock is short; cancelling a step cancels the ones waiting for it; a backorder gets its own copy of the following steps.
   - **Reordering**: the forecast converts every quantity to the base unit, counts transfers into the location and draft deliveries out of it, and counts unconfirmed RFQs (running the replenishment twice no longer asks the vendor twice). **Reports**: the moves analysis keeps start and end date; lot expiry filters run in the query.
9. **Inventory reservation** (`reserveLines` in `stock-operations.service.ts`, suite `inventory-reservation.e2e.mjs`): "Reserve stock" no longer fails when stock is short. A delivery or transfer reserves what its source location can cover (on hand minus other reservations and manufacturing holds); when everything is reserved it is READY, otherwise it stays a DRAFT marked as waiting (`StockOperation.reservationRequestedAt`, `isWaiting` in the DTOs, a "Waiting" chip in the list and a banner on the form) and keeps the partial reservation. Waiting drafts reserve again by themselves, oldest request first, after a validation, a cancellation or an unreserve at the same location and product (`assignWaiting`, after the transaction; a failure there never fails the caller); chained steps that cannot reserve wait the same way. Tracked products reserve per lot (`StockReservation.lotId`): a line without a lot takes lots earliest-expiry first and is split into one line per lot, what no lot covers stays on a lot-less line without reservation, a line that has a lot reserves that lot; lot balances at validation and in FEFO subtract the lots other operations reserved. Unreserve also works on a waiting draft ("Stop waiting"); editing a waiting draft drops its partial reservation; "Assign lots (FEFO)" is refused while something is reserved. A finished manufacturing order calls `assignWaiting` for its finished location and products (post-commit), so waiting deliveries take what was produced; stock moved by other posting paths (POS refunds, subcontract resupply) does not trigger it yet. Limits: a line split per lot stays split and pinned to its lots (a later reservation can only take those lots again; it does not re-pick or merge lines).
10. **Not done from the audit**: nothing is left open from the audit list.

## Working rules for every package
- Plan section per package in this file (scope, data model, API, web, verification) before code; results after.
- Additive Prisma changes only; ask before every `db push` to the dev database `nusa_erp`.
- e2e suite per package on `nusa_erp_test`; full regression; browser QA with `tools/ui-qa/shot.mjs` at 1440/390.
