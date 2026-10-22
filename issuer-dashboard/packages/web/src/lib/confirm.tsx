// SPDX-License-Identifier: Apache-2.0

import { Text } from '@mantine/core';
import { modals } from '@mantine/modals';

interface ConfirmDeleteOptions {
  /** Human-readable name of the thing being deleted (shown in the dialog). */
  item: string;
  /** What kind of object it is, e.g. "issuer", "attestation". Defaults to "item". */
  kind?: string;
  onConfirm: () => void;
}

/** Opens a red-accented confirmation modal before a destructive delete. */
export function confirmDelete({ item, kind = 'item', onConfirm }: ConfirmDeleteOptions): void {
  modals.openConfirmModal({
    title: `Delete ${kind}`,
    children: (
      <Text size="sm">
        Delete {kind} <b style={{ wordBreak: 'break-all' }}>{item}</b>? This cannot be undone.
      </Text>
    ),
    labels: { confirm: 'Delete', cancel: 'Cancel' },
    confirmProps: { color: 'red' },
    onConfirm,
  });
}
