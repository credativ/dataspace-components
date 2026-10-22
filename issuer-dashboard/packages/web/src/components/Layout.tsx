// SPDX-License-Identifier: Apache-2.0

import {
  ActionIcon,
  AppShell,
  Burger,
  Button,
  Center,
  Group,
  Loader,
  NavLink,
  ScrollArea,
  Text,
  Tooltip,
  useComputedColorScheme,
  useMantineColorScheme,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import {
  IconCertificate,
  IconClipboardCheck,
  IconFileText,
  IconGauge,
  IconId,
  IconLicense,
  IconLogout,
  IconMoon,
  IconSettings,
  IconSun,
  IconUsers,
} from '@tabler/icons-react';
import { NavLink as RouterNavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { BASE_PATH } from '../config';

interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  section?: string;
}

const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: <IconGauge size={18} /> },
  { to: '/issuers', label: 'Issuers', icon: <IconId size={18} />, section: 'Issuer Service' },
  { to: '/attestations', label: 'Attestation Definitions', icon: <IconClipboardCheck size={18} />, section: 'Issuer Service' },
  { to: '/credential-definitions', label: 'Credential Definitions', icon: <IconLicense size={18} />, section: 'Issuer Service' },
  { to: '/holders', label: 'Holders', icon: <IconUsers size={18} />, section: 'Issuer Service' },
  { to: '/issued-credentials', label: 'Issued Credentials', icon: <IconCertificate size={18} />, section: 'Issuer Service' },
  { to: '/definitions', label: 'Definition Templates', icon: <IconFileText size={18} />, section: 'Issuer Service' },
  { to: '/users', label: 'Users', icon: <IconUsers size={18} />, section: 'Admin' },
  { to: '/config', label: 'Issuer Config', icon: <IconSettings size={18} />, section: 'Admin' },
];

export function Layout() {
  const [opened, { toggle }] = useDisclosure();
  const { user, isLoading, logout } = useAuth();
  const location = useLocation();
  const { setColorScheme } = useMantineColorScheme();
  const computedColorScheme = useComputedColorScheme('light', { getInitialValueInEffect: true });
  const toggleColorScheme = () => setColorScheme(computedColorScheme === 'dark' ? 'light' : 'dark');

  if (isLoading) {
    return (
      <Center h="100vh">
        <Loader />
      </Center>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  let lastSection: string | undefined;

  return (
    <AppShell
      header={{ height: 56 }}
      navbar={{ width: 260, breakpoint: 'sm', collapsed: { mobile: !opened } }}
      padding="md"
    >
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between">
          <Group gap="sm">
            <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" />
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                // The dark wordmark needs a light backing on the dark header.
                background: computedColorScheme === 'dark' ? '#ffffff' : 'transparent',
                padding: computedColorScheme === 'dark' ? '3px 7px' : 0,
                borderRadius: 6,
              }}
            >
              <img src={`${BASE_PATH}/credativ-logo.png`} alt="credativ" style={{ height: 22, width: 'auto', display: 'block' }} />
            </div>
            <Text fw={700} visibleFrom="xs">
              Issuer Dashboard
            </Text>
          </Group>
          <Group>
            <Text size="sm" c="dimmed">
              {user.name}
            </Text>
            <Tooltip label={computedColorScheme === 'dark' ? 'Light mode' : 'Dark mode'}>
              <ActionIcon variant="default" size="lg" onClick={toggleColorScheme} aria-label="Toggle color scheme">
                {computedColorScheme === 'dark' ? <IconSun size={18} /> : <IconMoon size={18} />}
              </ActionIcon>
            </Tooltip>
            <Button size="xs" variant="light" leftSection={<IconLogout size={16} />} onClick={() => void logout()}>
              Logout
            </Button>
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="xs">
        <ScrollArea>
          {NAV.map((item) => {
            const showSection = item.section && item.section !== lastSection;
            lastSection = item.section;
            return (
              <div key={item.to}>
                {showSection && (
                  <Text size="xs" c="dimmed" tt="uppercase" fw={700} mt="sm" mb={4} px="sm">
                    {item.section}
                  </Text>
                )}
                <NavLink
                  component={RouterNavLink}
                  to={item.to}
                  end={item.to === '/'}
                  label={item.label}
                  leftSection={item.icon}
                  onClick={() => opened && toggle()}
                />
              </div>
            );
          })}
        </ScrollArea>
      </AppShell.Navbar>

      <AppShell.Main>
        <Outlet />
      </AppShell.Main>
    </AppShell>
  );
}
