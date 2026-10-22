// SPDX-License-Identifier: Apache-2.0

import { Textarea, type TextareaProps } from '@mantine/core';

interface JsonEditorProps extends Omit<TextareaProps, 'value' | 'onChange' | 'styles'> {
  value: string;
  /** Called with the raw text on every edit. */
  onChange: (value: string) => void;
}

/**
 * Autosizing monospace textarea for raw JSON/JSON-LD editing. Centralizes the
 * `styles={{ input: { fontFamily: 'monospace' } }}` pattern that recurred across
 * the asset/policy/template editors.
 */
export function JsonEditor({ value, onChange, minRows = 8, autosize = true, ...rest }: JsonEditorProps) {
  return (
    <Textarea
      autosize={autosize}
      minRows={minRows}
      value={value}
      onChange={(e) => onChange(e.currentTarget.value)}
      styles={{ input: { fontFamily: 'monospace' } }}
      {...rest}
    />
  );
}
