// SPDX-License-Identifier: Apache-2.0

import { Button, Group, Text } from "@mantine/core";
import {
  IconPlayerPause,
  IconPlayerPlay,
  IconRefresh,
} from "@tabler/icons-react";

export function LastUpdated({
  at,
  label = "Last updated",
}: {
  at: number;
  label?: string;
}) {
  return (
    <Text size="xs" c="dimmed">
      {label}:{" "}
      {at ? (
        <time dateTime={new Date(at).toISOString()}>
          {new Date(at).toLocaleString()}
        </time>
      ) : (
        "Not yet successfully loaded"
      )}
    </Text>
  );
}

export function RefreshControls({
  seconds,
  paused,
  onToggle,
  onRefresh,
  fetching,
  label = "Refresh",
}: {
  seconds: number;
  paused: boolean;
  onToggle: () => void;
  onRefresh: () => void;
  fetching: boolean;
  label?: string;
}) {
  return (
    <Group gap="xs" wrap="wrap">
      <Text size="sm" c="dimmed" aria-live="polite">
        Auto-refresh: {paused ? "paused" : `every ${seconds} seconds`}
      </Text>
      <Button
        variant="default"
        size="xs"
        leftSection={
          paused ? <IconPlayerPlay size={14} /> : <IconPlayerPause size={14} />
        }
        onClick={onToggle}
      >
        {paused ? "Resume auto-refresh" : "Pause auto-refresh"}
      </Button>
      <Button
        variant="light"
        size="xs"
        leftSection={<IconRefresh size={14} />}
        onClick={onRefresh}
        loading={fetching}
      >
        {label}
      </Button>
    </Group>
  );
}
