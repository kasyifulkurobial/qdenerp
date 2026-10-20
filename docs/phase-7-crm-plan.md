# Nusa ERP — Phase 7: CRM Management Architecture & Implementation Plan

## 1. Executive Overview & Repository Context
This document specifies the technical design, domain contracts, and implementation plan for **Phase 7: CRM Management (Leads, Opportunities, Sales Pipeline, and Activities)** in Nusa ERP.

### Existing Foundation (Phases 1–6.5)
Nusa ERP operates as a **Modular Monolith** built on:
- **Backend Core**: NestJS, Prisma ORM, PostgreSQL 16, `@nestjs/throttler`, `helmet`, and express cookie-parser.
- **Frontend Core**: Vue 3, Vite, Vuetify 3, Pinia, `@mdi/font`, using the **Sage & Ivory** business desktop design system.
- **Core Manifest (`@nusa-erp/core-manifest`)**: Shared TypeScript contracts for module manifests, permissions, navigation, and DTOs.
- **Layered Architecture Standards (Phase 6.5)**:
  - Controllers: HTTP routing, validation triggers, response handling.
  - Services: Business rules, domain validation, module activation assertion (`assertModuleActive`), audit logging.
  - Repositories: Encapsulation of Prisma queries, relation projections, and database transactions.
  - Frontend Components: Strict categorization into `elements`, `fragments`, `common`, `layouts`, and `features`, avoiding duplication.
  - Centralized API Client: `apps/web/src/lib/api-client.ts` with HttpOnly cookie handling and normalized `ApiError` responses.

---

## 2. Reusable Assets & Services from Prior Phases

| Asset / Service | Location | Responsibility in CRM Module |
| :--- | :--- | :--- |
| **`PrismaService`** | `apps/api/src/core/prisma/` | PostgreSQL ORM transactions and connection pooling |
| **`AuditService`** | `apps/api/src/core/audit/` | Immutable audit logging for lead conversion, stage transitions, and won/lost outcomes |
| **`AuthGuard` & `PermissionsGuard`** | `apps/api/src/core/auth/` | Session verification, tenant extraction, active company context, RBAC check |
| **`ContactsService` & `ContactsRepository`** | `apps/api/src/modules/contacts/` | Reused during Lead Conversion to link an existing Contact or create a new Contact |
| **`HttpExceptionFilter`** | `apps/api/src/common/filters/` | Standardized API error envelope with correlation ID |
| **`DataTable.vue`** | `apps/web/src/components/common/` | Reused for Leads and Opportunities list views |
| **`ConfirmDialog.vue`** | `apps/web/src/components/common/` | Reused for archive, delete, and Won/Lost confirmation modals |
| **`EmptyState.vue` & `LoadingState.vue`** | `apps/web/src/components/common/` | Consistent empty data states and skeleton shimmers |
| **`SearchField.vue` & `FilterToolbar.vue`** | `apps/web/src/components/fragments/` | Debounced text search and filter preset chips |
| **`PaginationControl.vue`** | `apps/web/src/components/fragments/` | Standardized server-side pagination bar |
| **`apiClient`** | `apps/web/src/lib/api-client.ts` | Central HTTP client with normalized error parsing |
| **`WorkspaceTabs` & `workspaceStore`** | `apps/web/src/stores/workspace.ts` | Record-specific multi-document tabs (e.g. `CRM / PT Nusa Indah Opportunity`) |

---

## 3. CRM Module Boundaries & Rules of Engagement

1. **Unified CRM Record Model**:
   Leads and Opportunities share a unified persistence entity (`CrmRecord`) with a discriminator column `recordType: 'LEAD' | 'OPPORTUNITY'`.
   - **Lead**: Early-stage business inquiry. May contain unstructured contact names/emails before a formal master Contact is created.
   - **Opportunity**: Qualified business deal. Belongs to a specific Pipeline Stage, has expected revenue and probability, and can link directly to a master `Contact`.
   - **Lead Conversion**: Transitions `recordType` from `LEAD` to `OPPORTUNITY` atomically inside a Prisma transaction, optionally creating a master `Contact` via `ContactsService` if the user confirms, and assigns the initial stage.
