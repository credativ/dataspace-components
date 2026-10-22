// SPDX-License-Identifier: Apache-2.0

import {
  Alert,
  Badge,
  Button,
  Card,
  Divider,
  Grid,
  Group,
  Modal,
  Select,
  SimpleGrid,
  Stack,
  Text,
  ThemeIcon,
  TextInput,
} from '@mantine/core';
import { IconArrowRight, IconCircleCheck, IconLink, IconSearch } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ApiResult } from '@edc-dashboard/shared';
import { edcApi } from '../api';
import { JsonViewer } from '../components/JsonViewer';
import { PageHeader } from '../components/PageHeader';
import { RequestTraces } from '../components/RequestTraces';
import { toArray, type EdcRecord } from '../lib/edc';
import { errorMessage, notifyError, notifySuccess } from '../lib/notify';

const LS_DID = 'catalog.counterPartyDid';
const LS_ADDRESS = 'catalog.connectorAddress';

/** A numbered step heading — the catalog request is a real sequence (resolve an
 *  endpoint, then fetch), so the ordering is signposted rather than left implicit. */
function Step({ n, title, hint }: { n: number; title: string; hint?: string }) {
  return (
    <Group gap="xs" align="center" wrap="nowrap">
      <ThemeIcon size={22} radius="xl" variant="filled">
        <Text size="xs" fw={700}>
          {n}
        </Text>
      </ThemeIcon>
      <div>
        <Text fw={600} size="sm">
          {title}
        </Text>
        {hint && (
          <Text size="xs" c="dimmed">
            {hint}
          </Text>
        )}
      </div>
    </Group>
  );
}

function firstDistributionEndpoint(dataset: EdcRecord): string {
  const dist = toArray(dataset['dcat:distribution'])[0] as EdcRecord | undefined;
  const accessService = (dist?.['dcat:accessService'] ?? {}) as EdcRecord;
  return String(accessService['dcat:endpointURL'] ?? '');
}

