import { createRouter, createWebHistory, type RouteLocationNormalized } from 'vue-router';
import WorkspaceHome from '@/views/WorkspaceHome.vue';
import LoginView from '@/views/auth/LoginView.vue';
import UserManagementView from '@/views/admin/UserManagementView.vue';
import CompanyManagementView from '@/views/admin/CompanyManagementView.vue';
import AppsCatalogView from '@/views/admin/AppsCatalogView.vue';
import SalesOverviewView from '@/views/sales/SalesOverviewView.vue';
import QuotationsListView from '@/views/sales/QuotationsListView.vue';
import SalesOrdersListView from '@/views/sales/SalesOrdersListView.vue';
import SalesOrderDetailView from '@/views/sales/SalesOrderDetailView.vue';
import SalesOrderFormView from '@/views/sales/SalesOrderFormView.vue';
import SalesReportsView from '@/views/sales/SalesReportsView.vue';
import SalesCustomersListView from '@/views/sales/SalesCustomersListView.vue';
import DiscountLoyaltyListView from '@/views/sales/DiscountLoyaltyListView.vue';
import OrdersToInvoiceView from '@/views/sales/OrdersToInvoiceView.vue';
import QuotationTemplatesListView from '@/views/sales/QuotationTemplatesListView.vue';
import QuotationTemplateFormView from '@/views/sales/QuotationTemplateFormView.vue';
import CrmOverviewView from '@/views/crm/CrmOverviewView.vue';
import ForecastView from '@/views/crm/reporting/ForecastView.vue';
import PipelineAnalysisView from '@/views/crm/reporting/PipelineAnalysisView.vue';
import LeadAnalysisView from '@/views/crm/reporting/LeadAnalysisView.vue';
import ActivityAnalysisView from '@/views/crm/reporting/ActivityAnalysisView.vue';
import CrmQuotationsView from '@/views/crm/CrmQuotationsView.vue';
import CrmCustomersView from '@/views/crm/CrmCustomersView.vue';
import LeadsListView from '@/views/crm/LeadsListView.vue';
import OpportunitiesListView from '@/views/crm/OpportunitiesListView.vue';
import PipelineKanbanView from '@/views/crm/PipelineKanbanView.vue';
import UserFormView from '@/views/admin/UserFormView.vue';
import CompanyFormView from '@/views/admin/CompanyFormView.vue';
import ProductCategoryFormView from '@/views/products/ProductCategoryFormView.vue';
import UomFormView from '@/views/products/UomFormView.vue';
import PipelineStageFormView from '@/views/crm/PipelineStageFormView.vue';
import ActivityFormView from '@/views/crm/ActivityFormView.vue';
import ActivitiesListView from '@/views/crm/ActivitiesListView.vue';
import MyActivitiesView from '@/views/activities/MyActivitiesView.vue';
import ActivityTypesView from '@/views/activities/ActivityTypesView.vue';
import CrmRecordDetailView from '@/views/crm/CrmRecordDetailView.vue';
import PipelineStagesView from '@/views/crm/PipelineStagesView.vue';
import ContactsListView from '@/views/contacts/ContactsListView.vue';
import ContactDetailView from '@/views/contacts/ContactDetailView.vue';
import ProductsListView from '@/views/products/ProductsListView.vue';
import ProductDetailView from '@/views/products/ProductDetailView.vue';
import ProductCategoriesView from '@/views/products/ProductCategoriesView.vue';
import UomListView from '@/views/products/UomListView.vue';
import ContactFormView from '@/views/contacts/ContactFormView.vue';
import ProductFormView from '@/views/products/ProductFormView.vue';
import CrmRecordFormView from '@/views/crm/CrmRecordFormView.vue';
import CrmRecurringPlansView from '@/views/crm/CrmRecurringPlansView.vue';
import CrmActivityPlansView from '@/views/crm/CrmActivityPlansView.vue';
import CrmActivityPlanFormView from '@/views/crm/CrmActivityPlanFormView.vue';
import CrmSettingsView from '@/views/crm/CrmSettingsView.vue';
import PurchaseOverviewView from '@/views/purchase/PurchaseOverviewView.vue';
import PurchaseOrdersListView from '@/views/purchase/PurchaseOrdersListView.vue';
import PurchaseOrderDetailView from '@/views/purchase/PurchaseOrderDetailView.vue';
import PurchaseOrderFormView from '@/views/purchase/PurchaseOrderFormView.vue';
import VendorPriceFormView from '@/views/purchase/VendorPriceFormView.vue';
import VendorPriceListsView from '@/views/purchase/VendorPriceListsView.vue';
import PurchasePriceComparisonView from '@/views/purchase/PurchasePriceComparisonView.vue';
import PurchaseSettingsView from '@/views/purchase/PurchaseSettingsView.vue';
import PurchaseVendorsListView from '@/views/purchase/PurchaseVendorsListView.vue';
import PurchaseReportsView from '@/views/purchase/PurchaseReportsView.vue';
import AnalyticsOverviewView from '@/views/analytics/AnalyticsOverviewView.vue';
import AnalyticsForecastView from '@/views/analytics/AnalyticsForecastView.vue';
import LicenseView from '@/views/admin/license/LicenseView.vue';
import LicenseActivationView from '@/views/admin/license/LicenseActivationView.vue';
import LicenseRequiredView from '@/views/admin/license/LicenseRequiredView.vue';
import SystemHealthView from '@/views/SystemHealthView.vue';
import InventoryOverviewView from '@/views/inventory/InventoryOverviewView.vue';
import StockOperationsListView from '@/views/inventory/StockOperationsListView.vue';
import StockOperationDetailView from '@/views/inventory/StockOperationDetailView.vue';
import StockOperationFormView from '@/views/inventory/StockOperationFormView.vue';
import WarehousesListView from '@/views/inventory/WarehousesListView.vue';
import WarehouseFormView from '@/views/inventory/WarehouseFormView.vue';
import WarehouseDetailView from '@/views/inventory/WarehouseDetailView.vue';
import LocationsListView from '@/views/inventory/LocationsListView.vue';
import LocationFormView from '@/views/inventory/LocationFormView.vue';
import OperationTypesListView from '@/views/inventory/OperationTypesListView.vue';
import PutawayRulesListView from '@/views/inventory/PutawayRulesListView.vue';
import PutawayRuleFormView from '@/views/inventory/PutawayRuleFormView.vue';
import StorageCategoriesListView from '@/views/inventory/StorageCategoriesListView.vue';
import StorageCategoryFormView from '@/views/inventory/StorageCategoryFormView.vue';
import StockRevaluationFormView from '@/views/inventory/StockRevaluationFormView.vue';
import OperationTypeFormView from '@/views/inventory/OperationTypeFormView.vue';
import StockMovementsView from '@/views/inventory/StockMovementsView.vue';
import StockReportView from '@/views/inventory/StockReportView.vue';
import InventoryValuationView from '@/views/inventory/InventoryValuationView.vue';
import InventoryLotsView from '@/views/inventory/InventoryLotsView.vue';
import LotDetailView from '@/views/inventory/LotDetailView.vue';
import ReorderingRulesListView from '@/views/inventory/ReorderingRulesListView.vue';
import ReplenishmentView from '@/views/inventory/ReplenishmentView.vue';
import ScrapOrdersListView from '@/views/inventory/ScrapOrdersListView.vue';
import LandedCostsListView from '@/views/inventory/LandedCostsListView.vue';
import LandedCostFormView from '@/views/inventory/LandedCostFormView.vue';
import InventoryReportsView from '@/views/inventory/InventoryReportsView.vue';
import InvoicingOverviewView from '@/views/invoicing/InvoicingOverviewView.vue';
import InvoicesListView from '@/views/invoicing/InvoicesListView.vue';
import InvoiceDetailView from '@/views/invoicing/InvoiceDetailView.vue';
import InvoiceFormView from '@/views/invoicing/InvoiceFormView.vue';
import PaymentsListView from '@/views/invoicing/PaymentsListView.vue';
import PaymentDetailView from '@/views/invoicing/PaymentDetailView.vue';
import PaymentFormView from '@/views/invoicing/PaymentFormView.vue';
import InvoicingReportingView from '@/views/invoicing/InvoicingReportingView.vue';
import TaxCodeFormView from '@/views/invoicing/TaxCodeFormView.vue';
import InvoicingConfigurationView from '@/views/invoicing/InvoicingConfigurationView.vue';
import EfakturView from '@/views/invoicing/EfakturView.vue';
import WithholdingCertificatesView from '@/views/invoicing/WithholdingCertificatesView.vue';
import WithholdingTaxCodeFormView from '@/views/invoicing/WithholdingTaxCodeFormView.vue';
import AccountingOverviewView from '@/views/accounting/AccountingOverviewView.vue';
import AccountsListView from '@/views/accounting/AccountsListView.vue';
import AccountFormView from '@/views/accounting/AccountFormView.vue';
import ReconcileModelFormView from '@/views/accounting/ReconcileModelFormView.vue';
import AccountDetailView from '@/views/accounting/AccountDetailView.vue';
import EntriesListView from '@/views/accounting/EntriesListView.vue';
import EntryFormView from '@/views/accounting/EntryFormView.vue';
import EntryDetailView from '@/views/accounting/EntryDetailView.vue';
import GeneralLedgerView from '@/views/accounting/GeneralLedgerView.vue';
import FinancialReportsView from '@/views/accounting/FinancialReportsView.vue';
import BankStatementsView from '@/views/accounting/BankStatementsView.vue';
import ReconciliationView from '@/views/accounting/ReconciliationView.vue';
import BillMatchingView from '@/views/accounting/BillMatchingView.vue';
import PeriodsView from '@/views/accounting/PeriodsView.vue';
import AccountingConfigurationView from '@/views/accounting/AccountingConfigurationView.vue';
import AnalyticAccountsView from '@/views/accounting/AnalyticAccountsView.vue';
import AnalyticAccountFormView from '@/views/accounting/AnalyticAccountFormView.vue';
import AnalyticReportView from '@/views/accounting/AnalyticReportView.vue';
import FollowUpsView from '@/views/accounting/FollowUpsView.vue';
import PosOverviewView from '@/views/pos/PosOverviewView.vue';
import PosRegisterLauncherView from '@/views/pos/PosRegisterLauncherView.vue';
import PosRegisterView from '@/views/pos/PosRegisterView.vue';
import PosOrdersListView from '@/views/pos/PosOrdersListView.vue';
import PosOrderDetailView from '@/views/pos/PosOrderDetailView.vue';
import PosRefundFormView from '@/views/pos/PosRefundFormView.vue';
import PosSessionsListView from '@/views/pos/PosSessionsListView.vue';
import PosSessionDetailView from '@/views/pos/PosSessionDetailView.vue';
import PosPaymentsView from '@/views/pos/PosPaymentsView.vue';
import PosReportingView from '@/views/pos/PosReportingView.vue';
import PosConfigurationView from '@/views/pos/PosConfigurationView.vue';
import PosLoyaltyView from '@/views/pos/PosLoyaltyView.vue';
import PosLoyaltyFormView from '@/views/pos/PosLoyaltyFormView.vue';
import PosRegisterFormView from '@/views/pos/PosRegisterFormView.vue';
import ProductAttributesView from '@/views/products/variants/ProductAttributesView.vue';
import ProductTemplatesView from '@/views/products/variants/ProductTemplatesView.vue';
import ProductTemplateFormView from '@/views/products/variants/ProductTemplateFormView.vue';
import ProductTemplateDetailView from '@/views/products/variants/ProductTemplateDetailView.vue';
import RetailCatalogView from '@/views/retail/RetailCatalogView.vue';
import PriceListsView from '@/views/retail/PriceListsView.vue';
import PriceListFormView from '@/views/retail/PriceListFormView.vue';
import ManufacturingOrdersView from '@/views/manufacturing/ManufacturingOrdersView.vue';
import ManufacturingOrderView from '@/views/manufacturing/ManufacturingOrderView.vue';
import BomsListView from '@/views/manufacturing/BomsListView.vue';
import BomFormView from '@/views/manufacturing/BomFormView.vue';
import WorkCentersView from '@/views/manufacturing/WorkCentersView.vue';
import SubcontractingView from '@/views/manufacturing/SubcontractingView.vue';
import WorkCenterFormView from '@/views/manufacturing/WorkCenterFormView.vue';
import RestaurantFloorView from '@/views/restaurant/RestaurantFloorView.vue';
import RestaurantOrdersView from '@/views/restaurant/RestaurantOrdersView.vue';
import RestaurantOrderView from '@/views/restaurant/RestaurantOrderView.vue';
import KitchenBoardView from '@/views/restaurant/KitchenBoardView.vue';
import RestaurantConfigView from '@/views/restaurant/RestaurantConfigView.vue';
import RestaurantTableFormView from '@/views/restaurant/RestaurantTableFormView.vue';
import GarmentModelsView from '@/views/garment/GarmentModelsView.vue';
import GarmentModelFormView from '@/views/garment/GarmentModelFormView.vue';
import GarmentModelDetailView from '@/views/garment/GarmentModelDetailView.vue';
import GarmentWorkOrdersView from '@/views/garment/GarmentWorkOrdersView.vue';
import GarmentWorkOrderFormView from '@/views/garment/GarmentWorkOrderFormView.vue';
import GarmentWorkOrderDetailView from '@/views/garment/GarmentWorkOrderDetailView.vue';
import ProjectsListView from '@/views/projects/ProjectsListView.vue';
import ProjectFormView from '@/views/projects/ProjectFormView.vue';
import ProjectDetailView from '@/views/projects/ProjectDetailView.vue';
import ProjectTaskFormView from '@/views/projects/ProjectTaskFormView.vue';
import MyTasksView from '@/views/projects/MyTasksView.vue';
import TimesheetsView from '@/views/projects/TimesheetsView.vue';
import TimeEntryFormView from '@/views/projects/TimeEntryFormView.vue';
import PaymentTermsListView from '@/views/invoicing/PaymentTermsListView.vue';
import PaymentTermFormView from '@/views/invoicing/PaymentTermFormView.vue';
import SalesTeamsListView from '@/views/commercial/SalesTeamsListView.vue';
import SalesTeamFormView from '@/views/commercial/SalesTeamFormView.vue';
import TagsListView from '@/views/commercial/TagsListView.vue';
import CrmLostReasonsView from '@/views/commercial/CrmLostReasonsView.vue';
import UtmConfigView from '@/views/commercial/UtmConfigView.vue';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { useLicenseStore } from '@/stores/license';

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: LoginView,
      meta: { layout: 'auth', public: true },
    },
    {
      path: '/',
      name: 'workspace-home',
      component: WorkspaceHome,
    },
    {
      path: '/admin/apps',
      name: 'admin-apps',
      component: AppsCatalogView,
      meta: { permission: 'modules.read' },
    },
    {
      path: '/admin/users',
      name: 'admin-users',
      component: UserManagementView,
      meta: { permission: 'users.read' },
    },
    {
      path: '/admin/users/new',
      name: 'admin-user-new',
      component: UserFormView,
      meta: { permission: 'users.manage', tab: { viewId: 'user-new', title: 'New User', icon: 'mdi-account-plus-outline' } },
    },
    {
      path: '/admin/companies',
      name: 'admin-companies',
      component: CompanyManagementView,
      meta: { permission: 'companies.read' },
    },
    {
      path: '/admin/companies/new',
      name: 'admin-company-new',
      component: CompanyFormView,
      meta: { permission: 'companies.manage', tab: { viewId: 'company-new', title: 'New Company', icon: 'mdi-domain-plus' } },
    },
    {
      path: '/admin/companies/:id/edit',
      name: 'admin-company-edit',
      component: CompanyFormView,
      meta: { permission: 'companies.manage', tab: { viewId: 'company-edit', title: 'Edit Company', icon: 'mdi-pencil-outline' } },
    },
    // Licensing (Phase 15): workspace settings, deployment-wide
    {
      path: '/admin/license',
      name: 'admin-license',
      component: LicenseView,
      meta: { permission: 'licensing.read', tab: { viewId: 'license', title: 'License', icon: 'mdi-license' } },
    },
    {
      path: '/admin/license/activate',
      name: 'admin-license-activate',
      component: LicenseActivationView,
      meta: { permission: 'licensing.manage', tab: { viewId: 'license-activate', title: 'License Activation', icon: 'mdi-key-outline' } },
    },
    {
      path: '/license-required',
      name: 'license-required',
      component: LicenseRequiredView,
      meta: { tab: { viewId: 'license-required', title: 'License Required', icon: 'mdi-lock-outline' } },
    },
    // Contacts Module Routes
    {
      path: '/contacts',
      name: 'contacts-list',
      component: ContactsListView,
      meta: { moduleId: 'contacts', permission: 'contacts.read' },
    },
    {
      path: '/contacts/overview',
      redirect: '/contacts',
    },
    {
      path: '/contacts/new',
      name: 'contacts-new',
      component: ContactFormView,
      meta: { moduleId: 'contacts', permission: 'contacts.create' },
    },
    {
      path: '/contacts/:id/edit',
      name: 'contacts-edit',
      component: ContactFormView,
      meta: { moduleId: 'contacts', permission: 'contacts.update' },
    },
    {
      path: '/contacts/:id',
      name: 'contacts-detail',
      component: ContactDetailView,
      meta: { moduleId: 'contacts', permission: 'contacts.read' },
    },
    {
      path: '/contacts/tags',
      name: 'contacts-tags',
      component: TagsListView,
      meta: { moduleId: 'contacts', permission: 'contacts.create', tab: { viewId: 'contacts-tags', title: 'Contact Tags', icon: 'mdi-tag-multiple-outline' } },
    },
    // Products Module Routes
    {
      path: '/products',
      name: 'products-list',
      component: ProductsListView,
      meta: { moduleId: 'products', permission: 'products.read' },
    },
    {
      path: '/products/categories',
      name: 'products-categories',
      component: ProductCategoriesView,
      meta: { moduleId: 'products', permission: 'products.categories.manage' },
    },
    {
      path: '/products/categories/new',
      name: 'products-category-new',
      component: ProductCategoryFormView,
      meta: { moduleId: 'products', permission: 'products.categories.manage', tab: { viewId: 'category-new', title: 'New Category', icon: 'mdi-shape-plus-outline' } },
    },
    {
      path: '/products/categories/:id/edit',
      name: 'products-category-edit',
      component: ProductCategoryFormView,
      meta: { moduleId: 'products', permission: 'products.categories.manage', tab: { viewId: 'category-edit', title: 'Edit Category', icon: 'mdi-pencil-outline' } },
    },
    {
      path: '/products/uom',
      name: 'products-uom',
      component: UomListView,
      meta: { moduleId: 'products', permission: 'products.uom.manage' },
    },
    {
      path: '/products/uom/new',
      name: 'products-uom-new',
      component: UomFormView,
      meta: { moduleId: 'products', permission: 'products.uom.manage', tab: { viewId: 'uom-new', title: 'New Unit', icon: 'mdi-ruler-square' } },
    },
    {
      path: '/products/uom/:id/edit',
      name: 'products-uom-edit',
      component: UomFormView,
      meta: { moduleId: 'products', permission: 'products.uom.manage', tab: { viewId: 'uom-edit', title: 'Edit Unit', icon: 'mdi-pencil-outline' } },
    },
    {
      path: '/products/new',
      name: 'products-new',
      component: ProductFormView,
      meta: { moduleId: 'products', permission: 'products.create' },
    },
    {
      path: '/products/:id/edit',
      name: 'products-edit',
      component: ProductFormView,
      meta: { moduleId: 'products', permission: 'products.update' },
    },
    {
      path: '/products/:id',
      name: 'products-detail',
      component: ProductDetailView,
      meta: { moduleId: 'products', permission: 'products.read' },
    },
    // Sales Module Routes
    {
      path: '/sales/overview',
      name: 'sales-overview',
      component: SalesOverviewView,
      meta: { moduleId: 'sales', permission: 'sales.read' },
    },
    {
      path: '/sales/quotations',
      name: 'sales-quotations',
      component: QuotationsListView,
      meta: { moduleId: 'sales', permission: 'sales.read' },
    },
    {
      path: '/sales/quotations/new',
      name: 'sales-quotation-new',
      component: SalesOrderFormView,
      meta: { moduleId: 'sales', permission: 'sales.create' },
    },
    {
      path: '/sales/subscriptions',
      name: 'sales-subscriptions',
      component: () => import('@/views/sales/subscriptions/SubscriptionsListView.vue'),
      meta: { moduleId: 'sales', permission: 'sales.read', tab: { viewId: 'sales-subscriptions', title: 'Subscriptions', icon: 'mdi-autorenew' } },
    },
    {
      path: '/sales/subscription-plans',
      name: 'sales-subscription-plans',
      component: () => import('@/views/sales/subscriptions/SubscriptionPlansView.vue'),
      meta: { moduleId: 'sales', permission: 'sales.manage', tab: { viewId: 'sales-subscription-plans', title: 'Subscription Plans', icon: 'mdi-calendar-sync-outline' } },
    },
    {
      path: '/sales/subscription-close-reasons',
      name: 'sales-subscription-close-reasons',
      component: () => import('@/views/sales/subscriptions/SubscriptionCloseReasonsView.vue'),
      meta: { moduleId: 'sales', permission: 'sales.manage', tab: { viewId: 'sales-subscription-close-reasons', title: 'Close Reasons', icon: 'mdi-close-octagon-outline' } },
    },
    {
      path: '/sales/orders',
      name: 'sales-orders',
      component: SalesOrdersListView,
      meta: { moduleId: 'sales', permission: 'sales.read' },
    },
    {
      path: '/sales/orders/:id',
      name: 'sales-order-detail',
      component: SalesOrderDetailView,
      meta: { moduleId: 'sales', permission: 'sales.read' },
    },
    {
      path: '/sales/orders/:id/edit',
      name: 'sales-order-edit',
      component: SalesOrderFormView,
      meta: { moduleId: 'sales', permission: 'sales.update' },
    },
    {
      path: '/sales/to-invoice',
      redirect: '/sales/orders/to-invoice',
    },
    {
      path: '/sales/orders/to-invoice',
      name: 'sales-orders-to-invoice',
      component: OrdersToInvoiceView,
      meta: { moduleId: 'sales', permission: 'sales.read', tab: { viewId: 'sales-to-invoice', title: 'Orders to Invoice', icon: 'mdi-receipt-text-outline' } },
    },
    {
      path: '/sales/orders/upsell',
      name: 'sales-orders-upsell',
      component: OrdersToInvoiceView,
      meta: { moduleId: 'sales', permission: 'sales.read', tab: { viewId: 'sales-orders-upsell', title: 'Orders to Upsell', icon: 'mdi-trending-up' } },
    },
    {
      path: '/sales/quotation-templates',
      name: 'sales-quotation-templates',
      component: QuotationTemplatesListView,
      meta: { moduleId: 'sales', permission: 'sales.read', tab: { viewId: 'sales-quotation-templates', title: 'Quotation Templates', icon: 'mdi-file-table-box-outline' } },
    },
    {
      path: '/sales/quotation-templates/new',
      name: 'sales-quotation-template-new',
      component: QuotationTemplateFormView,
      meta: { moduleId: 'sales', permission: 'sales.manage', tab: { viewId: 'quotation-template-new', title: 'New Quotation Template', icon: 'mdi-file-table-box-outline' } },
    },
    {
      path: '/sales/quotation-templates/:id',
      name: 'sales-quotation-template-detail',
      component: QuotationTemplateFormView,
      meta: { moduleId: 'sales', permission: 'sales.read', tab: { viewId: 'quotation-template-detail', title: 'Quotation Template', icon: 'mdi-file-table-box-outline' } },
    },
    {
      path: '/sales/quotation-templates/:id/edit',
      name: 'sales-quotation-template-edit',
      component: QuotationTemplateFormView,
      meta: { moduleId: 'sales', permission: 'sales.manage', tab: { viewId: 'quotation-template-edit', title: 'Edit Quotation Template', icon: 'mdi-file-table-box-outline' } },
    },
    {
      path: '/sales/customers',
      name: 'sales-customers',
      component: SalesCustomersListView,
      meta: { moduleId: 'sales', permission: 'sales.read', tab: { viewId: 'sales-customers', title: 'Customers', icon: 'mdi-account-box-multiple-outline' } },
    },
    {
      path: '/sales/discount-loyalty',
      name: 'sales-discount-loyalty',
      component: DiscountLoyaltyListView,
      meta: { moduleId: 'sales', permission: 'sales.read', tab: { viewId: 'sales-discount-loyalty', title: 'Discount & Loyalty', icon: 'mdi-ticket-percent-outline' } },
    },
    {
      path: '/sales/reports',
      redirect: '/sales/reports/sales',
    },
    {
      path: '/sales/reports/sales',
      name: 'sales-reports-sales',
      component: SalesReportsView,
      meta: { moduleId: 'sales', permission: 'sales.reports.read', tab: { viewId: 'sales-report-sales', title: 'Sales Analysis', icon: 'mdi-chart-line' } },
    },
    {
      path: '/sales/reports/salespersons',
      name: 'sales-reports-salespersons',
      component: SalesReportsView,
      meta: { moduleId: 'sales', permission: 'sales.reports.read', tab: { viewId: 'sales-report-salespersons', title: 'Sales Analysis By Salespersons', icon: 'mdi-account-tie' } },
    },
    {
      path: '/sales/reports/products',
      name: 'sales-reports-products',
      component: SalesReportsView,
      meta: { moduleId: 'sales', permission: 'sales.reports.read', tab: { viewId: 'sales-report-products', title: 'Sales Analysis By Products', icon: 'mdi-package-variant' } },
    },
    {
      path: '/sales/reports/customers',
      name: 'sales-reports-customers',
      component: SalesReportsView,
      meta: { moduleId: 'sales', permission: 'sales.reports.read', tab: { viewId: 'sales-report-customers', title: 'Sales Analysis By Customers', icon: 'mdi-account-group' } },
    },
    {
      path: '/sales/teams',
      name: 'sales-teams',
      component: SalesTeamsListView,
      meta: { moduleId: 'sales', permission: 'sales.read', tab: { viewId: 'sales-teams', title: 'Sales Teams', icon: 'mdi-account-group-outline' } },
    },
    {
      path: '/sales/teams/new',
      name: 'sales-team-new',
      component: SalesTeamFormView,
      meta: { moduleId: 'sales', permission: 'sales.manage', tab: { viewId: 'sales-team-new', title: 'New Sales Team', icon: 'mdi-account-multiple-plus-outline' } },
    },
    {
      path: '/sales/teams/:id/edit',
      name: 'sales-team-edit',
      component: SalesTeamFormView,
      meta: { moduleId: 'sales', permission: 'sales.manage', tab: { viewId: 'sales-team-edit', title: 'Edit Sales Team', icon: 'mdi-pencil-outline' } },
    },
    {
      path: '/sales/teams/:id',
      name: 'sales-team-detail',
      component: SalesTeamFormView,
      meta: { moduleId: 'sales', permission: 'sales.read', tab: { viewId: 'sales-team-detail', title: 'Sales Team', icon: 'mdi-account-group-outline' } },
    },
    {
      path: '/sales/tags',
      name: 'sales-tags',
      component: TagsListView,
      meta: { moduleId: 'sales', permission: 'sales.manage', tab: { viewId: 'sales-tags', title: 'Tags', icon: 'mdi-tag-multiple-outline' } },
    },
    {
      path: '/sales/activity-types',
      name: 'sales-activity-types',
      component: ActivityTypesView,
      meta: { moduleId: 'sales', permission: 'sales.manage', tab: { viewId: 'sales-activity-types', title: 'Activity Types', icon: 'mdi-format-list-checks' } },
    },
    // Inventory Module Routes (Phase 10). `meta.tab` drives the generic workspace-tab branch in afterEach.
    { path: '/inventory', redirect: '/inventory/overview' },
    { path: '/inventory/stock', redirect: '/inventory/products' },
    {
      path: '/inventory/overview',
      name: 'inventory-overview',
      component: InventoryOverviewView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'overview', title: 'Overview', icon: 'mdi-view-dashboard-outline' } },
    },
    {
      path: '/inventory/operations',
      name: 'inventory-operations',
      component: StockOperationsListView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'operations', title: 'Operations', icon: 'mdi-swap-horizontal' } },
    },
    {
      path: '/inventory/receipts',
      name: 'inventory-receipts',
      component: StockOperationsListView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', operationType: 'RECEIPT', tab: { viewId: 'receipts', title: 'Receipts', icon: 'mdi-tray-arrow-down' } },
    },
    {
      path: '/inventory/deliveries',
      name: 'inventory-deliveries',
      component: StockOperationsListView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', operationType: 'DELIVERY', tab: { viewId: 'deliveries', title: 'Deliveries', icon: 'mdi-truck-delivery-outline' } },
    },
    {
      path: '/inventory/transfers',
      name: 'inventory-transfers',
      component: StockOperationsListView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', operationType: 'INTERNAL_TRANSFER', tab: { viewId: 'transfers', title: 'Internal Transfers', icon: 'mdi-transfer' } },
    },
    {
      path: '/inventory/adjustments',
      name: 'inventory-adjustments',
      component: StockOperationsListView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', operationType: 'ADJUSTMENT', tab: { viewId: 'adjustments', title: 'Adjustments', icon: 'mdi-scale-balance' } },
    },
    {
      path: '/inventory/operations/new',
      name: 'inventory-operation-new',
      component: StockOperationFormView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'operation-new', title: 'New Operation', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/inventory/operations/:id/edit',
      name: 'inventory-operation-edit',
      component: StockOperationFormView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'operation-edit', title: 'Edit Operation', icon: 'mdi-pencil-outline' } },
    },
    {
      path: '/inventory/operations/:id',
      name: 'inventory-operation-detail',
      component: StockOperationDetailView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'operation', title: 'Operation', icon: 'mdi-swap-horizontal' } },
    },
    {
      path: '/inventory/products',
      name: 'inventory-products',
      component: StockReportView,
      meta: { moduleId: 'inventory', permission: 'inventory.reports.read', stockGroupBy: 'product', tab: { viewId: 'products', title: 'Stock on Hand', icon: 'mdi-package-variant-closed' } },
    },
    {
      path: '/inventory/reporting',
      redirect: '/inventory/reports/moves',
    },
    {
      path: '/inventory/reports/moves',
      name: 'inventory-reports-moves',
      component: InventoryReportsView,
      meta: { moduleId: 'inventory', permission: 'inventory.reports.read', tab: { viewId: 'inventory-reports-moves', title: 'Moves Analysis', icon: 'mdi-chart-timeline-variant' } },
    },
    {
      path: '/inventory/reports/categories',
      name: 'inventory-reports-categories',
      component: InventoryReportsView,
      meta: { moduleId: 'inventory', permission: 'inventory.reports.read', tab: { viewId: 'inventory-reports-categories', title: 'Moves by Category', icon: 'mdi-shape-outline' } },
    },
    {
      path: '/inventory/reports/warehouses',
      name: 'inventory-reports-warehouses',
      component: InventoryReportsView,
      meta: { moduleId: 'inventory', permission: 'inventory.reports.read', tab: { viewId: 'inventory-reports-warehouses', title: 'Moves by Warehouse', icon: 'mdi-warehouse' } },
    },
    {
      path: '/inventory/reports/products',
      name: 'inventory-reports-products',
      component: InventoryReportsView,
      meta: { moduleId: 'inventory', permission: 'inventory.reports.read', tab: { viewId: 'inventory-reports-products', title: 'Moves by Product', icon: 'mdi-package-variant' } },
    },
    {
      path: '/inventory/valuation',
      name: 'inventory-valuation',
      component: InventoryValuationView,
      meta: { moduleId: 'inventory', permission: 'inventory.reports.read', tab: { viewId: 'valuation', title: 'Valuation', icon: 'mdi-calculator-variant-outline' } },
    },
    {
      path: '/inventory/lots',
      name: 'inventory-lots',
      component: InventoryLotsView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'lots', title: 'Lots & Serials', icon: 'mdi-barcode-scan' } },
    },
    {
      path: '/inventory/lots/:id',
      name: 'inventory-lot-detail',
      component: LotDetailView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'lot-detail', title: 'Lot Detail', icon: 'mdi-barcode-scan' } },
    },
    {
      path: '/inventory/reordering-rules',
      name: 'inventory-reordering-rules',
      component: ReorderingRulesListView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'reordering-rules', title: 'Reordering Rules', icon: 'mdi-repeat' } },
    },
    {
      path: '/inventory/replenishment',
      name: 'inventory-replenishment',
      component: ReplenishmentView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'replenishment', title: 'Replenishment', icon: 'mdi-cart-arrow-down' } },
    },
    {
      path: '/inventory/scraps',
      name: 'inventory-scraps',
      component: ScrapOrdersListView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'scraps', title: 'Scrap Orders', icon: 'mdi-delete-alert' } },
    },
    {
      path: '/inventory/landed-costs',
      name: 'inventory-landed-costs',
      component: LandedCostsListView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'landed-costs', title: 'Landed Costs', icon: 'mdi-truck-cargo-container' } },
    },
    {
      path: '/inventory/landed-costs/new',
      name: 'inventory-landed-cost-new',
      component: LandedCostFormView,
      meta: { moduleId: 'inventory', permission: 'inventory.landed-costs.manage', tab: { viewId: 'landed-cost-new', title: 'New Landed Cost', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/inventory/landed-costs/:id',
      name: 'inventory-landed-cost',
      component: LandedCostFormView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'landed-cost', title: 'Landed Cost', icon: 'mdi-truck-cargo-container' } },
    },
    {
      path: '/inventory/movements',
      name: 'inventory-movements',
      component: StockMovementsView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'movements', title: 'Stock Moves', icon: 'mdi-history' } },
    },
    {
      path: '/inventory/warehouses',
      name: 'inventory-warehouses',
      component: WarehousesListView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'warehouses', title: 'Warehouses', icon: 'mdi-warehouse' } },
    },
    {
      path: '/inventory/warehouses/new',
      name: 'inventory-warehouse-new',
      component: WarehouseFormView,
      meta: { moduleId: 'inventory', permission: 'inventory.warehouses.manage', tab: { viewId: 'warehouse-new', title: 'New Warehouse', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/inventory/warehouses/:id/edit',
      name: 'inventory-warehouse-edit',
      component: WarehouseFormView,
      meta: { moduleId: 'inventory', permission: 'inventory.warehouses.manage', tab: { viewId: 'warehouse-edit', title: 'Edit Warehouse', icon: 'mdi-pencil-outline' } },
    },
    {
      path: '/inventory/warehouses/:id',
      name: 'inventory-warehouse-detail',
      component: WarehouseDetailView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'warehouse', title: 'Warehouses', icon: 'mdi-warehouse' } },
    },
    {
      path: '/inventory/locations',
      name: 'inventory-locations',
      component: LocationsListView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'locations', title: 'Locations', icon: 'mdi-map-marker-radius-outline' } },
    },
    {
      path: '/inventory/locations/new',
      name: 'inventory-location-new',
      component: LocationFormView,
      meta: { moduleId: 'inventory', permission: 'inventory.warehouses.manage', tab: { viewId: 'location-new', title: 'New Location', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/inventory/locations/:id/edit',
      name: 'inventory-location-edit',
      component: LocationFormView,
      meta: { moduleId: 'inventory', permission: 'inventory.warehouses.manage', tab: { viewId: 'location-edit', title: 'Edit Location', icon: 'mdi-map-marker-outline' } },
    },
    {
      path: '/inventory/operation-types',
      name: 'inventory-operation-types',
      component: OperationTypesListView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'operation-types', title: 'Operation Types', icon: 'mdi-cog-outline' } },
    },
    {
      path: '/inventory/operation-types/new',
      name: 'inventory-operation-type-new',
      component: OperationTypeFormView,
      meta: { moduleId: 'inventory', permission: 'inventory.warehouses.manage', tab: { viewId: 'operation-type-new', title: 'New Operation Type', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/inventory/operation-types/:id/edit',
      name: 'inventory-operation-type-edit',
      component: OperationTypeFormView,
      meta: { moduleId: 'inventory', permission: 'inventory.warehouses.manage', tab: { viewId: 'operation-type-edit', title: 'Edit Operation Type', icon: 'mdi-cog-outline' } },
    },
    {
      path: '/inventory/putaway-rules',
      name: 'inventory-putaway-rules',
      component: PutawayRulesListView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'putaway-rules', title: 'Putaway Rules', icon: 'mdi-arrow-down-box' } },
    },
    {
      path: '/inventory/putaway-rules/new',
      name: 'inventory-putaway-rule-new',
      component: PutawayRuleFormView,
      meta: { moduleId: 'inventory', permission: 'inventory.warehouses.manage', tab: { viewId: 'putaway-rule-new', title: 'New Putaway Rule', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/inventory/putaway-rules/:id/edit',
      name: 'inventory-putaway-rule-edit',
      component: PutawayRuleFormView,
      meta: { moduleId: 'inventory', permission: 'inventory.warehouses.manage', tab: { viewId: 'putaway-rule-edit', title: 'Edit Putaway Rule', icon: 'mdi-arrow-down-box' } },
    },
    {
      path: '/inventory/storage-categories',
      name: 'inventory-storage-categories',
      component: StorageCategoriesListView,
      meta: { moduleId: 'inventory', permission: 'inventory.read', tab: { viewId: 'storage-categories', title: 'Storage Categories', icon: 'mdi-archive-outline' } },
    },
    {
      path: '/inventory/storage-categories/new',
      name: 'inventory-storage-category-new',
      component: StorageCategoryFormView,
      meta: { moduleId: 'inventory', permission: 'inventory.warehouses.manage', tab: { viewId: 'storage-category-new', title: 'New Storage Category', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/inventory/storage-categories/:id/edit',
      name: 'inventory-storage-category-edit',
      component: StorageCategoryFormView,
      meta: { moduleId: 'inventory', permission: 'inventory.warehouses.manage', tab: { viewId: 'storage-category-edit', title: 'Edit Storage Category', icon: 'mdi-archive-outline' } },
    },
    {
      path: '/inventory/valuation/revalue',
      name: 'inventory-stock-revaluation-new',
      component: StockRevaluationFormView,
      meta: { moduleId: 'inventory', permission: 'inventory.manage', tab: { viewId: 'stock-revaluation-new', title: 'Revalue Stock', icon: 'mdi-scale-unbalanced' } },
    },
    // CRM Module Routes
    {
      path: '/crm/overview',
      name: 'crm-overview',
      component: CrmOverviewView,
      meta: { moduleId: 'crm', permission: 'crm.read' },
    },
    {
      path: '/crm/leads',
      name: 'crm-leads',
      component: LeadsListView,
      meta: { moduleId: 'crm', permission: 'crm.read' },
    },
    {
      path: '/crm/leads/new',
      name: 'crm-lead-new',
      component: CrmRecordFormView,
      meta: { moduleId: 'crm', permission: 'crm.create' },
    },
    {
      path: '/crm/leads/:id/edit',
      name: 'crm-lead-edit',
      component: CrmRecordFormView,
      meta: { moduleId: 'crm', permission: 'crm.update' },
    },
    {
      path: '/crm/leads/:id',
      name: 'crm-lead-detail',
      component: CrmRecordDetailView,
      meta: { moduleId: 'crm', permission: 'crm.read' },
    },
    {
      path: '/crm/pipeline',
      name: 'crm-pipeline',
      component: PipelineKanbanView,
      meta: { moduleId: 'crm', permission: 'crm.read' },
    },
    // Pipeline: one menu, kanban and list are two modes of it
    {
      path: '/crm/pipeline/list',
      name: 'crm-opportunities',
      component: OpportunitiesListView,
      meta: { moduleId: 'crm', permission: 'crm.read' },
    },
    { path: '/crm/opportunities', redirect: '/crm/pipeline/list' },
    {
      path: '/crm/opportunities/new',
      name: 'crm-opportunity-new',
      component: CrmRecordFormView,
      meta: { moduleId: 'crm', permission: 'crm.create' },
    },
    {
      path: '/crm/opportunities/:id/edit',
      name: 'crm-opportunity-edit',
      component: CrmRecordFormView,
      meta: { moduleId: 'crm', permission: 'crm.update' },
    },
    {
      path: '/crm/opportunities/:id',
      name: 'crm-opportunity-detail',
      component: CrmRecordDetailView,
      meta: { moduleId: 'crm', permission: 'crm.read' },
    },
    {
      path: '/activities/my',
      name: 'my-activities',
      component: MyActivitiesView,
      meta: { moduleId: 'workspace', tab: { viewId: 'my-activities', title: 'My Activities', icon: 'mdi-clock-check-outline' } },
    },
    {
      path: '/crm/activities',
      name: 'crm-activities',
      component: MyActivitiesView,
      meta: { moduleId: 'crm', permission: 'crm.read', tab: { viewId: 'crm-activities', title: 'My Activities', icon: 'mdi-clock-check-outline' } },
    },
    {
      path: '/crm/quotations',
      name: 'crm-quotations',
      component: CrmQuotationsView,
      meta: { moduleId: 'crm', permission: 'sales.read', tab: { viewId: 'crm-quotations', title: 'My Quotations', icon: 'mdi-file-document-outline' } },
    },
    {
      path: '/crm/customers',
      name: 'crm-customers',
      component: CrmCustomersView,
      meta: { moduleId: 'crm', permission: 'crm.read', tab: { viewId: 'crm-customers', title: 'Customers', icon: 'mdi-account-group-outline' } },
    },
    {
      path: '/crm/activity-types',
      name: 'crm-activity-types',
      component: ActivityTypesView,
      meta: { moduleId: 'crm', permission: 'crm.manage', tab: { viewId: 'crm-activity-types', title: 'Activity Types', icon: 'mdi-format-list-checks' } },
    },
    { path: '/crm/reporting', redirect: '/crm/reporting/forecast' },
    {
      path: '/crm/reporting/forecast',
      name: 'crm-reporting-forecast',
      component: ForecastView,
      meta: { moduleId: 'crm', permission: 'crm.reports.read', tab: { viewId: 'crm-reporting-forecast', title: 'Forecast', icon: 'mdi-calendar-month-outline' } },
    },
    {
      path: '/crm/reporting/pipeline',
      name: 'crm-reporting-pipeline',
      component: PipelineAnalysisView,
      meta: { moduleId: 'crm', permission: 'crm.reports.read', tab: { viewId: 'crm-reporting-pipeline', title: 'Pipeline Analysis', icon: 'mdi-chart-bar' } },
    },
    {
      path: '/crm/reporting/leads',
      name: 'crm-reporting-leads',
      component: LeadAnalysisView,
      meta: { moduleId: 'crm', permission: 'crm.reports.read', tab: { viewId: 'crm-reporting-leads', title: 'Lead Analysis', icon: 'mdi-account-filter-outline' } },
    },
    {
      path: '/crm/reporting/activities',
      name: 'crm-reporting-activities',
      component: ActivityAnalysisView,
      meta: { moduleId: 'crm', permission: 'crm.reports.read', tab: { viewId: 'crm-reporting-activities', title: 'Activities', icon: 'mdi-clock-check-outline' } },
    },
    {
      path: '/crm/stages',
      name: 'crm-stages',
      component: PipelineStagesView,
      meta: { moduleId: 'crm', permission: 'crm.stages.manage' },
    },
    {
      path: '/crm/stages/new',
      name: 'crm-stage-new',
      component: PipelineStageFormView,
      meta: { moduleId: 'crm', permission: 'crm.stages.manage', tab: { viewId: 'stage-new', title: 'New Stage', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/crm/stages/:id/edit',
      name: 'crm-stage-edit',
      component: PipelineStageFormView,
      meta: { moduleId: 'crm', permission: 'crm.stages.manage', tab: { viewId: 'stage-edit', title: 'Edit Stage', icon: 'mdi-pencil-outline' } },
    },
    {
      path: '/crm/sales-teams',
      name: 'crm-sales-teams',
      component: SalesTeamsListView,
      meta: { moduleId: 'crm', permission: 'crm.read', tab: { viewId: 'crm-sales-teams', title: 'Sales Teams', icon: 'mdi-account-group-outline' } },
    },
    {
      path: '/crm/sales-teams/new',
      name: 'crm-sales-team-new',
      component: SalesTeamFormView,
      meta: { moduleId: 'crm', permission: 'crm.manage', tab: { viewId: 'crm-sales-team-new', title: 'New Sales Team', icon: 'mdi-account-multiple-plus-outline' } },
    },
    {
      path: '/crm/sales-teams/:id/edit',
      name: 'crm-sales-team-edit',
      component: SalesTeamFormView,
      meta: { moduleId: 'crm', permission: 'crm.manage', tab: { viewId: 'crm-sales-team-edit', title: 'Edit Sales Team', icon: 'mdi-pencil-outline' } },
    },
    {
      path: '/crm/sales-teams/:id',
      name: 'crm-sales-team-detail',
      component: SalesTeamFormView,
      meta: { moduleId: 'crm', permission: 'crm.read', tab: { viewId: 'crm-sales-team-detail', title: 'Sales Team', icon: 'mdi-account-group-outline' } },
    },
    {
      path: '/crm/tags',
      name: 'crm-tags',
      component: TagsListView,
      meta: { moduleId: 'crm', permission: 'crm.manage', tab: { viewId: 'crm-tags', title: 'Tags', icon: 'mdi-tag-multiple-outline' } },
    },
    {
      path: '/crm/lost-reasons',
      name: 'crm-lost-reasons',
      component: CrmLostReasonsView,
      meta: { moduleId: 'crm', permission: 'crm.stages.manage', tab: { viewId: 'crm-lost-reasons', title: 'Lost Reasons', icon: 'mdi-close-circle-outline' } },
    },
    {
      path: '/crm/recurring-plans',
      name: 'crm-recurring-plans',
      component: CrmRecurringPlansView,
      meta: { moduleId: 'crm', permission: 'crm.read', tab: { viewId: 'crm-recurring-plans', title: 'Recurring Plans', icon: 'mdi-calendar-sync-outline' } },
    },
    {
      path: '/crm/activity-plans',
      name: 'crm-activity-plans',
      component: CrmActivityPlansView,
      meta: { moduleId: 'crm', permission: 'crm.read', tab: { viewId: 'crm-activity-plans', title: 'Activity Plans', icon: 'mdi-clipboard-list-outline' } },
    },
    {
      path: '/crm/activity-plans/new',
      name: 'crm-activity-plan-new',
      component: CrmActivityPlanFormView,
      meta: { moduleId: 'crm', permission: 'crm.manage', tab: { viewId: 'crm-activity-plan-new', title: 'New activity plan', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/crm/activity-plans/:id/edit',
      name: 'crm-activity-plan-edit',
      component: CrmActivityPlanFormView,
      meta: { moduleId: 'crm', permission: 'crm.manage', tab: { viewId: 'crm-activity-plan-edit', title: 'Edit activity plan', icon: 'mdi-pencil-outline' } },
    },
    {
      path: '/crm/settings',
      name: 'crm-settings',
      component: CrmSettingsView,
      meta: { moduleId: 'crm', permission: 'crm.manage', tab: { viewId: 'crm-settings', title: 'Settings', icon: 'mdi-cog-outline' } },
    },
    {
      path: '/crm/utm',
      name: 'crm-utm',
      component: UtmConfigView,
      meta: { moduleId: 'crm', permission: 'crm.manage', tab: { viewId: 'crm-utm', title: 'UTM Tracking', icon: 'mdi-bullhorn-outline' } },
    },
    // Purchase Module Routes (Phase 9)
    {
      path: '/purchase/overview',
      name: 'purchase-overview',
      component: PurchaseOverviewView,
      meta: { moduleId: 'purchase', permission: 'purchase.read' },
    },
    {
      path: '/purchase/rfqs',
      name: 'purchase-rfqs',
      component: PurchaseOrdersListView,
      meta: { moduleId: 'purchase', permission: 'purchase.read' },
    },
    {
      path: '/purchase/rfq',
      redirect: '/purchase/rfqs',
    },
    {
      path: '/purchase/orders',
      name: 'purchase-orders',
      component: PurchaseOrdersListView,
      meta: { moduleId: 'purchase', permission: 'purchase.read' },
    },
    {
      path: '/purchase/orders/new',
      name: 'purchase-order-new',
      component: PurchaseOrderFormView,
      meta: { moduleId: 'purchase', permission: 'purchase.create' },
    },
    {
      path: '/purchase/orders/:id/edit',
      name: 'purchase-order-edit',
      component: PurchaseOrderFormView,
      meta: { moduleId: 'purchase', permission: 'purchase.update' },
    },
    {
      path: '/purchase/orders/:id',
      name: 'purchase-order-detail',
      component: PurchaseOrderDetailView,
      meta: { moduleId: 'purchase', permission: 'purchase.read' },
    },
    {
      path: '/purchase/vendors',
      name: 'purchase-vendors',
      component: PurchaseVendorsListView,
      meta: { moduleId: 'purchase', permission: 'contacts.read', tab: { viewId: 'purchase-vendors', title: 'Vendors', icon: 'mdi-domain' } },
    },
    {
      path: '/purchase/settings',
      name: 'purchase-settings',
      component: PurchaseSettingsView,
      meta: { moduleId: 'purchase', permission: 'purchase.manage', tab: { viewId: 'purchase-settings', title: 'Purchase Settings', icon: 'mdi-tune' } },
    },
    { path: '/purchase/reports', redirect: '/purchase/reports/purchase' },
    {
      path: '/purchase/reports/purchase',
      name: 'purchase-reports-purchase',
      component: PurchaseReportsView,
      meta: { moduleId: 'purchase', permission: 'purchase.reports.read', tab: { viewId: 'purchase-report-purchase', title: 'Purchase Analysis', icon: 'mdi-chart-line' } },
    },
    {
      path: '/purchase/reports/vendors',
      name: 'purchase-reports-vendors',
      component: PurchaseReportsView,
      meta: { moduleId: 'purchase', permission: 'purchase.reports.read', tab: { viewId: 'purchase-report-vendors', title: 'Vendor Analysis', icon: 'mdi-domain' } },
    },
    {
      path: '/purchase/reports/products',
      name: 'purchase-reports-products',
      component: PurchaseReportsView,
      meta: { moduleId: 'purchase', permission: 'purchase.reports.read', tab: { viewId: 'purchase-report-products', title: 'Product Analysis', icon: 'mdi-package-variant' } },
    },
    {
      path: '/purchase/reports/buyers',
      name: 'purchase-reports-buyers',
      component: PurchaseReportsView,
      meta: { moduleId: 'purchase', permission: 'purchase.reports.read', tab: { viewId: 'purchase-report-buyers', title: 'Buyer Analysis', icon: 'mdi-account-tie' } },
    },
    {
      path: '/purchase/pricelists',
      name: 'purchase-pricelists',
      component: VendorPriceListsView,
      meta: { moduleId: 'purchase', permission: 'purchase.pricelists.manage' },
    },
    {
      path: '/purchase/pricelists/new',
      name: 'purchase-pricelist-new',
      component: VendorPriceFormView,
      meta: { moduleId: 'purchase', permission: 'purchase.pricelists.manage', tab: { viewId: 'pricelist-new', title: 'New Vendor Price', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/purchase/pricelists/:id/edit',
      name: 'purchase-pricelist-edit',
      component: VendorPriceFormView,
      meta: { moduleId: 'purchase', permission: 'purchase.pricelists.manage', tab: { viewId: 'pricelist-edit', title: 'Edit Vendor Price', icon: 'mdi-tag-text-outline' } },
    },
    {
      path: '/purchase/comparison/:groupId?',
      name: 'purchase-comparison',
      component: PurchasePriceComparisonView,
      meta: { moduleId: 'purchase', permission: 'purchase.read' },
    },
    // Invoicing Module Routes (Phase 11), declarative tabs like Inventory
    { path: '/invoicing', redirect: '/invoicing/overview' },
    {
      path: '/invoicing/overview',
      name: 'invoicing-overview',
      component: InvoicingOverviewView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.read', tab: { viewId: 'overview', title: 'Overview', icon: 'mdi-view-dashboard-outline' } },
    },
    {
      path: '/invoicing/customer-invoices',
      name: 'invoicing-customer-invoices',
      component: InvoicesListView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.read', documentGroup: 'customer', tab: { viewId: 'customer-invoices', title: 'Customer Invoices', icon: 'mdi-receipt-text-outline' } },
    },
    {
      path: '/invoicing/vendor-bills',
      name: 'invoicing-vendor-bills',
      component: InvoicesListView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.read', documentGroup: 'vendor', tab: { viewId: 'vendor-bills', title: 'Vendor Bills', icon: 'mdi-file-document-arrow-right-outline' } },
    },
    {
      path: '/invoicing/credit-notes',
      name: 'invoicing-credit-notes',
      component: InvoicesListView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.read', documentGroup: 'credit', tab: { viewId: 'credit-notes', title: 'Credit Notes', icon: 'mdi-file-undo-outline' } },
    },
    {
      path: '/invoicing/invoices/new',
      name: 'invoicing-invoice-new',
      component: InvoiceFormView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.create', tab: { viewId: 'invoice-new', title: 'New Document', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/invoicing/invoices/:id/edit',
      name: 'invoicing-invoice-edit',
      component: InvoiceFormView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.update', tab: { viewId: 'invoice-edit', title: 'Edit Document', icon: 'mdi-pencil-outline' } },
    },
    {
      path: '/invoicing/invoices/:id',
      name: 'invoicing-invoice-detail',
      component: InvoiceDetailView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.read', tab: { viewId: 'invoice', title: 'Document', icon: 'mdi-receipt-text-outline' } },
    },
    {
      path: '/invoicing/payments',
      name: 'invoicing-payments',
      component: PaymentsListView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.payments.read', tab: { viewId: 'payments', title: 'Payments', icon: 'mdi-cash-multiple' } },
    },
    {
      path: '/invoicing/payments/new',
      name: 'invoicing-payment-new',
      component: PaymentFormView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.payments.register', tab: { viewId: 'payment-new', title: 'New Payment', icon: 'mdi-cash-plus' } },
    },
    {
      path: '/invoicing/payments/:id',
      name: 'invoicing-payment-detail',
      component: PaymentDetailView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.payments.read', tab: { viewId: 'payment', title: 'Payments', icon: 'mdi-cash-multiple' } },
    },
    {
      path: '/invoicing/efaktur',
      name: 'invoicing-efaktur',
      component: EfakturView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.read', tab: { viewId: 'efaktur', title: 'e-Faktur', icon: 'mdi-file-certificate-outline' } },
    },
    {
      path: '/invoicing/bukti-potong',
      name: 'invoicing-bukti-potong',
      component: WithholdingCertificatesView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.read', tab: { viewId: 'bukti-potong', title: 'Bukti Potong (PPh)', icon: 'mdi-file-percent-outline' } },
    },
    {
      path: '/invoicing/reporting',
      name: 'invoicing-reporting',
      component: InvoicingReportingView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.reports.read', tab: { viewId: 'reporting', title: 'Reporting', icon: 'mdi-chart-box-outline' } },
    },
    {
      path: '/invoicing/configuration',
      name: 'invoicing-configuration',
      component: InvoicingConfigurationView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.read', tab: { viewId: 'configuration', title: 'Configuration', icon: 'mdi-cog-outline' } },
    },
    {
      path: '/invoicing/taxes/new',
      name: 'invoicing-tax-new',
      component: TaxCodeFormView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.manage', tab: { viewId: 'tax-new', title: 'New Tax', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/invoicing/taxes/:id/edit',
      name: 'invoicing-tax-edit',
      component: TaxCodeFormView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.manage', tab: { viewId: 'tax-edit', title: 'Edit Tax', icon: 'mdi-pencil-outline' } },
    },
    {
      path: '/invoicing/withholding-taxes/new',
      name: 'invoicing-withholding-tax-new',
      component: WithholdingTaxCodeFormView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.manage', tab: { viewId: 'wht-new', title: 'New PPh Code', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/invoicing/withholding-taxes/:id/edit',
      name: 'invoicing-withholding-tax-edit',
      component: WithholdingTaxCodeFormView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.manage', tab: { viewId: 'wht-edit', title: 'Edit PPh Code', icon: 'mdi-pencil-outline' } },
    },
    {
      path: '/invoicing/payment-terms',
      name: 'invoicing-payment-terms',
      component: PaymentTermsListView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.read', tab: { viewId: 'payment-terms', title: 'Payment Terms', icon: 'mdi-calendar-clock-outline' } },
    },
    {
      path: '/invoicing/payment-terms/new',
      name: 'invoicing-payment-term-new',
      component: PaymentTermFormView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.manage', tab: { viewId: 'payment-term-new', title: 'New Payment Term', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/invoicing/payment-terms/:id/edit',
      name: 'invoicing-payment-term-edit',
      component: PaymentTermFormView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.manage', tab: { viewId: 'payment-term-edit', title: 'Edit Payment Term', icon: 'mdi-pencil-outline' } },
    },
    {
      path: '/invoicing/payment-terms/:id',
      name: 'invoicing-payment-term-detail',
      component: PaymentTermFormView,
      meta: { moduleId: 'invoicing', permission: 'invoicing.read', tab: { viewId: 'payment-term-detail', title: 'Payment Term', icon: 'mdi-calendar-clock-outline' } },
    },
    // Accounting Module Routes (Phase 12), declarative tabs
    { path: '/accounting', redirect: '/accounting/overview' },
    {
      path: '/accounting/overview',
      name: 'accounting-overview',
      component: AccountingOverviewView,
      meta: { moduleId: 'accounting', permission: 'accounting.read', tab: { viewId: 'overview', title: 'Overview', icon: 'mdi-view-dashboard-outline' } },
    },
    {
      path: '/accounting/accounts',
      name: 'accounting-accounts',
      component: AccountsListView,
      meta: { moduleId: 'accounting', permission: 'accounting.read', tab: { viewId: 'accounts', title: 'Chart of Accounts', icon: 'mdi-file-tree-outline' } },
    },
    {
      path: '/accounting/reconcile-models/new',
      name: 'accounting-reconcile-model-new',
      component: ReconcileModelFormView,
      meta: { moduleId: 'accounting', permission: 'accounting.journals.manage', tab: { viewId: 'reconcile-model-new', title: 'New Reconciliation Model', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/accounting/reconcile-models/:id',
      name: 'accounting-reconcile-model-edit',
      component: ReconcileModelFormView,
      meta: { moduleId: 'accounting', permission: 'accounting.journals.manage', tab: { viewId: 'reconcile-model', title: 'Reconciliation Model', icon: 'mdi-pencil-outline' } },
    },
    {
      path: '/accounting/accounts/new',
      name: 'accounting-account-new',
      component: AccountFormView,
      meta: { moduleId: 'accounting', permission: 'accounting.accounts.manage', tab: { viewId: 'account-new', title: 'New Account', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/accounting/accounts/:id/edit',
      name: 'accounting-account-edit',
      component: AccountFormView,
      meta: { moduleId: 'accounting', permission: 'accounting.accounts.manage', tab: { viewId: 'account-edit', title: 'Edit Account', icon: 'mdi-pencil-outline' } },
    },
    {
      path: '/accounting/accounts/:id',
      name: 'accounting-account-detail',
      component: AccountDetailView,
      meta: { moduleId: 'accounting', permission: 'accounting.read', tab: { viewId: 'account', title: 'Account', icon: 'mdi-file-tree-outline' } },
    },
    {
      path: '/accounting/entries',
      name: 'accounting-entries',
      component: EntriesListView,
      meta: { moduleId: 'accounting', permission: 'accounting.read', tab: { viewId: 'entries', title: 'Journal Entries', icon: 'mdi-notebook-edit-outline' } },
    },
    {
      path: '/accounting/entries/new',
      name: 'accounting-entry-new',
      component: EntryFormView,
      meta: { moduleId: 'accounting', permission: 'accounting.entries.create', tab: { viewId: 'entry-new', title: 'New Journal', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/accounting/entries/:id/edit',
      name: 'accounting-entry-edit',
      component: EntryFormView,
      meta: { moduleId: 'accounting', permission: 'accounting.entries.create', tab: { viewId: 'entry-edit', title: 'Edit Journal', icon: 'mdi-pencil-outline' } },
    },
    {
      path: '/accounting/entries/:id',
      name: 'accounting-entry-detail',
      component: EntryDetailView,
      meta: { moduleId: 'accounting', permission: 'accounting.read', tab: { viewId: 'entry', title: 'Journal Entries', icon: 'mdi-notebook-edit-outline' } },
    },
    {
      path: '/accounting/ledger',
      name: 'accounting-ledger',
      component: GeneralLedgerView,
      meta: { moduleId: 'accounting', permission: 'accounting.read', tab: { viewId: 'ledger', title: 'General Ledger', icon: 'mdi-book-open-page-variant-outline' } },
    },
    {
      path: '/accounting/analytic',
      name: 'accounting-analytic',
      component: AnalyticAccountsView,
      meta: { moduleId: 'accounting', permission: 'accounting.read', tab: { viewId: 'analytic', title: 'Analytic Accounts', icon: 'mdi-chart-tree' } },
    },
    {
      path: '/accounting/analytic/new',
      name: 'accounting-analytic-new',
      component: AnalyticAccountFormView,
      meta: { moduleId: 'accounting', permission: 'accounting.analytic.manage', tab: { viewId: 'analytic-new', title: 'New Analytic Account', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/accounting/analytic/report',
      name: 'accounting-analytic-report',
      component: AnalyticReportView,
      meta: { moduleId: 'accounting', permission: 'accounting.reports.read', tab: { viewId: 'analytic-report', title: 'Analytic Report', icon: 'mdi-chart-bar-stacked' } },
    },
    {
      path: '/accounting/analytic/:id/edit',
      name: 'accounting-analytic-edit',
      component: AnalyticAccountFormView,
      meta: { moduleId: 'accounting', permission: 'accounting.analytic.manage', tab: { viewId: 'analytic-edit', title: 'Edit Analytic Account', icon: 'mdi-pencil-outline' } },
    },
    {
      path: '/accounting/follow-ups',
      name: 'accounting-follow-ups',
      component: FollowUpsView,
      meta: { moduleId: 'accounting', permission: 'accounting.read', tab: { viewId: 'follow-ups', title: 'Follow-ups', icon: 'mdi-bell-ring-outline' } },
    },
    { path: '/accounting/reports', redirect: '/accounting/reports/trial-balance' },
    {
      path: '/accounting/reports/trial-balance',
      name: 'accounting-report-trial-balance',
      component: FinancialReportsView,
      meta: { moduleId: 'accounting', permission: 'accounting.reports.read', report: 'trial-balance', tab: { viewId: 'report-trial-balance', title: 'Trial Balance', icon: 'mdi-scale-balance' } },
    },
    {
      path: '/accounting/reports/profit-loss',
      name: 'accounting-report-profit-loss',
      component: FinancialReportsView,
      meta: { moduleId: 'accounting', permission: 'accounting.reports.read', report: 'profit-loss', tab: { viewId: 'report-profit-loss', title: 'Profit and Loss', icon: 'mdi-chart-line' } },
    },
    {
      path: '/accounting/reports/balance-sheet',
      name: 'accounting-report-balance-sheet',
      component: FinancialReportsView,
      meta: { moduleId: 'accounting', permission: 'accounting.reports.read', report: 'balance-sheet', tab: { viewId: 'report-balance-sheet', title: 'Balance Sheet', icon: 'mdi-bank-outline' } },
    },
    {
      path: '/accounting/reports/cash-flow',
      name: 'accounting-report-cash-flow',
      component: FinancialReportsView,
      meta: { moduleId: 'accounting', permission: 'accounting.reports.read', report: 'cash-flow', tab: { viewId: 'report-cash-flow', title: 'Cash Flow Statement', icon: 'mdi-cash-multiple' } },
    },
    {
      path: '/accounting/reports/aged-balances',
      name: 'accounting-report-aged-balances',
      component: FinancialReportsView,
      meta: { moduleId: 'accounting', permission: 'accounting.reports.read', report: 'aged-balances', tab: { viewId: 'report-aged-balances', title: 'Aged AR / AP', icon: 'mdi-clock-alert-outline' } },
    },
    {
      path: '/accounting/reports/partner-ledger',
      name: 'accounting-report-partner-ledger',
      component: FinancialReportsView,
      meta: { moduleId: 'accounting', permission: 'accounting.reports.read', report: 'partner-ledger', tab: { viewId: 'report-partner-ledger', title: 'Partner Ledger', icon: 'mdi-account-details-outline' } },
    },
    {
      path: '/accounting/bank',
      name: 'accounting-bank',
      component: BankStatementsView,
      meta: { moduleId: 'accounting', permission: 'accounting.read', tab: { viewId: 'bank', title: 'Bank & Cash', icon: 'mdi-bank-outline' } },
    },
    {
      path: '/accounting/reconciliation',
      name: 'accounting-reconciliation',
      component: ReconciliationView,
      meta: { moduleId: 'accounting', permission: 'accounting.reconcile', tab: { viewId: 'reconciliation', title: 'Reconciliation', icon: 'mdi-check-all' } },
    },
    {
      path: '/accounting/matching',
      name: 'accounting-matching',
      component: BillMatchingView,
      meta: { moduleId: 'accounting', permission: 'accounting.read', tab: { viewId: 'matching', title: 'Bill Matching', icon: 'mdi-compare-horizontal' } },
    },
    {
      path: '/accounting/periods',
      name: 'accounting-periods',
      component: PeriodsView,
      meta: { moduleId: 'accounting', permission: 'accounting.read', tab: { viewId: 'periods', title: 'Accounting Periods', icon: 'mdi-calendar-lock-outline' } },
    },
    {
      path: '/accounting/configuration',
      name: 'accounting-configuration',
      component: AccountingConfigurationView,
      meta: { moduleId: 'accounting', permission: 'accounting.read', tab: { viewId: 'configuration', title: 'Configuration', icon: 'mdi-cog-outline' } },
    },
    // Point of Sale Module Routes (Phase 13). The register screen uses the focus layout (no ERP shell, no tab).
    { path: '/pos', redirect: '/pos/overview' },
    {
      path: '/pos/overview',
      name: 'pos-overview',
      component: PosOverviewView,
      meta: { moduleId: 'pos', permission: 'pos.read', tab: { viewId: 'overview', title: 'Overview', icon: 'mdi-view-dashboard-outline' } },
    },
    {
      path: '/pos/register',
      name: 'pos-register-launcher',
      component: PosRegisterLauncherView,
      meta: { moduleId: 'pos', permission: 'pos.sell', tab: { viewId: 'register', title: 'Open Register', icon: 'mdi-cash-register' } },
    },
    {
      path: '/pos/register/:registerId',
      name: 'pos-register',
      component: PosRegisterView,
      meta: { moduleId: 'pos', permission: 'pos.sell', layout: 'focus' },
    },
    {
      path: '/pos/orders',
      name: 'pos-orders',
      component: PosOrdersListView,
      meta: { moduleId: 'pos', permission: 'pos.read', tab: { viewId: 'orders', title: 'Orders', icon: 'mdi-receipt-text-outline' } },
    },
    {
      path: '/pos/orders/:id/refund',
      name: 'pos-order-refund',
      component: PosRefundFormView,
      meta: { moduleId: 'pos', permission: 'pos.orders.refund', tab: { viewId: 'order-refund', title: 'Refund', icon: 'mdi-undo-variant' } },
    },
    {
      path: '/pos/orders/:id',
      name: 'pos-order-detail',
      component: PosOrderDetailView,
      meta: { moduleId: 'pos', permission: 'pos.read', tab: { viewId: 'order', title: 'POS Order', icon: 'mdi-receipt-text-outline' } },
    },
    {
      path: '/pos/sessions',
      name: 'pos-sessions',
      component: PosSessionsListView,
      meta: { moduleId: 'pos', permission: 'pos.read', tab: { viewId: 'sessions', title: 'Sessions', icon: 'mdi-account-clock-outline' } },
    },
    {
      path: '/pos/sessions/:id',
      name: 'pos-session-detail',
      component: PosSessionDetailView,
      meta: { moduleId: 'pos', permission: 'pos.read', tab: { viewId: 'session', title: 'Session', icon: 'mdi-account-clock-outline' } },
    },
    {
      path: '/pos/payments',
      name: 'pos-payments',
      component: PosPaymentsView,
      meta: { moduleId: 'pos', permission: 'pos.read', tab: { viewId: 'payments', title: 'Payments', icon: 'mdi-cash-multiple' } },
    },
    {
      path: '/pos/reporting',
      name: 'pos-reporting',
      component: PosReportingView,
      meta: { moduleId: 'pos', permission: 'pos.reports.read', tab: { viewId: 'reporting', title: 'Reporting', icon: 'mdi-chart-box-outline' } },
    },
    {
      path: '/pos/loyalty',
      name: 'pos-loyalty',
      component: PosLoyaltyView,
      meta: { moduleId: 'pos', permission: 'pos.config.manage', tab: { viewId: 'loyalty', title: 'Loyalty', icon: 'mdi-gift-outline' } },
    },
    {
      path: '/pos/loyalty/new',
      name: 'pos-loyalty-new',
      component: PosLoyaltyFormView,
      meta: { moduleId: 'pos', permission: 'pos.config.manage', tab: { viewId: 'loyalty-new', title: 'New program', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/pos/loyalty/:id',
      name: 'pos-loyalty-edit',
      component: PosLoyaltyFormView,
      meta: { moduleId: 'pos', permission: 'pos.config.manage', tab: { viewId: 'loyalty-edit', title: 'Loyalty program', icon: 'mdi-gift-outline' } },
    },
    {
      path: '/pos/configuration',
      name: 'pos-configuration',
      component: PosConfigurationView,
      meta: { moduleId: 'pos', permission: 'pos.read', tab: { viewId: 'configuration', title: 'Configuration', icon: 'mdi-cog-outline' } },
    },
    {
      path: '/pos/registers/new',
      name: 'pos-register-new',
      component: PosRegisterFormView,
      meta: { moduleId: 'pos', permission: 'pos.config.manage', tab: { viewId: 'register-new', title: 'New Register', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/pos/registers/:id/edit',
      name: 'pos-register-edit',
      component: PosRegisterFormView,
      meta: { moduleId: 'pos', permission: 'pos.config.manage', tab: { viewId: 'register-edit', title: 'Edit Register', icon: 'mdi-pencil-outline' } },
    },
    // Phase 14: product variants (Products) and the optional UMKM apps, declarative tabs
    {
      path: '/products/templates',
      name: 'products-templates',
      component: ProductTemplatesView,
      meta: { moduleId: 'products', permission: 'products.read', tab: { viewId: 'templates', title: 'Product Variants', icon: 'mdi-shape-plus-outline' } },
    },
    {
      path: '/products/templates/new',
      name: 'products-template-new',
      component: ProductTemplateFormView,
      meta: { moduleId: 'products', permission: 'products.create', tab: { viewId: 'template-new', title: 'New Template', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/products/templates/:id',
      name: 'products-template-detail',
      component: ProductTemplateDetailView,
      meta: { moduleId: 'products', permission: 'products.read', tab: { viewId: 'template', title: 'Template', icon: 'mdi-shape-plus-outline' } },
    },
    {
      path: '/products/attributes',
      name: 'products-attributes',
      component: ProductAttributesView,
      meta: { moduleId: 'products', permission: 'products.read', tab: { viewId: 'attributes', title: 'Variant Attributes', icon: 'mdi-format-list-checks' } },
    },
    { path: '/retail', redirect: '/retail/catalog' },
    { path: '/retail/templates', redirect: '/products/templates' },
    {
      path: '/retail/catalog',
      name: 'retail-catalog',
      component: RetailCatalogView,
      meta: { moduleId: 'retail', permission: 'retail.read', tab: { viewId: 'catalog', title: 'Catalog', icon: 'mdi-view-grid-outline' } },
    },
    {
      path: '/retail/price-lists',
      name: 'retail-price-lists',
      component: PriceListsView,
      meta: { moduleId: 'retail', permission: 'retail.read', tab: { viewId: 'price-lists', title: 'Pricelists', icon: 'mdi-tag-multiple-outline' } },
    },
    {
      path: '/retail/price-lists/new',
      name: 'retail-price-list-new',
      component: PriceListFormView,
      meta: { moduleId: 'retail', permission: 'retail.pricelists.manage', tab: { viewId: 'price-list-new', title: 'New Pricelist', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/retail/price-lists/:id',
      name: 'retail-price-list',
      component: PriceListFormView,
      meta: { moduleId: 'retail', permission: 'retail.read', tab: { viewId: 'price-list', title: 'Pricelists', icon: 'mdi-tag-multiple-outline' } },
    },
    { path: '/restaurant', redirect: '/restaurant/floor' },
    {
      path: '/restaurant/floor',
      name: 'restaurant-floor',
      component: RestaurantFloorView,
      meta: { moduleId: 'restaurant', permission: 'restaurant.read', tab: { viewId: 'floor', title: 'Tables', icon: 'mdi-table-furniture' } },
    },
    {
      path: '/restaurant/orders',
      name: 'restaurant-orders',
      component: RestaurantOrdersView,
      meta: { moduleId: 'restaurant', permission: 'restaurant.read', tab: { viewId: 'orders', title: 'Orders', icon: 'mdi-receipt-text-outline' } },
    },
    {
      path: '/restaurant/orders/:id',
      name: 'restaurant-order',
      component: RestaurantOrderView,
      meta: { moduleId: 'restaurant', permission: 'restaurant.read', tab: { viewId: 'order', title: 'Orders', icon: 'mdi-receipt-text-outline' } },
    },
    {
      path: '/restaurant/kitchen',
      name: 'restaurant-kitchen',
      component: KitchenBoardView,
      meta: { moduleId: 'restaurant', permission: 'restaurant.read', tab: { viewId: 'kitchen', title: 'Kitchen', icon: 'mdi-chef-hat' } },
    },
    {
      path: '/restaurant/configuration',
      name: 'restaurant-configuration',
      component: RestaurantConfigView,
      meta: { moduleId: 'restaurant', permission: 'restaurant.read', tab: { viewId: 'configuration', title: 'Configuration', icon: 'mdi-cog-outline' } },
    },
    {
      path: '/restaurant/tables/new',
      name: 'restaurant-table-new',
      component: RestaurantTableFormView,
      meta: { moduleId: 'restaurant', permission: 'restaurant.config.manage', tab: { viewId: 'table-new', title: 'New Table', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/restaurant/tables/:id',
      name: 'restaurant-table',
      component: RestaurantTableFormView,
      meta: { moduleId: 'restaurant', permission: 'restaurant.config.manage', tab: { viewId: 'table', title: 'Tables', icon: 'mdi-table-furniture' } },
    },
    { path: '/manufacturing', redirect: '/manufacturing/orders' },
    {
      path: '/manufacturing/orders',
      name: 'manufacturing-orders',
      component: ManufacturingOrdersView,
      meta: { moduleId: 'manufacturing', permission: 'manufacturing.read', tab: { viewId: 'orders', title: 'Manufacturing Orders', icon: 'mdi-clipboard-list-outline' } },
    },
    {
      path: '/manufacturing/orders/new',
      name: 'manufacturing-order-new',
      component: ManufacturingOrderView,
      meta: { moduleId: 'manufacturing', permission: 'manufacturing.orders.manage', tab: { viewId: 'order-new', title: 'New order', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/manufacturing/orders/:id',
      name: 'manufacturing-order',
      component: ManufacturingOrderView,
      meta: { moduleId: 'manufacturing', permission: 'manufacturing.read', tab: { viewId: 'order', title: 'Manufacturing Order', icon: 'mdi-clipboard-list-outline' } },
    },
    {
      path: '/manufacturing/boms',
      name: 'manufacturing-boms',
      component: BomsListView,
      meta: { moduleId: 'manufacturing', permission: 'manufacturing.read', tab: { viewId: 'boms', title: 'Bills of Materials', icon: 'mdi-file-tree-outline' } },
    },
    {
      path: '/manufacturing/boms/new',
      name: 'manufacturing-bom-new',
      component: BomFormView,
      meta: { moduleId: 'manufacturing', permission: 'manufacturing.boms.manage', tab: { viewId: 'bom-new', title: 'New bill of materials', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/manufacturing/boms/:id',
      name: 'manufacturing-bom',
      component: BomFormView,
      meta: { moduleId: 'manufacturing', permission: 'manufacturing.read', tab: { viewId: 'bom', title: 'Bill of Materials', icon: 'mdi-file-tree-outline' } },
    },
    {
      path: '/manufacturing/subcontracting',
      name: 'manufacturing-subcontracting',
      component: SubcontractingView,
      meta: { moduleId: 'manufacturing', permission: 'manufacturing.read', tab: { viewId: 'subcontracting', title: 'Subcontracting', icon: 'mdi-truck-delivery-outline' } },
    },
    {
      path: '/manufacturing/work-centers',
      name: 'manufacturing-work-centers',
      component: WorkCentersView,
      meta: { moduleId: 'manufacturing', permission: 'manufacturing.read', tab: { viewId: 'work-centers', title: 'Work Centers', icon: 'mdi-account-hard-hat-outline' } },
    },
    {
      path: '/manufacturing/work-centers/new',
      name: 'manufacturing-work-center-new',
      component: WorkCenterFormView,
      meta: { moduleId: 'manufacturing', permission: 'manufacturing.config.manage', tab: { viewId: 'work-center-new', title: 'New work center', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/manufacturing/work-centers/:id',
      name: 'manufacturing-work-center',
      component: WorkCenterFormView,
      meta: { moduleId: 'manufacturing', permission: 'manufacturing.config.manage', tab: { viewId: 'work-center', title: 'Work Center', icon: 'mdi-account-hard-hat-outline' } },
    },
    { path: '/garment', redirect: '/garment/models' },
    {
      path: '/garment/models',
      name: 'garment-models',
      component: GarmentModelsView,
      meta: { moduleId: 'garment', permission: 'garment.read', tab: { viewId: 'models', title: 'Models', icon: 'mdi-tshirt-crew-outline' } },
    },
    {
      path: '/garment/models/new',
      name: 'garment-model-new',
      component: GarmentModelFormView,
      meta: { moduleId: 'garment', permission: 'garment.models.manage', tab: { viewId: 'model-new', title: 'New Model', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/garment/models/:id',
      name: 'garment-model',
      component: GarmentModelDetailView,
      meta: { moduleId: 'garment', permission: 'garment.read', tab: { viewId: 'model', title: 'Models', icon: 'mdi-tshirt-crew-outline' } },
    },
    {
      path: '/garment/work-orders',
      name: 'garment-work-orders',
      component: GarmentWorkOrdersView,
      meta: { moduleId: 'garment', permission: 'garment.read', tab: { viewId: 'work-orders', title: 'Production', icon: 'mdi-factory' } },
    },
    {
      path: '/garment/work-orders/new',
      name: 'garment-work-order-new',
      component: GarmentWorkOrderFormView,
      meta: { moduleId: 'garment', permission: 'garment.production.manage', tab: { viewId: 'work-order-new', title: 'New Work Order', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/garment/work-orders/:id',
      name: 'garment-work-order',
      component: GarmentWorkOrderDetailView,
      meta: { moduleId: 'garment', permission: 'garment.read', tab: { viewId: 'work-order', title: 'Work Order', icon: 'mdi-factory' } },
    },
    {
      path: '/projects',
      name: 'projects-list',
      component: ProjectsListView,
      meta: { moduleId: 'service-projects', permission: 'projects.read', tab: { viewId: 'projects', title: 'Projects', icon: 'mdi-briefcase-outline' } },
    },
    {
      path: '/projects/new',
      name: 'project-new',
      component: ProjectFormView,
      meta: { moduleId: 'service-projects', permission: 'projects.manage', tab: { viewId: 'project-new', title: 'New Project', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/projects/tasks',
      name: 'project-my-tasks',
      component: MyTasksView,
      meta: { moduleId: 'service-projects', permission: 'projects.read', tab: { viewId: 'my-tasks', title: 'My Tasks', icon: 'mdi-checkbox-marked-circle-outline' } },
    },
    {
      path: '/projects/tasks/:id',
      name: 'project-task',
      component: ProjectTaskFormView,
      meta: { moduleId: 'service-projects', permission: 'projects.read', tab: { viewId: 'task', title: 'Task', icon: 'mdi-checkbox-marked-circle-outline' } },
    },
    {
      path: '/projects/timesheets',
      name: 'project-timesheets',
      component: TimesheetsView,
      meta: { moduleId: 'service-projects', permission: 'projects.read', tab: { viewId: 'timesheets', title: 'Timesheets', icon: 'mdi-timer-outline' } },
    },
    {
      path: '/projects/:id',
      name: 'project-detail',
      component: ProjectDetailView,
      meta: { moduleId: 'service-projects', permission: 'projects.read', tab: { viewId: 'project', title: 'Projects', icon: 'mdi-briefcase-outline' } },
    },
    {
      path: '/projects/:id/edit',
      name: 'project-edit',
      component: ProjectFormView,
      meta: { moduleId: 'service-projects', permission: 'projects.manage', tab: { viewId: 'project-edit', title: 'Edit Project', icon: 'mdi-pencil-outline' } },
    },
    {
      path: '/projects/:id/tasks/new',
      name: 'project-task-new',
      component: ProjectTaskFormView,
      meta: { moduleId: 'service-projects', permission: 'projects.manage', tab: { viewId: 'task-new', title: 'New Task', icon: 'mdi-plus-box-outline' } },
    },
    {
      path: '/projects/:id/time/new',
      name: 'project-time-new',
      component: TimeEntryFormView,
      meta: { moduleId: 'service-projects', permission: 'projects.time.log', tab: { viewId: 'time-new', title: 'Log Time', icon: 'mdi-timer-plus-outline' } },
    },
    // Advanced Analytics (Enterprise). `meta.feature` names a licensed feature the route also needs.
    { path: '/analytics', redirect: '/analytics/overview' },
    {
      path: '/analytics/overview',
      name: 'analytics-overview',
      component: AnalyticsOverviewView,
      meta: { moduleId: 'analytics', permission: 'analytics.read', tab: { viewId: 'overview', title: 'Executive Dashboard', icon: 'mdi-chart-line' } },
    },
    {
      path: '/analytics/forecasts',
      name: 'analytics-forecasts',
      component: AnalyticsForecastView,
      meta: { moduleId: 'analytics', permission: 'analytics.read', feature: 'analytics.forecasts', tab: { viewId: 'forecasts', title: 'Revenue Forecast', icon: 'mdi-finance' } },
    },
    {
      path: '/system/health',
      name: 'system-health',
      component: SystemHealthView,
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
});

router.beforeEach(async (to) => {
  const authStore = useAuthStore();
  const moduleRegistry = useModuleRegistryStore();

  if (!authStore.isInitialized) {
    await authStore.fetchMe();
  }

  const isPublic = to.meta.public === true;

  if (isPublic) {
    if (authStore.isAuthenticated) {
      const redirectPath = (to.query.redirect as string) || '/';
      return redirectPath;
    }
    return true;
  }

  if (!authStore.isAuthenticated) {
    return {
      path: '/login',
      query: { redirect: to.fullPath },
    };
  }

  // Permission verification
  const requiredPermission = to.meta.permission as string | undefined;
  if (requiredPermission && !authStore.hasPermission(requiredPermission)) {
    return '/';
  }

  // Module installation state verification
  const targetModuleId = to.meta.moduleId as string | undefined;
  if (targetModuleId) {
    // If catalog is not loaded yet, fetch it
    if (moduleRegistry.catalog.length === 0) {
      await moduleRegistry.fetchCatalog();
    }
    if (!moduleRegistry.isModuleInstalled(targetModuleId)) {
      return '/';
    }
  }

  // Enterprise entitlement: explain instead of failing. UX only; the API refuses unlicensed access regardless.
  const feature = to.meta.feature as string | undefined;
  const enterprise = targetModuleId ? moduleRegistry.getModuleById(targetModuleId)?.edition === 'enterprise' : false;
  if (enterprise || feature) {
    const license = useLicenseStore();
    await license.load();
    if (enterprise && !license.hasModule(targetModuleId!)) {
      return { name: 'license-required', query: { module: targetModuleId, from: to.fullPath } };
    }
    if (feature && !license.hasFeature(feature)) {
      return { name: 'license-required', query: { feature, from: to.fullPath } };
    }
  }

  return true;
});

router.afterEach((to, from, failure) => {
  if (failure) return;
  try {
    const workspace = useWorkspaceStore();
    const moduleRegistry = useModuleRegistryStore();
    const routeModuleId = to.meta.moduleId as string | undefined;

    // The tab strip switched tabs: focus that tab, its own app and breadcrumb come with it
    const switched = workspace.takeExpectedTab(to.fullPath);
    if (switched) {
      workspace.setActiveTab(switched.id);
      const targetApp = routeModuleId || switched.appId;
      switched.appId = targetApp;
      switched.moduleId = targetApp;
      moduleRegistry.setActiveModule(targetApp);
      return;
    }
    const active = workspace.getActiveTab();
    // Browser back/forward within the active tab's breadcrumb
    const crumb = active.trail.findIndex((c) => c.path === to.fullPath);
    if (crumb >= 0) workspace.backTo(crumb);
    // In-page navigation already moved the active tab here (record, smart button, New/Edit), or a menu/tab switch
    // focused it: its app stays
    if (active.path === to.fullPath && to.path !== '/') {
      // The app belongs to the tab: a quotation or contact opened from a CRM page stays in CRM (docs/ui-overhaul-design-system.md)
      const targetApp = active.appId && active.appId !== 'workspace' ? active.appId : routeModuleId || active.appId;
      active.appId = targetApp;
      active.moduleId = targetApp;
      moduleRegistry.setActiveModule(targetApp);
      return;
    }
    // The same page with other query parameters (filters, view modes): the tab follows, no breadcrumb
    if (active.closable && from.matched.length && active.path.split('?')[0] === to.path) {
      workspace.replaceActivePath(to.fullPath);
      const targetApp = routeModuleId || active.appId;
      active.appId = targetApp;
      active.moduleId = targetApp;
      moduleRegistry.setActiveModule(targetApp);
      return;
    }
    // The first load (typed URL, reload, bookmark) gets or focuses a tab of its own; any other navigation started
    // inside a page (router.push / router-link without a navigation helper) drills into the active tab like one
    const root = from.matched.length === 0 || to.path === '/';
    const workspaceStore = { openTab: (p: Parameters<typeof workspace.openTab>[0]) => workspace.openTab(p, { root }) };
    syncRouteTab(to, workspaceStore, moduleRegistry);
    moduleRegistry.setActiveModule(workspace.getActiveTab().appId);
  } catch {
    // safe guard
  }
});

function syncRouteTab(
  to: RouteLocationNormalized,
  workspaceStore: { openTab: (p: Parameters<ReturnType<typeof useWorkspaceStore>['openTab']>[0]) => unknown },
  moduleRegistry: ReturnType<typeof useModuleRegistryStore>,
) {
  {

    if (to.name === 'workspace-home' || to.path === '/') {
      moduleRegistry.setActiveModule('workspace');
      workspaceStore.openTab({
        moduleId: 'workspace',
        viewId: 'home',
        title: 'Home',
        icon: 'mdi-home-outline',
        path: '/',
        closable: false,
      });
    } else if (to.name === 'admin-apps') {
      moduleRegistry.setActiveModule('workspace');
      workspaceStore.openTab({
        moduleId: 'workspace',
        viewId: 'admin-apps',
        title: 'Apps Catalog',
        icon: 'mdi-apps',
        path: to.fullPath,
      });
    } else if (to.name === 'admin-users') {
      moduleRegistry.setActiveModule('workspace');
      workspaceStore.openTab({
        moduleId: 'workspace',
        viewId: 'admin-users',
        title: 'Users',
        icon: 'mdi-account-group-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'admin-companies') {
      moduleRegistry.setActiveModule('workspace');
      workspaceStore.openTab({
        moduleId: 'workspace',
        viewId: 'admin-companies',
        title: 'Companies',
        icon: 'mdi-domain',
        path: to.fullPath,
      });
    } else if (to.name === 'contacts-list') {
      moduleRegistry.setActiveModule('contacts');
      workspaceStore.openTab({
        moduleId: 'contacts',
        viewId: 'contacts-list',
        title: 'Contacts',
        icon: 'mdi-card-account-phone-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'contacts-new') {
      moduleRegistry.setActiveModule('contacts');
      workspaceStore.openTab({
        moduleId: 'contacts',
        viewId: 'contact-new',
        title: 'New Contact',
        icon: 'mdi-account-plus-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'contacts-edit') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('contacts');
      workspaceStore.openTab({
        moduleId: 'contacts',
        viewId: 'contact-edit',
        recordId: id,
        title: 'Edit Contact',
        icon: 'mdi-account-edit-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'contacts-detail') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('contacts');
      workspaceStore.openTab({
        moduleId: 'contacts',
        viewId: 'contact-detail',
        recordId: id,
        title: 'Contact',
        icon: 'mdi-card-account-phone-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'products-list') {
      moduleRegistry.setActiveModule('products');
      workspaceStore.openTab({
        moduleId: 'products',
        viewId: 'all',
        title: 'Products',
        icon: 'mdi-package-variant-closed',
        path: to.fullPath,
      });
    } else if (to.name === 'products-new') {
      moduleRegistry.setActiveModule('products');
      workspaceStore.openTab({
        moduleId: 'products',
        viewId: 'product-new',
        title: 'New Product',
        icon: 'mdi-plus-box-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'products-edit') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('products');
      workspaceStore.openTab({
        moduleId: 'products',
        viewId: 'product-edit',
        recordId: id,
        title: 'Edit Product',
        icon: 'mdi-pencil-box-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'products-categories') {
      moduleRegistry.setActiveModule('products');
      workspaceStore.openTab({
        moduleId: 'products',
        viewId: 'categories',
        title: 'Product Categories',
        icon: 'mdi-shape-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'products-uom') {
      moduleRegistry.setActiveModule('products');
      workspaceStore.openTab({
        moduleId: 'products',
        viewId: 'uom',
        title: 'Units of Measure',
        icon: 'mdi-scale-balance',
        path: to.fullPath,
      });
    } else if (to.name === 'products-detail') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('products');
      workspaceStore.openTab({
        moduleId: 'products',
        viewId: 'product-detail',
        recordId: id,
        title: 'Product',
        icon: 'mdi-package-variant-closed',
        path: to.fullPath,
      });
    } else if (to.name === 'sales-order-detail') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('sales');
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'order-detail',
        recordId: id,
        title: 'Sales Order',
        icon: 'mdi-file-document-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'sales-order-edit') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('sales');
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'order-edit',
        recordId: id,
        title: `Edit Order`,
        icon: 'mdi-file-edit-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'sales-quotation-new') {
      moduleRegistry.setActiveModule('sales');
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'quotation-new',
        title: 'New Quotation',
        icon: 'mdi-plus-circle-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'sales-orders') {
      moduleRegistry.setActiveModule('sales');
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'orders',
        title: 'Sales Orders',
        icon: 'mdi-clipboard-list-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'sales-overview') {
      moduleRegistry.setActiveModule('sales');
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'overview',
        title: 'Overview',
        icon: 'mdi-view-dashboard-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'sales-quotations') {
      moduleRegistry.setActiveModule('sales');
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'quotations',
        title: 'Quotations',
        icon: 'mdi-file-document-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'sales-reports') {
      moduleRegistry.setActiveModule('sales');
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'reports',
        title: 'Reporting',
        icon: 'mdi-chart-box-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'crm-overview') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'overview',
        title: 'Overview',
        icon: 'mdi-view-dashboard-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'crm-leads') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'leads',
        title: 'Leads',
        icon: 'mdi-account-filter-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'crm-lead-new') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'lead-new',
        title: 'New Lead',
        icon: 'mdi-account-plus-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'crm-lead-edit') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'lead-edit',
        title: 'Edit Lead',
        icon: 'mdi-account-edit-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'crm-lead-detail') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'lead-detail',
        recordId: id,
        title: 'Lead',
        icon: 'mdi-account-filter-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'crm-pipeline') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'pipeline',
        title: 'Pipeline',
        icon: 'mdi-view-column-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'crm-opportunities') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'pipeline',
        title: 'Pipeline',
        icon: 'mdi-view-column-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'crm-opportunity-new') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'opportunity-new',
        title: 'New Opportunity',
        icon: 'mdi-plus-circle-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'crm-opportunity-edit') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'opportunity-edit',
        title: 'Edit Opportunity',
        icon: 'mdi-pencil-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'crm-opportunity-detail') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'opportunity-detail',
        recordId: id,
        title: 'Opportunity',
        icon: 'mdi-handshake-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'crm-activities') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'activities',
        title: 'Activities',
        icon: 'mdi-calendar-check-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'crm-stages') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'stages',
        title: 'Stages',
        icon: 'mdi-tune-variant',
        path: to.fullPath,
      });
    } else if (to.name === 'purchase-overview') {
      moduleRegistry.setActiveModule('purchase');
      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'overview',
        title: 'Overview',
        icon: 'mdi-view-dashboard-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'purchase-rfqs') {
      moduleRegistry.setActiveModule('purchase');
      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'rfqs',
        title: 'Requests for Quotation',
        icon: 'mdi-file-document-edit-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'purchase-orders') {
      moduleRegistry.setActiveModule('purchase');
      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'orders',
        title: 'Purchase Orders',
        icon: 'mdi-clipboard-check-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'purchase-order-new') {
      moduleRegistry.setActiveModule('purchase');
      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'order-new',
        title: 'New RFQ',
        icon: 'mdi-plus-circle-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'purchase-order-edit') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('purchase');
      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'order-edit',
        recordId: id,
        title: 'Edit RFQ',
        icon: 'mdi-file-edit-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'purchase-order-detail') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('purchase');
      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'order-detail',
        recordId: id,
        title: id ? id : 'Purchase Order',
        icon: 'mdi-truck-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'purchase-pricelists') {
      moduleRegistry.setActiveModule('purchase');
      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'pricelists',
        title: 'Vendor Pricelists',
        icon: 'mdi-tag-multiple-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'purchase-comparison') {
      const groupId = (to.params.groupId as string) || '';
      moduleRegistry.setActiveModule('purchase');
      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'comparison',
        recordId: groupId,
        title: 'Compare Vendor Prices',
        icon: 'mdi-scale-balance',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.meta.tab) {
      // Declarative tabs (Inventory). Filtered list views get their own tab per filter.
      const tab = to.meta.tab as { viewId: string; title: string; icon: string };
      const moduleId = (to.meta.moduleId as string) || 'workspace';
      const query = new URLSearchParams(to.query as Record<string, string>).toString();
      moduleRegistry.setActiveModule(moduleId);
      workspaceStore.openTab({
        moduleId,
        viewId: tab.viewId,
        recordId: (to.params.id as string) || query || undefined,
        title: tab.title,
        icon: tab.icon,
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'system-health') {
      moduleRegistry.setActiveModule('workspace');
      workspaceStore.openTab({
        moduleId: 'workspace',
        viewId: 'health',
        title: 'System Status',
        icon: 'mdi-heart-pulse',
        path: to.fullPath,
      });
    }
  }
}

export default router;
