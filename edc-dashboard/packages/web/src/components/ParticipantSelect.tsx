// SPDX-License-Identifier: Apache-2.0

import { Select } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { identityHubApi } from '../api';
import { extractParticipantId } from '../lib/identityhub';

interface Props {
  value: string | null;
  onChange: (value: string | null) => void;
}

/** Select a participant DID from the IdentityHub participants list. */
export function ParticipantSelect({ value, onChange }: Props) {
  const { data } = useQuery({ queryKey: ['identityhub', 'participants'], queryFn: identityHubApi.participants });
  const options = (Array.isArray(data) ? (data as Record<string, unknown>[]) : [])
    .map((p) => extractParticipantId(p))
    .filter((id) => id.length > 0)
    .map((id) => ({ value: id, label: id }));

  return (
    <Select
      label="Participant"
      placeholder="Select a participant DID"
      data={options}
      value={value}
      onChange={onChange}
      searchable
      nothingFoundMessage="No participants — create one first"
    />
  );
}
