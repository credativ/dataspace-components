// SPDX-License-Identifier: Apache-2.0

import { createBrowserRouter, type RouteObject } from 'react-router-dom';
import { Layout } from './components/Layout';
import { RouteError } from './components/RouteError';
import { AgreementsPage } from './pages/AgreementsPage';
import { AssetsPage } from './pages/AssetsPage';
import { CatalogPage } from './pages/CatalogPage';
import { ContractAgreementsPage } from './pages/ContractAgreementsPage';
import { ContractNegotiationsPage } from './pages/ContractNegotiationsPage';
import { ContractsPage } from './pages/ContractsPage';
import { CreateAssetPage } from './pages/CreateAssetPage';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { PoliciesPage } from './pages/PoliciesPage';
import { SettingsPage } from './pages/SettingsPage';
import { TransferPage } from './pages/TransferPage';
import { TransferProcessesPage } from './pages/TransferProcessesPage';
import { UsersPage } from './pages/UsersPage';
import { CredentialsPage } from './pages/identityhub/CredentialsPage';
import { DidsPage } from './pages/identityhub/DidsPage';
import { IdentityHubConfigPage } from './pages/identityhub/IdentityHubConfigPage';
import { ParticipantsPage } from './pages/identityhub/ParticipantsPage';
import { TemplatesPage } from './pages/identityhub/TemplatesPage';

const routes: RouteObject[] = [
  { path: '/login', element: <LoginPage />, errorElement: <RouteError /> },
  {
    path: '/',
    element: <Layout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'assets', element: <AssetsPage /> },
      { path: 'assets/create', element: <CreateAssetPage /> },
      { path: 'policies', element: <PoliciesPage /> },
      { path: 'contracts', element: <ContractsPage /> },
      { path: 'catalog', element: <CatalogPage /> },
      { path: 'negotiations', element: <ContractNegotiationsPage /> },
      { path: 'agreements', element: <AgreementsPage /> },
      { path: 'contract-agreements', element: <ContractAgreementsPage /> },
      { path: 'transfer', element: <TransferPage /> },
      { path: 'transfer-processes', element: <TransferProcessesPage /> },
      { path: 'users', element: <UsersPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'identityhub', element: <IdentityHubConfigPage /> },
      { path: 'identityhub/participants', element: <ParticipantsPage /> },
      { path: 'identityhub/credentials', element: <CredentialsPage /> },
      { path: 'identityhub/dids', element: <DidsPage /> },
      { path: 'identityhub/templates', element: <TemplatesPage /> },
    ],
  },
];

export function createRouter(basename: string) {
  return createBrowserRouter(routes, { basename });
}
