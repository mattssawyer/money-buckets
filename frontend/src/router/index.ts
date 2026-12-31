import { createRouter, createWebHistory } from 'vue-router'
import HomePage from '../views/HomePage.vue'
import { lastActivityList } from '../activityList'
import { installSheetHistory } from '../sheetHistory'

declare module 'vue-router' {
  interface RouteMeta {
    /** Shown to everyone, signed in or not. */
    public?: boolean
    /** One of the app's own pages, kept inside the sidebar or tab bar. */
    framed?: boolean
  }
}

// A step for an open sheet doesn't outlive a reload, which closes the sheet.
if (window.history.state?.sheet) {
  window.history.replaceState({ ...window.history.state, sheet: undefined }, '')
}

// One page, so its account and place are kept between the two lists.
const activityPage = () => import('../views/ActivityPage.vue')

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'home', component: HomePage, meta: { framed: true } },
    {
      path: '/transactions',
      name: 'transactions',
      component: activityPage,
      meta: { framed: true },
    },
    { path: '/recurring', name: 'recurring', component: activityPage, meta: { framed: true } },
    // Where both lists used to be.
    { path: '/activity', redirect: () => ({ name: lastActivityList.value, query: {} }) },
    {
      path: '/welcome',
      name: 'welcome',
      component: () => import('../views/WelcomePage.vue'),
    },
    {
      path: '/spending-plan',
      name: 'spending-plan',
      component: () => import('../views/SpendingPlanPage.vue'),
      meta: { framed: true },
    },
    {
      path: '/accounts',
      name: 'accounts',
      component: () => import('../views/AccountsPage.vue'),
      meta: { framed: true },
    },
    {
      path: '/investments',
      name: 'investments',
      component: () => import('../views/InvestmentsPage.vue'),
      meta: { framed: true },
    },
    {
      path: '/settings',
      name: 'settings',
      component: () => import('../views/SettingsPage.vue'),
      meta: { framed: true },
    },
    {
      path: '/login',
      name: 'login',
      component: () => import('../views/LoginPage.vue'),
      meta: { public: true },
    },
    {
      path: '/privacy',
      name: 'privacy',
      component: () => import('../views/PrivacyPage.vue'),
      meta: { public: true },
    },
    {
      path: '/terms',
      name: 'terms',
      component: () => import('../views/TermsPage.vue'),
      meta: { public: true },
    },
  ],
})

installSheetHistory(router)

export default router
