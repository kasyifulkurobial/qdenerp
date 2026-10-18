import { createRouter, createWebHistory } from 'vue-router';
import DesktopWorkspace from '@/views/DesktopWorkspace.vue';
import SystemHealthView from '@/views/SystemHealthView.vue';

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'workspace',
      component: DesktopWorkspace,
    },
    {
      path: '/system/health',
      name: 'system-health',
      component: SystemHealthView,
    },
    {
      path: '/system/overview',
      name: 'system-overview',
      component: DesktopWorkspace,
    },
    {
      path: '/system/modules',
      name: 'system-modules',
      component: SystemHealthView,
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
});

export default router;