export function CatalogPage() {
  const navigate = useNavigate();
  const [did, setDid] = useState(localStorage.getItem(LS_DID) ?? '');
  const [address, setAddress] = useState(localStorage.getItem(LS_ADDRESS) ?? '');
  const [endpoints, setEndpoints] = useState<string[]>([]);

  const [catalog, setCatalog] = useState<ApiResult | null>(null);
  const [participantId, setParticipantId] = useState('');

  const [selected, setSelected] = useState<EdcRecord | null>(null);
  const [offerIdx, setOfferIdx] = useState(0);

  /* --- DID resolve --- */
  const resolve = useMutation({
    mutationFn: () => edcApi.resolveDid(did.trim()),
    onSuccess: (doc: { service?: Array<{ type: string; serviceEndpoint: string }> }) => {
      const eps = (doc.service ?? []).filter((s) => s.type === 'ProtocolEndpoint').map((s) => s.serviceEndpoint);
      if (eps.length === 0) {
        notifyError('The DID document contains no ProtocolEndpoint service.', 'No endpoint found');
        return;
      }
      setEndpoints(eps);
      if (eps.length === 1) setAddress(eps[0]!);
      notifySuccess(`Resolved ${eps.length} protocol endpoint(s)`);
    },
    onError: (e) => notifyError(errorMessage(e), 'DID resolution failed'),
  });

  /* --- fetch catalog --- */
  const search = useMutation({
    mutationFn: () => {
      localStorage.setItem(LS_DID, did);
      localStorage.setItem(LS_ADDRESS, address);
      return edcApi.fetchCatalog({ address, counterPartyId: did || undefined });
    },
    onSuccess: (res) => {
      setCatalog(res);
      setParticipantId(String((res.data as EdcRecord)?.['dspace:participantId'] ?? did));
      if (res.status !== 200) notifyError(res.message ?? 'Failed to fetch catalog');
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const datasets = useMemo(() => toArray((catalog?.data as EdcRecord)?.['dcat:dataset']), [catalog]);

  const offers = useMemo(() => (selected ? toArray(selected['odrl:hasPolicy']) : []), [selected]);
  const currentOffer = offers[offerIdx];

  /* --- negotiate --- */
  const negotiate = useMutation({
    mutationFn: () => {
      if (!selected || !currentOffer) throw new Error('No offer selected');
      return edcApi.negotiate({
        asset: String(selected['@id'] ?? selected['id']),
        assigner: participantId,
        policyId: String(currentOffer['@id'] ?? ''),
        endpoint: firstDistributionEndpoint(selected),
        fullPolicy: JSON.stringify(currentOffer),
        description: String(selected['description'] ?? ''),
      });
    },
    onSuccess: (res) => {
      // Keep the modal open on success so the operator sees the "next step"
      // affordance (the agreement now lives under Contract Agreements).
      if (res.status === 200) notifySuccess(res.message ?? 'Negotiation finalized');
      else notifyError(res.message ?? 'Negotiation failed');
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const openDataset = (d: EdcRecord) => {
    setSelected(d);
    setOfferIdx(0);
    negotiate.reset();
  };

  return (
    <Stack>
      <PageHeader title="Catalog Browser" description="Browse a counter-party's catalog and negotiate contracts." />

      <Card withBorder>
        <Stack gap="sm">
          <Step
            n={1}
            title="Determine the protocol endpoint"
            hint="Resolve a counter-party DID to its endpoint, or enter the address directly below."
          />
          <Group align="end" grow>
            <TextInput
              label="Counter-party DID"
              placeholder="did:web:..."
              value={did}
              onChange={(e) => setDid(e.currentTarget.value)}
            />
            <Button
              style={{ flexGrow: 0 }}
              variant="light"
              leftSection={<IconLink size={16} />}
              onClick={() => resolve.mutate()}
              loading={resolve.isPending}
              disabled={!did.trim()}
            >
              Resolve
            </Button>
          </Group>

          {endpoints.length > 0 && (
            <Select
              label="Resolved protocol endpoints"
              data={endpoints.map((e) => ({ value: e, label: e }))}
              value={address}
              onChange={(v) => v && setAddress(v)}
            />
          )}

          <Divider my={4} />

          <Step
            n={2}
            title="Fetch the catalog"
            hint={address ? undefined : 'Resolve or enter a protocol address above to enable this step.'}
          />
          <Group align="end" grow>
            <TextInput
              label="Counter-party protocol address"
              placeholder="https://host/api/dsp"
              value={address}
              onChange={(e) => setAddress(e.currentTarget.value)}
            />
            <Button
              style={{ flexGrow: 0 }}
              leftSection={<IconSearch size={16} />}
              onClick={() => search.mutate()}
              loading={search.isPending}
              disabled={!address}
            >
              Search
            </Button>
          </Group>
        </Stack>
      </Card>

      {catalog && catalog.status !== 200 && (
        <Alert color="red" title={`Catalog request failed (${catalog.status})`}>
          {catalog.message ?? 'The connector returned an error.'}
        </Alert>
      )}
      {catalog && catalog.status === 200 && datasets.length === 0 && (
        <Alert color="yellow">Catalog is empty.</Alert>
      )}

      {datasets.length > 0 && (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
          {datasets.map((d, i) => {
            const id = String(d['@id'] ?? d['id'] ?? `dataset-${i}`);
            return (
              <Card withBorder key={id}>
                <Text fw={600} style={{ wordBreak: 'break-all' }}>
                  {id}
                </Text>
                <Stack gap={2} mt="xs">
                  <Group gap="xs" wrap="nowrap">
                    <Text size="xs" c="dimmed" w={72}>
                      Type
                    </Text>
                    <Text size="sm">{String(d['@type'] ?? '—')}</Text>
                  </Group>
                  <Group gap="xs" wrap="nowrap">
                    <Text size="xs" c="dimmed" w={72}>
                      idShort
                    </Text>
                    <Text size="sm">{String(d['idShort'] ?? '—')}</Text>
                  </Group>
                  <Group gap="xs" wrap="nowrap">
                    <Text size="xs" c="dimmed" w={72}>
                      Asset type
                    </Text>
                    <Text size="sm">{String(d['asset_type'] ?? '—')}</Text>
                  </Group>
                </Stack>
                <Button mt="sm" size="xs" variant="light" onClick={() => openDataset(d)}>
                  View details
                </Button>
              </Card>
            );
          })}
        </SimpleGrid>
      )}

      {catalog?.requests && catalog.status !== 200 && <RequestTraces traces={catalog.requests} />}

      {/* Dataset detail + negotiate */}
      <Modal opened={!!selected} onClose={() => setSelected(null)} title="Dataset details" size="xl">
        {selected && (
          <Stack>
            <Grid>
              <Grid.Col span={6}>
                <Text size="xs" c="dimmed">
                  Asset ID
                </Text>
                <Text size="sm" style={{ wordBreak: 'break-all' }}>
                  {String(selected['@id'] ?? selected['id'])}
                </Text>
              </Grid.Col>
              <Grid.Col span={3}>
                <Text size="xs" c="dimmed">
                  Asset type
                </Text>
                <Text size="sm">{String(selected['asset_type'] ?? '—')}</Text>
              </Grid.Col>
              <Grid.Col span={3}>
                <Text size="xs" c="dimmed">
                  idShort
                </Text>
                <Text size="sm">{String(selected['idShort'] ?? '—')}</Text>
              </Grid.Col>
              <Grid.Col span={6}>
                <Text size="xs" c="dimmed">
                  Provider (assigner)
                </Text>
                <Text size="sm" style={{ wordBreak: 'break-all' }}>
                  {participantId || '—'}
                </Text>
              </Grid.Col>
              <Grid.Col span={6}>
                <Text size="xs" c="dimmed">
                  Endpoint
                </Text>
                <Text size="sm" style={{ wordBreak: 'break-all' }}>
                  {firstDistributionEndpoint(selected) || '—'}
                </Text>
              </Grid.Col>
            </Grid>

            {selected['description'] != null && <Text size="sm">{String(selected['description'])}</Text>}

            {offers.length > 1 && (
              <Select
                label="Offer"
                data={offers.map((o, i) => ({ value: String(i), label: `Offer ${i + 1}: ${String(o['@id'] ?? '')}` }))}
                value={String(offerIdx)}
                onChange={(v) => setOfferIdx(Number(v ?? 0))}
              />
            )}

            {currentOffer && (
              <div>
                <Group gap="xs" mb={4}>
                  <Badge variant="light">policy: {String(currentOffer['@id'] ?? '')}</Badge>
                </Group>
                <Grid>
                  {(['odrl:permission', 'odrl:obligation', 'odrl:prohibition'] as const).map((k) => (
                    <Grid.Col span={4} key={k}>
                      <JsonViewer
                        label={k.replace('odrl:', '')}
                        value={currentOffer[k] ?? 'none'}
                        defaultOpen={false}
                        maxHeight={220}
                      />
                    </Grid.Col>
                  ))}
                </Grid>
              </div>
            )}

            {negotiate.data?.status === 200 && (
              <Alert color="green" icon={<IconCircleCheck size={18} />} title="Agreement negotiated">
                <Group justify="space-between" wrap="nowrap">
                  <Text size="sm">The contract agreement is now available on the connector.</Text>
                  <Button
                    size="xs"
                    variant="light"
                    rightSection={<IconArrowRight size={14} />}
                    onClick={() => navigate('/contract-agreements')}
                  >
                    View in Contract Agreements
                  </Button>
                </Group>
              </Alert>
            )}

            <Group justify="flex-end">
              <Button variant="default" onClick={() => setSelected(null)}>
                Close
              </Button>
              <Button loading={negotiate.isPending} onClick={() => negotiate.mutate()} disabled={!currentOffer}>
                Negotiate
              </Button>
            </Group>

            {negotiate.data?.requests && <RequestTraces traces={negotiate.data.requests} />}
          </Stack>
        )}
      </Modal>
    </Stack>
  );
}
