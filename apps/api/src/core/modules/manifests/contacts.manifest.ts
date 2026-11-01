import { ModuleManifest } from '@nusa-erp/core-manifest';

export const contactsManifest: ModuleManifest = {
  id: 'contacts',
  name: 'Contacts',
  version: '1.0.0',
  summary: 'Central directory of customers, business partners and vendors',
  description: 'Manage the company address book, B2B/B2C customer profiles and business partner relationships in one place.',
  author: 'Nusa ERP Core Team',
  edition: 'community',
  category: 'core',
  sequence: 10,
  isCore: false,
  dependencies: [],
  capabilities: ['contacts.directory', 'contacts.customers', 'contacts.vendors', 'contacts.addresses'],
  icon: 'mdi-card-account-phone-outline',
  color: '#79A88B',
  permissions: [
    {
      code: 'contacts.read',
      name: 'View Contacts',
      description: 'View the contact list and contact details',
      category: 'Contacts',
    },
    {
      code: 'contacts.create',
      name: 'Create Contacts',
      description: 'Create new contacts (individual or company)',
      category: 'Contacts',
    },
    {
      code: 'contacts.update',
      name: 'Edit Contacts',
      description: 'Update contact profiles and addresses',
      category: 'Contacts',
    },
    {
      code: 'contacts.archive',
      name: 'Archive Contacts',
      description: 'Archive and restore contacts',
      category: 'Contacts',
    },
  ],
  navigation: [
    {
      id: 'contacts-directory',
      label: 'Contacts',
      icon: 'mdi-card-account-phone-outline',
      path: '/contacts',
      order: 10,
      permissions: ['contacts.read'],
    },
    {
      id: 'contacts-configuration',
      label: 'Configuration',
      icon: 'mdi-cog-outline',
      path: '/contacts/tags',
      order: 20,
      permissions: ['contacts.create'],
      children: [
        {
          id: 'contacts-tags',
          label: 'Contact Tags',
          icon: 'mdi-tag-multiple-outline',
          path: '/contacts/tags',
          order: 10,
          permissions: ['contacts.create'],
        },
      ],
    },
  ],
};
