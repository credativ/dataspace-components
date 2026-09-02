import { Card, createTheme, type MantineColorsTuple } from '@mantine/core';

// credativ brand red (mark ≈ #e2001a) as a 10-step Mantine scale (0 = lightest).
const credativ: MantineColorsTuple = [
  '#ffe9e9',
  '#ffd0cf',
  '#fba7a3',
  '#f77b74',
  '#f4564c',
  '#f23f32',
  '#e2001a', // 6 — primary
  '#c60017',
  '#a30013',
  '#7f000e',
];

export const theme = createTheme({
  primaryColor: 'credativ',
  primaryShade: { light: 6, dark: 6 },
  colors: { credativ },
  defaultRadius: 'md',
  fontFamily:
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji"',
  headings: { fontWeight: '700' },
  components: {
    // Cards carry a border + consistent radius everywhere; pages no longer need
    // to repeat `withBorder`.
    Card: Card.extend({ defaultProps: { withBorder: true, radius: 'md' } }),
  },
});
