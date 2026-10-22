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
  IconAdjustments,
  IconArrowsExchange,
  IconBookmarks,
  IconCertificate,
  IconContract,
  IconDatabase,
  IconGavel,
  IconFileCertificate,
  IconFingerprint,
  IconGauge,
  IconId,
  IconLicense,
  IconListDetails,
  IconLogout,
  IconMoon,
  IconSettings,
  IconSun,
  IconTemplate,
  IconUsers,
  IconWorld,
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
  { to: '/assets', label: 'Assets', icon: <IconDatabase size={18} />, section: 'Provider' },
  { to: '/policies', label: 'Policies', icon: <IconLicense size={18} />, section: 'Provider' },
  { to: '/contracts', label: 'Contract Definitions', icon: <IconContract size={18} />, section: 'Provider' },
  { to: '/catalog', label: 'Catalog', icon: <IconWorld size={18} />, section: 'Consumer' },
  { to: '/negotiations', label: 'Negotiations', icon: <IconGavel size={18} />, section: 'Consumer' },
  { to: '/agreements', label: 'My Agreements', icon: <IconBookmarks size={18} />, section: 'Consumer' },
  { to: '/contract-agreements', label: 'Connector Agreements', icon: <IconFileCertificate size={18} />, section: 'Consumer' },
  { to: '/transfer', label: 'Transfer', icon: <IconArrowsExchange size={18} />, section: 'Consumer' },
  { to: '/transfer-processes', label: 'Transfer Processes', icon: <IconListDetails size={18} />, section: 'Consumer' },
  { to: '/identityhub/participants', label: 'Participants', icon: <IconId size={18} />, section: 'IdentityHub' },
  { to: '/identityhub/credentials', label: 'Credentials', icon: <IconCertificate size={18} />, section: 'IdentityHub' },
  { to: '/identityhub/dids', label: 'DID Documents', icon: <IconFingerprint size={18} />, section: 'IdentityHub' },
  { to: '/identityhub/templates', label: 'Request Templates', icon: <IconTemplate size={18} />, section: 'IdentityHub' },
  { to: '/identityhub', label: 'IdentityHub Config', icon: <IconAdjustments size={18} />, section: 'IdentityHub' },
  { to: '/users', label: 'Users', icon: <IconUsers size={18} />, section: 'Admin' },
  { to: '/settings', label: 'Settings', icon: <IconSettings size={18} />, section: 'Admin' },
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
                // The dark wordmark needs a light backing on the dark header;
                // keeps the brand colours intact instead of inverting them.
                background: computedColorScheme === 'dark' ? '#ffffff' : 'transparent',
                padding: computedColorScheme === 'dark' ? '3px 7px' : 0,
                borderRadius: 6,
              }}
            >
              <img src={`${BASE_PATH}/credativ-logo.png`} alt="credativ" style={{ height: 22, width: 'auto', display: 'block' }} />
            </div>
            <Text fw={700} visibleFrom="xs">
              EDC Dashboard
            </Text>
          </Group>
          <Group>
            <Text size="sm" c="dimmed">
              {user.name}
            </Text>
            <Tooltip label={computedColorScheme === 'dark' ? 'Light mode' : 'Dark mode'}>
              <ActionIcon
                variant="default"
                size="lg"
                onClick={toggleColorScheme}
                aria-label="Toggle color scheme"
              >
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
                  end={item.to === '/' || item.to === '/identityhub'}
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
