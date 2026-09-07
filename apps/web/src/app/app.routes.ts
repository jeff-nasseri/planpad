import { Routes } from '@angular/router';
import { authGuard, loginGuard } from './core/auth.guard';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [loginGuard],
    loadComponent: () => import('./features/login/login').then((m) => m.Login),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./layout/shell/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard),
      },
      {
        path: 'routines',
        loadComponent: () => import('./features/routines/routines').then((m) => m.Routines),
      },
      {
        path: 'habits',
        loadComponent: () => import('./features/habits/habits').then((m) => m.Habits),
      },
      {
        path: 'goals',
        loadComponent: () => import('./features/goals/goals').then((m) => m.Goals),
      },
      {
        path: 'timeline',
        loadComponent: () => import('./features/timeline/timeline').then((m) => m.Timeline),
      },
      {
        path: 'weeks/:id',
        loadComponent: () => import('./features/week-detail/week-detail').then((m) => m.WeekDetail),
      },
      {
        path: 'costs',
        loadComponent: () => import('./features/costs/costs').then((m) => m.Costs),
      },
      {
        path: 'costs/:year/:month',
        loadComponent: () => import('./features/costs/month-costs').then((m) => m.MonthCosts),
      },
      {
        path: 'backlog',
        loadComponent: () => import('./features/backlog/backlog').then((m) => m.Backlog),
      },
      {
        path: 'ideas',
        loadComponent: () => import('./features/ideas/ideas').then((m) => m.Ideas),
      },
      {
        path: 'reminders',
        loadComponent: () => import('./features/reminders/reminders').then((m) => m.Reminders),
      },
      {
        path: 'burnout',
        loadComponent: () => import('./features/burnout/burnout').then((m) => m.Burnout),
      },
      {
        path: 'fun',
        loadComponent: () => import('./features/fun/fun').then((m) => m.Fun),
      },
      {
        path: 'health',
        loadComponent: () => import('./features/health/health').then((m) => m.Health),
      },
      {
        path: 'pages',
        loadComponent: () => import('./features/pages/pages').then((m) => m.Pages),
      },
      {
        path: 'pages/:id',
        loadComponent: () => import('./features/pages/pages').then((m) => m.Pages),
      },
      {
        path: 'calendar',
        loadComponent: () => import('./features/calendar/calendar').then((m) => m.Calendar),
      },
      {
        path: 'security',
        loadComponent: () => import('./features/security/security').then((m) => m.Security),
      },
      {
        path: 'settings',
        loadComponent: () => import('./features/settings/settings').then((m) => m.Settings),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
