// SPDX-License-Identifier: Apache-2.0

import { notifications } from '@mantine/notifications';
import { AxiosError } from 'axios';

export function notifySuccess(message: string, title = 'Success') {
  notifications.show({ title, message, color: 'green' });
}

export function notifyError(message: string, title = 'Error') {
  notifications.show({ title, message, color: 'red' });
}

/** Best-effort extraction of a human-readable message from an unknown error. */
export function errorMessage(e: unknown): string {
  if (e instanceof AxiosError) {
    const data = e.response?.data as { message?: string; detail?: unknown } | undefined;
    if (data?.message) return data.message;
    if (typeof data?.detail === 'string') return data.detail;
    if (data?.detail) return JSON.stringify(data.detail);
    return e.message;
  }
  if (e instanceof Error) return e.message;
  return String(e);
}
