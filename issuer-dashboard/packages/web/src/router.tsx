// SPDX-License-Identifier: Apache-2.0

import { createBrowserRouter, type RouteObject } from 'react-router-dom';
import { Layout } from './components/Layout';
import { RouteError } from './components/RouteError';
import { ConfigPage } from './pages/ConfigPage';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { UsersPage } from './pages/UsersPage';
import { AttestationsPage } from './pages/issuer/AttestationsPage';
import { CredentialDefinitionsPage } from './pages/issuer/CredentialDefinitionsPage';
import { DefinitionsPage } from './pages/issuer/DefinitionsPage';
import { HoldersPage } from './pages/issuer/HoldersPage';
import { IssuedCredentialsPage } from './pages/issuer/IssuedCredentialsPage';
import { IssuersPage } from './pages/issuer/IssuersPage';

const routes: RouteObject[] = [
  { path: '/login', element: <LoginPage />, errorElement: <RouteError /> },
  {
    path: '/',
    element: <Layout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'issuers', element: <IssuersPage /> },
      { path: 'attestations', element: <AttestationsPage /> },
      { path: 'credential-definitions', element: <CredentialDefinitionsPage /> },
      { path: 'holders', element: <HoldersPage /> },
      { path: 'issued-credentials', element: <IssuedCredentialsPage /> },
      { path: 'definitions', element: <DefinitionsPage /> },
      { path: 'users', element: <UsersPage /> },
      { path: 'config', element: <ConfigPage /> },
    ],
  },
];

export function createRouter(basename: string) {
  return createBrowserRouter(routes, { basename });
}