2. **Terminal Outcomes vs Pipeline Stages**:
   - Pipeline Stages represent active progress (*New*, *Qualified*, *Proposition*, *Negotiation*).
   - *Won* and *Lost* are stored in `status: 'WON' | 'LOST'`, maintaining the opportunity in its last reached stage while reflecting the final business outcome.
3. **No Cross-Module Database Leaks**:
   - The CRM module communicates with the Contacts module strictly through the core application service, without direct raw joins across module boundaries.
4. **Scope Constraints**:
   - Out of scope: Sales Orders, Quotations, Invoicing, Inventory allocations, WhatsApp/Email marketing bots, external calendar integrations.

---

## 4. Proposed Database Schema (Prisma)

```prisma
enum CrmRecordType {
  LEAD
  OPPORTUNITY
}

enum CrmRecordStatus {
  ACTIVE
  WON
  LOST
  ARCHIVED
}

enum CrmPriority {
  LOW
  MEDIUM
  HIGH
  URGENT
}

enum CrmActivityType {
  CALL
  EMAIL
  MEETING
  TODO
}

enum CrmActivityStatus {
  PENDING
  COMPLETED
  CANCELLED
}

model CrmStage {
  id         String   @id @default(uuid())
  tenantId   String
  companyId  String
  name       String
  sequence   Int      @default(10)
  isDefault  Boolean  @default(false)
  isActive   Boolean  @default(true)
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt

  tenant     Tenant      @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  company    Company     @relation(fields: [companyId], references: [id], onDelete: Cascade)
  records    CrmRecord[]

  @@unique([companyId, name])
  @@index([tenantId, companyId, isActive])
  @@index([companyId, sequence])
  @@map("mod_crm_stages")
}

model CrmRecord {
  id                  String          @id @default(uuid())
  tenantId            String
  companyId           String
  recordType          CrmRecordType   @default(LEAD)
  title               String
  contactId           String?
  contactName         String?
  email               String?
  phone               String?
  description         String?
  source              String?
  stageId             String?
  ownerId             String?
  expectedRevenue     Decimal         @default(0.00) @db.Decimal(15, 2)
  probability         Int             @default(0)
  expectedClosingDate DateTime?
  priority            CrmPriority     @default(MEDIUM)
  status              CrmRecordStatus @default(ACTIVE)
  lostReason          String?
  convertedAt         DateTime?
  version             Int             @default(1)
  createdById         String?
  updatedById         String?
  createdAt           DateTime        @default(now())
  updatedAt           DateTime        @updatedAt

  tenant     Tenant        @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  company    Company       @relation(fields: [companyId], references: [id], onDelete: Cascade)
  contact    Contact?      @relation(fields: [contactId], references: [id], onDelete: SetNull)
  stage      CrmStage?     @relation(fields: [stageId], references: [id], onDelete: SetNull)
  owner      User?         @relation("CrmRecordOwner", fields: [ownerId], references: [id], onDelete: SetNull)
  activities CrmActivity[]

  @@index([tenantId, companyId, recordType, status])
  @@index([tenantId, companyId, stageId])
  @@index([tenantId, companyId, ownerId])
  @@index([contactId])
  @@index([title])
  @@map("mod_crm_records")
}

model CrmActivity {
  id           String            @id @default(uuid())
  tenantId     String
  companyId    String
  crmRecordId  String
  type         CrmActivityType   @default(CALL)
  title        String
  description  String?
  assignedToId String?
  dueAt        DateTime
  completedAt  DateTime?
  status       CrmActivityStatus @default(PENDING)
  createdById  String?
  createdAt    DateTime          @default(now())
  updatedAt    DateTime          @updatedAt

  tenant     Tenant    @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  company    Company   @relation(fields: [companyId], references: [id], onDelete: Cascade)
  crmRecord  CrmRecord @relation(fields: [crmRecordId], references: [id], onDelete: Cascade)
  assignedTo User?     @relation("CrmActivityAssignee", fields: [assignedToId], references: [id], onDelete: SetNull)

  @@index([tenantId, companyId, status, dueAt])
  @@index([crmRecordId])
  @@index([assignedToId])
  @@map("mod_crm_activities")
}
```

