import { useTabNavigation } from './useTabNavigation';

/**
 * Universal Master Data Navigation Composable
 * Provides standard, tab-aware navigation to Contacts and Products across all ERP modules.
 */
export function useMasterDataNavigation() {
  const openContacts = useTabNavigation('contacts');
  const openProducts = useTabNavigation('products');

  /**
   * Opens the contact/customer/vendor detail view in a dedicated workspace tab.
   */
  function openContact(id: string | null | undefined, name?: string | null) {
    if (!id) return;
    openContacts(
      `/contacts/${id}`,
      name || 'Contact',
      'mdi-card-account-phone-outline',
      'contact-detail',
      id,
    );
  }

  /**
   * Opens the product detail view in a dedicated workspace tab.
   */
  function openProduct(id: string | null | undefined, name?: string | null) {
    if (!id) return;
    openProducts(
      `/products/${id}`,
      name || 'Product',
      'mdi-package-variant-closed',
      'product-detail',
      id,
    );
  }

  return {
    openContact,
    openProduct,
  };
}
