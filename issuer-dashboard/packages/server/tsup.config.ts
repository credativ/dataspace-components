// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from 'tsup';

// Bundle the server (and the workspace-local @issuer-dashboard/shared package)
// into a single ESM file so the runtime image needs no workspace symlinks or a
// build of the shared package. Native deps (pg, bcryptjs) stay external.
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  noExternal: [/@issuer-dashboard\/shared/],
});
