import { createBrowserRouter } from 'react-router-dom'
import { lazy, Suspense, type ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { MainLayout } from '@/components/layout/MainLayout'
import { ProtectedRoute } from '@/components/ProtectedRoute'
const LandingPage = lazy(() => import('@/pages/LandingPage').then((m) => ({ default: m.LandingPage })))
const LoginPage = lazy(() => import('@/pages/auth/LoginPage').then((m) => ({ default: m.LoginPage })))
const DashboardPage = lazy(() => import('@/pages/member/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const AccountsPage = lazy(() => import('@/pages/member/AccountsPage').then((m) => ({ default: m.AccountsPage })))
const CategoriesPage = lazy(() => import('@/pages/member/CategoriesPage').then((m) => ({ default: m.CategoriesPage })))
const TransactionsPage = lazy(() => import('@/pages/member/TransactionsPage').then((m) => ({ default: m.TransactionsPage })))
const BudgetsPage = lazy(() => import('@/pages/member/BudgetsPage').then((m) => ({ default: m.BudgetsPage })))
const GoalsPage = lazy(() => import('@/pages/member/GoalsPage').then((m) => ({ default: m.GoalsPage })))
const DebtsPage = lazy(() => import('@/pages/member/DebtsPage').then((m) => ({ default: m.DebtsPage })))
const DebtDetailPage = lazy(() => import('@/pages/member/DebtDetailPage').then((m) => ({ default: m.DebtDetailPage })))
const ReportsPage = lazy(() => import('@/pages/member/ReportsPage').then((m) => ({ default: m.ReportsPage })))
const SavingsPage = lazy(() => import('@/pages/member/SavingsPage').then((m) => ({ default: m.SavingsPage })))
const DailyWalletsPage = lazy(() => import('@/pages/member/DailyWalletsPage').then((m) => ({ default: m.DailyWalletsPage })))
const SettingsPage = lazy(() => import('@/pages/member/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const AdminDashboardPage = lazy(() => import('@/pages/admin/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })))
const AdminUsersPage = lazy(() => import('@/pages/admin/AdminUsersPage').then((m) => ({ default: m.AdminUsersPage })))
const AdminDefaultCategoriesPage = lazy(() => import('@/pages/admin/AdminDefaultCategoriesPage').then((m) => ({ default: m.AdminDefaultCategoriesPage })))
const AdminConfigPage = lazy(() => import('@/pages/admin/AdminConfigPage').then((m) => ({ default: m.AdminConfigPage })))
const AdminStatsPage = lazy(() => import('@/pages/admin/AdminStatsPage').then((m) => ({ default: m.AdminStatsPage })))
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })))
const ErrorPage = lazy(() => import('@/pages/ErrorPage').then((m) => ({ default: m.ErrorPage })))
const LegalPage = lazy(() => import('@/pages/LegalPage').then((m) => ({ default: m.LegalPage })))

const renderPage = (page: ReactNode) => (
  <Suspense fallback={<div className="mx-auto w-full max-w-5xl space-y-4 p-4" aria-busy="true"><Skeleton className="h-8 w-48" /><Skeleton className="h-40 w-full rounded-2xl" /><Skeleton className="h-56 w-full rounded-2xl" /></div>}>
    {page}
  </Suspense>
)

export const router = createBrowserRouter([
  {
    path: '/',
    element: renderPage(<LandingPage />),
    errorElement: renderPage(<ErrorPage />),
  },
  {
    path: '/intro',
    element: renderPage(<LandingPage />),
    errorElement: renderPage(<ErrorPage />),
  },
  {
    path: '/login',
    element: renderPage(<LoginPage initialMode="login" />),
    errorElement: renderPage(<ErrorPage />),
  },
  {
    path: '/register',
    element: renderPage(<LoginPage initialMode="register" />),
    errorElement: renderPage(<ErrorPage />),
  },
  {
    path: '/terms',
    element: renderPage(<LegalPage document="terms" />),
    errorElement: renderPage(<ErrorPage />),
  },
  {
    path: '/privacy',
    element: renderPage(<LegalPage document="privacy" />),
    errorElement: renderPage(<ErrorPage />),
  },
  {
    element: renderPage(<ProtectedRoute />),
    errorElement: renderPage(<ErrorPage />),
    children: [
      {
        element: renderPage(<MainLayout />),
        children: [
          {
            path: 'dashboard',
            element: renderPage(<DashboardPage />),
          },
          {
            path: 'transactions',
            element: renderPage(<TransactionsPage />),
          },
          {
            path: 'budgets',
            element: renderPage(<BudgetsPage />),
          },
          {
            path: 'accounts',
            element: renderPage(<AccountsPage />),
          },
          {
            path: 'categories',
            element: renderPage(<CategoriesPage />),
          },
          {
            path: 'goals',
            element: renderPage(<GoalsPage />),
          },
          {
            path: 'debts',
            element: renderPage(<DebtsPage />),
          },
          {
            path: 'savings',
            element: renderPage(<SavingsPage />),
          },
          {
            path: 'daily-wallets',
            element: renderPage(<DailyWalletsPage />),
          },
          {
            path: 'debts/:debtId',
            element: renderPage(<DebtDetailPage />),
          },
          {
            path: 'reports',
            element: renderPage(<ReportsPage />),
          },
          {
            path: 'settings',
            element: renderPage(<SettingsPage />),
          },
          // Route Quản trị (Admin)
          {
            element: renderPage(<ProtectedRoute requiredRole="admin" />),
            children: [
              {
                path: 'admin',
                element: renderPage(<AdminDashboardPage />),
              },
              {
                path: 'admin/users',
                element: renderPage(<AdminUsersPage />),
              },
              {
                path: 'admin/default-categories',
                element: renderPage(<AdminDefaultCategoriesPage />),
              },
              {
                path: 'admin/config',
                element: renderPage(<AdminConfigPage />),
              },
              {
                path: 'admin/stats',
                element: renderPage(<AdminStatsPage />),
              },
            ],
          },
        ],
      },
    ],
  },
  {
    path: '*',
    element: renderPage(<NotFoundPage />),
  },
], {
  future: {
    v7_relativeSplatPath: true,
  },
})
