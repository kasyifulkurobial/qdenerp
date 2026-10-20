export interface NavigationItem {
  id: string;
  label: string;
  icon: string;
  path: string;
  order: number;
  parentId?: string;
  permissions?: string[];
  badge?: {
    text: string;
    color?: string;
  };
  children?: NavigationItem[];
}

export type ContextualMenuItem = NavigationItem;
