// SPDX-License-Identifier: Apache-2.0

import { Card, NavLink, createTheme, type MantineColorsTuple } from '@mantine/core';

// credativ brand red (mark ≈ #e2001a) as a 10-step Mantine scale (0 = lightest).
// Kept as a brand accent (sidebar active state, focus on brand surfaces) — NOT
// as the primary action colour, so "go" is never confused with "danger"/error,
// which own red exclusively (delete buttons, error alerts).
const credativ: MantineColorsTuple = [
  '#ffe9e9',
  '#ffd0cf',
  '#fba7a3',
  '#f77b74',
  '#f4564c',
  '#f23f32',
  '#e2001a', // 6 — brand
  '#c60017',
  '#a30013',
  '#7f000e',
];

// Calm blue as the primary *action* colour (buttons, links, focus). Distinct
// from both brand red and the red danger scale, so primary and destructive
// actions are never told apart by hue alone.
const action: MantineColorsTuple = [
  '#e7f5ff',
  '#d0ebff',
  '#a5d8ff',
  '#74c0fc',
  '#4dabf7',
  '#339af0',
  '#228be6', // 6 — primary
  '#1c7ed6',
  '#1971c2',
  '#1864ab',
];

export const theme = createTheme({
  primaryColor: 'action',
  primaryShade: { light: 6, dark: 6 },
  colors: { credativ, action },
  defaultRadius: 'md',
  fontFamily:
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji"',
  headings: { fontWeight: '700' },
  components: {
    // Cards carry a border + consistent radius everywhere; pages no longer need
    // to repeat `withBorder`.
    Card: Card.extend({ defaultProps: { withBorder: true, radius: 'md' } }),
    // Sidebar keeps the brand identity: the active nav item is credativ red,
    // while primary buttons in the content area are the blue action colour.
    NavLink: NavLink.extend({ defaultProps: { color: 'credativ' } }),
  },
});