---

## 5. Module Manifest & Permissions

### Module Manifest Metadata
- **Module ID**: `crm`
- **Name**: `CRM`
- **Edition**: `community`
- **Dependencies**: `['contacts']`
- **Category**: `sales`
- **Sequence**: `20`
- **Icon**: `mdi-account-multiple-outline`

### RBAC Permissions
- `crm.read`: View CRM dashboard, leads, opportunities, pipeline, and activities.
- `crm.create`: Create leads and opportunities.
- `crm.update`: Edit leads, opportunities, and activities.
- `crm.archive`: Archive and restore leads or opportunities.
- `crm.manage`: Mark Won/Lost, reopen deals, convert leads, and manage owners.
- `crm.stages.manage`: Configure pipeline stages (create, update, sequence, delete).
- `crm.activities.manage`: Create, edit, complete, and cancel CRM activities.
- `crm.reports.read`: View aggregated CRM metrics and funnel performance.

---

## 6. REST API Endpoints Specification

### CRM Records (Leads & Opportunities)
- `GET /api/v1/crm/leads`: Paginated list of leads with search, source, owner, and status filtering.
- `POST /api/v1/crm/leads`: Create a new lead.
- `GET /api/v1/crm/leads/:id`: Get lead details with activity history.
- `PATCH /api/v1/crm/leads/:id`: Update lead.
- `POST /api/v1/crm/leads/:id/convert`: Convert lead to opportunity (links/creates Contact).
- `POST /api/v1/crm/leads/:id/archive`: Archive lead.
- `POST /api/v1/crm/leads/:id/restore`: Restore lead.

- `GET /api/v1/crm/opportunities`: Paginated list of opportunities with stage and revenue filtering.
- `POST /api/v1/crm/opportunities`: Direct creation of qualified opportunity.
- `GET /api/v1/crm/opportunities/:id`: Opportunity detail with stage progression and activities.
- `PATCH /api/v1/crm/opportunities/:id`: Update opportunity (revenue, probability, closing date).
- `POST /api/v1/crm/opportunities/:id/stage`: Move opportunity stage with optimistic lock validation.
- `POST /api/v1/crm/opportunities/:id/won`: Mark opportunity Won.
- `POST /api/v1/crm/opportunities/:id/lost`: Mark opportunity Lost with reason.
- `POST /api/v1/crm/opportunities/:id/reopen`: Reopen terminal Won/Lost opportunity to active stage.
- `POST /api/v1/crm/opportunities/:id/archive`: Archive opportunity.
- `POST /api/v1/crm/opportunities/:id/restore`: Restore opportunity.
- `GET /api/v1/crm/pipeline`: Kanban board state returning ordered stages, card summaries, and column totals.

### Activities
- `GET /api/v1/crm/activities`: Query activities with date range, status, and overdue filter.
- `POST /api/v1/crm/activities`: Schedule a new activity.
- `PATCH /api/v1/crm/activities/:id`: Update activity details.
- `POST /api/v1/crm/activities/:id/complete`: Mark activity completed.
- `POST /api/v1/crm/activities/:id/cancel`: Cancel activity.

### Stages Configuration
- `GET /api/v1/crm/stages`: List configured stages sorted by sequence.
- `POST /api/v1/crm/stages`: Create pipeline stage.
- `PATCH /api/v1/crm/stages/:id`: Update stage name, sequence, or default status.
- `DELETE /api/v1/crm/stages/:id`: Delete stage (rejects if active opportunities exist).

