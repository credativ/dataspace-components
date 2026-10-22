// SPDX-License-Identifier: Apache-2.0

// Validated categorical palette (dataviz skill reference instance). Fixed slot
// order is the CVD-safety mechanism — do not reorder. Light/dark are the same
// eight hues stepped for each surface.
const CATEGORICAL_LIGHT = ['#2a78d6', '#1baf7a', '#eda100', '#008300', '#4a3aa7', '#e34948', '#e87ba4', '#eb6834'];
const CATEGORICAL_DARK = ['#3987e5', '#199e70', '#c98500', '#008300', '#9085e9', '#e66767', '#d55181', '#d95926'];

/** Single sequential hue (blue) for magnitude bars — one per mode. */
export const PRIMARY_HUE = { light: '#2a78d6', dark: '#3987e5' };

// Stable slot assignment for the common EDC transfer-process states, so a given
// state always gets the same color regardless of which others are present
// ("color follows the entity, never its rank"). Unknown states fall back to a
// deterministic hash over the remaining slots.
const STATE_SLOT: Record<string, number> = {
  STARTED: 0,
  REQUESTED: 1,
  SUSPENDED: 2,
  PROVISIONING: 3,
  COMPLETED: 3,
  DEPROVISIONED: 4,
  TERMINATED: 5,
  ERROR: 5,
  PROVISIONED: 6,
  INITIAL: 7,
};

function hashSlot(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % 8;
}

export function transferStateColor(state: string, scheme: 'light' | 'dark'): string {
  const slot = STATE_SLOT[state] ?? hashSlot(state);
  return (scheme === 'dark' ? CATEGORICAL_DARK : CATEGORICAL_LIGHT)[slot]!;
}
