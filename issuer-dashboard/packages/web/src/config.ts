// SPDX-License-Identifier: Apache-2.0

import axios from 'axios';

declare global {
  interface Window {
    __BASE_PATH__?: string;
  }
}

// The server injects the runtime BASE_PATH; the dev server leaves the token, in
// which case we fall back to root.
const raw = window.__BASE_PATH__ ?? '';
export const BASE_PATH = raw.includes('__') ? '' : raw;

export const api = axios.create({
  baseURL: `${BASE_PATH}/api`,
  withCredentials: true,
});