### Reporting Dashboard
- `GET /api/v1/crm/dashboard`: Server-aggregated metrics for active leads, active opportunities, stage funnel distribution, total pipeline value, won/lost counts, and overdue activities count.

---

## 7. Frontend Page Architecture

```
apps/web/src/
  features/crm/
    api/
      crm.service.ts              # API calls via apiClient
    composables/
      useCrm.ts                   # Reactive domain composable
    components/
      LeadFormModal.vue           # Lead create/edit modal
      OpportunityFormModal.vue    # Opportunity create/edit modal
      ConvertLeadModal.vue        # Step modal: select/create Contact + assign stage
      ActivityFormModal.vue       # Schedule activity modal
      OpportunityKanbanCard.vue   # Draggable card with revenue & owner
  views/crm/
    CrmOverviewView.vue           # Summary metrics, recent deals, overdue tasks
    LeadsListView.vue             # Reusable DataTable with SearchField & FilterToolbar
    OpportunitiesListView.vue     # Reusable DataTable with stage badges & IDR prices
    PipelineKanbanView.vue        # Drag-and-drop & keyboard accessible Kanban board
    ActivitiesListView.vue        # Follow-up schedule table with status toggles
    CrmRecordDetailView.vue       # Deep document editor integrated with Workspace Tabs
    PipelineStagesView.vue        # Drag/reorder pipeline stages configuration
```

---

## 8. Implementation Steps

1. **Step 1**: Write planning document (`docs/phase-7-crm-plan.md`) [CURRENT STEP].
2. **Step 2**: Add `CrmRecord`, `CrmStage`, and `CrmActivity` models to Prisma schema and synchronize via `prisma db push`.
3. **Step 3**: Define TypeScript contracts in `@nusa-erp/core-manifest` (DTOs, enums, interfaces).
4. **Step 4**: Update CRM manifest in `apps/api/src/core/modules/manifests/crm.manifest.ts` and register permissions in `bootstrap.service.ts`.
5. **Step 5**: Implement backend layers in `apps/api/src/modules/crm/`:
   - `crm.repository.ts`: Encapsulated database operations.
   - `crm.service.ts`: Business logic, stage checks, transactional lead conversion, audit logging.
   - `crm.controller.ts`: Routing, DTO validation, and response serialization.
   - `crm.module.ts`: NestJS module registration in `app.module.ts`.
6. **Step 6**: Seed development tenant with initial stages (New, Qualified, Proposition, Negotiation) and sample Indonesian business leads/opportunities.
7. **Step 7**: Build frontend API service, Pinia store, and views using shared components (`DataTable`, `ConfirmDialog`, `FilterToolbar`, `SearchField`).
8. **Step 8**: Wire up Vue Router and dynamic Workspace Tabs (`workspaceStore.openTab`).
9. **Step 9**: Create automated E2E test suite in `apps/api/test/crm.e2e.mjs` verifying all required business scenarios.
10. **Step 10**: Execute typecheck, test suites, monorepo build, and browser verification.

---

## 9. Potential Integration Risks & Mitigation

1. **Duplicate Contact Creation During Lead Conversion**:
   - *Risk*: Converting a lead might inadvertently create redundant master contacts.
   - *Mitigation*: The conversion dialog allows searching and linking existing contacts by email/phone or explicit user opt-in before creating a new Contact.
2. **Kanban Stage Drag-and-Drop Race Conditions**:
   - *Risk*: Multiple users moving the same deal concurrently could overwrite stage states.
   - *Mitigation*: Include `version` field for optimistic concurrency checks and return explicit conflict errors with rollback.
3. **Performance of Unbounded Kanban Cards**:
   - *Risk*: Loading hundreds of deals simultaneously in the Kanban view would degrade DOM performance.
   - *Mitigation*: Limit initial card loading per stage with server-derived counts and totals, and provide a load-more mechanism.
