// SPDX-License-Identifier: Apache-2.0

import {
  Anchor,
  Button,
  Card,
  Code,
  Collapse,
  Group,
  Modal,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Textarea,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { useDisclosure } from '@mantine/hooks';
import { IconChevronRight, IconCloudDownload, IconCode, IconDeviceFloppy, IconSend } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { edcApi, settingsApi } from '../api';
import { PageHeader } from '../components/PageHeader';
import { errorMessage, notifyError, notifySuccess } from '../lib/notify';

interface BaSyxItem {
  idShort: string;
  id: string;
  base64Id: string;
  description: string;
}

export function CreateAssetPage() {
  const navigate = useNavigate();
  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: settingsApi.get });

  const [basyxUrl, setBasyxUrl] = useState('');
  const [basyxItems, setBasyxItems] = useState<BaSyxItem[]>([]);
  const [fetching, setFetching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [advancedOpened, advancedHandlers] = useDisclosure(false);
  const [previewOpened, previewHandlers] = useDisclosure(false);
  const [previewJson, setPreviewJson] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [rawSubmitting, setRawSubmitting] = useState(false);

  const form = useForm({
    initialValues: {
      asset_name: '',
      base_url: '',
      asset_type: 'AAS',
      authorizationEndpoint: '',
      grant_type: 'client_credentials',
      clientId: '',
      clientSecretKey: '',
      idshort: '',
      base64id: '',
      description: '',
      // Advanced overrides
      assetId: '',
      contenttype: 'application/json',
      dataAddressName: 'Repo Url',
      proxyPath: 'false',
      proxyQueryParams: 'true',
      proxyMethod: 'false',
    },
  });

  // Prefill BaSyx URL + OAuth fields from settings once loaded.
  useEffect(() => {
    if (!settings) return;
    setBasyxUrl((prev) => prev || settings.basyxServerUrl);
    form.setValues((v) => ({
      ...v,
      authorizationEndpoint: v.authorizationEndpoint || settings.basyxAuthUrl,
      clientId: v.clientId || settings.basyxClientId,
      clientSecretKey: v.clientSecretKey || settings.basyxClientSecretKeyName,
    }));
  }, [settings]);

  const isBaSyxType = form.values.asset_type === 'AAS' || form.values.asset_type === 'Submodel';
  // Auth is optional: a secured BaSyx additionally needs the OAuth fields, but an
  // unsecured server (e.g. the e2e instance) can be queried with just the URL.
  const canLoad = isBaSyxType && !!basyxUrl.trim();

  const loadBaSyx = async () => {
    setFetching(true);
    setBasyxItems([]);
    try {
      const items = await edcApi.fetchBaSyx({
        basyxUrl: basyxUrl.trim(),
        authorizationEndpoint: form.values.authorizationEndpoint.trim(),
        clientId: form.values.clientId.trim(),
        asset_type: form.values.asset_type,
      });
      setBasyxItems(items);
      notifySuccess(`Loaded ${items.length} ${form.values.asset_type}(s) from BaSyx`);
    } catch (e) {
      notifyError(errorMessage(e), 'Failed to load BaSyx data');
    } finally {
      setFetching(false);
    }
  };

  const pickBaSyx = (id: string | null) => {
    const item = basyxItems.find((i) => i.id === id);
    if (!item) return;
    const path = form.values.asset_type === 'AAS' ? 'shells' : 'submodels';
    form.setValues((v) => ({
      ...v,
      idshort: item.idShort,
      base64id: item.base64Id,
      asset_name: item.idShort,
      base_url: `${basyxUrl.trim()}/${path}/${item.base64Id}`,
      description: item.description,
    }));
  };

  const regeneratePreview = async () => {
    setPreviewing(true);
    try {
      const { body } = await edcApi.previewAsset(form.values);
      setPreviewJson(JSON.stringify(body, null, 2));
    } catch (e) {
      notifyError(errorMessage(e), 'Preview failed');
    } finally {
      setPreviewing(false);
    }
  };

  const openPreview = async () => {
    previewHandlers.open();
    if (!previewJson) await regeneratePreview();
  };

  const submitRaw = async () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(previewJson);
    } catch {
      notifyError('The raw spec is not valid JSON.', 'Invalid JSON');
      return;
    }
    setRawSubmitting(true);
    try {
      const result = await edcApi.createAssetRaw(parsed);
      if (result.status === 200) {
        notifySuccess(result.message ?? 'Asset created');
        navigate('/assets');
      } else {
        notifyError(result.message ?? 'Failed to create asset');
      }
    } catch (e) {
      notifyError(errorMessage(e));
    } finally {
      setRawSubmitting(false);
    }
  };

  const submit = form.onSubmit(async (values) => {
    setSaving(true);
    try {
      const result = await edcApi.createAsset(values);
      if (result.status === 200) {
        notifySuccess(result.message ?? 'Asset created');
        navigate('/assets');
      } else {
        notifyError(result.message ?? 'Failed to create asset');
      }
    } catch (e) {
      notifyError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  });

  return (
    <Stack>
      <PageHeader title="Create Asset" description="Register a data asset (optionally imported from BaSyx)." />


      <form onSubmit={submit}>
        <SimpleGrid cols={{ base: 1, md: 2 }}>
          {/* Asset information + BaSyx picker */}
          <Card withBorder>
            <Title order={5} mb="sm">
              Asset Information
            </Title>
            <Stack>
              <Select
                label="Asset type"
                data={['AAS', 'Submodel', 'Others']}
                allowDeselect={false}
                {...form.getInputProps('asset_type')}
                onChange={(v) => {
                  form.setFieldValue('asset_type', v ?? 'AAS');
                  setBasyxItems([]);
                }}
              />

              {isBaSyxType && (
                <div>
                  <Text size="sm" fw={500} mb={4}>
                    BaSyx server URL
                  </Text>
                  <Group gap="xs" align="start" wrap="nowrap">
                    <TextInput
                      style={{ flex: 1 }}
                      placeholder="http://basyx-host:8081"
                      description="Root URL of the BaSyx server (without /shells or /submodels)"
                      value={basyxUrl}
                      onChange={(e) => setBasyxUrl(e.currentTarget.value)}
                    />
                    <Button
                      variant="light"
                      leftSection={<IconCloudDownload size={16} />}
                      disabled={!canLoad}
                      loading={fetching}
                      onClick={() => void loadBaSyx()}
                    >
                      Load from BaSyx
                    </Button>
                  </Group>
                </div>
              )}

              {isBaSyxType && basyxItems.length > 0 && (
                <Select
                  label={`Select ${form.values.asset_type}`}
                  placeholder={`-- choose ${form.values.asset_type} --`}
                  data={basyxItems.map((i) => ({ value: i.id, label: `${i.idShort} (${i.id})` }))}
                  searchable
                  onChange={pickBaSyx}
                />
              )}

              {!isBaSyxType && (
                <>
                  <TextInput label="IdShort" {...form.getInputProps('idshort')} />
                  <TextInput label="Base64 Id" {...form.getInputProps('base64id')} />
                </>
              )}

              <TextInput label="Asset name" required {...form.getInputProps('asset_name')} />
              <TextInput label="Base URL" required {...form.getInputProps('base_url')} />
              <Textarea label="Description" autosize minRows={3} {...form.getInputProps('description')} />

              <Anchor component="button" type="button" size="sm" onClick={advancedHandlers.toggle}>
                <Group gap={4}>
                  <IconChevronRight
                    size={14}
                    style={{ transform: advancedOpened ? 'rotate(90deg)' : 'none', transition: 'transform 150ms' }}
                  />
                  Advanced
                </Group>
              </Anchor>
              <Collapse in={advancedOpened}>
                <Stack>
                  <TextInput
                    label="Asset @id"
                    placeholder="(auto-derived if empty)"
                    description="Override the deterministic asset id"
                    {...form.getInputProps('assetId')}
                  />
                  <TextInput label="Content type" {...form.getInputProps('contenttype')} />
                  <TextInput label="Data address name" {...form.getInputProps('dataAddressName')} />
                  <Group grow>
                    <Select label="proxyPath" data={['true', 'false']} allowDeselect={false} {...form.getInputProps('proxyPath')} />
                    <Select label="proxyQueryParams" data={['true', 'false']} allowDeselect={false} {...form.getInputProps('proxyQueryParams')} />
                    <Select label="proxyMethod" data={['true', 'false']} allowDeselect={false} {...form.getInputProps('proxyMethod')} />
                  </Group>
                </Stack>
              </Collapse>
            </Stack>
          </Card>

          {/* OAuth / BaSyx authorization */}
          <Card withBorder>
            <Title order={5} mb="xs">
              Authorization (optional)
            </Title>
            <Text size="sm" c="dimmed" mb="sm">
              Only needed for a secured data source. Leave empty for an unsecured endpoint — the
              oauth2 fields are then omitted from the asset. Prefilled from Settings when configured.
            </Text>
            <Stack>
              <TextInput label="Authorization endpoint" {...form.getInputProps('authorizationEndpoint')} />
              <Select
                label="Grant type"
                data={['client_credentials']}
                allowDeselect={false}
                {...form.getInputProps('grant_type')}
              />
              <TextInput label="Client ID" {...form.getInputProps('clientId')} />
              <TextInput
                label="Client secret key name (OpenBao)"
                description="OpenBao key name — the EDC reads the actual secret from its OpenBao using this key"
                {...form.getInputProps('clientSecretKey')}
              />
            </Stack>
          </Card>
        </SimpleGrid>

        <Group justify="space-between" mt="md">
          <Button
            variant="light"
            leftSection={<IconCode size={16} />}
            onClick={() => void openPreview()}
            disabled={!form.values.asset_name || !form.values.base_url}
          >
            Edit raw spec
          </Button>
          <Group>
            <Button variant="default" onClick={() => navigate('/assets')}>
              Cancel
            </Button>
            <Button type="submit" leftSection={<IconDeviceFloppy size={16} />} loading={saving}>
              Submit
            </Button>
          </Group>
        </Group>
      </form>

      <Modal
        opened={previewOpened}
        onClose={previewHandlers.close}
        title="Raw asset spec (JSON-LD sent to the EDC)"
        size="xl"
      >
        <Text size="sm" c="dimmed" mb="xs">
          Edit the document below and submit it verbatim, or regenerate it from the form fields. The
          asset is upserted by its <Code>@id</Code>.
        </Text>
        <Textarea
          value={previewJson}
          onChange={(e) => setPreviewJson(e.currentTarget.value)}
          autosize
          minRows={16}
          maxRows={28}
          styles={{ input: { fontFamily: 'monospace', fontSize: 12 } }}
        />
        <Group justify="space-between" mt="md">
          <Button variant="default" onClick={() => void regeneratePreview()} loading={previewing}>
            Regenerate from form
          </Button>
          <Button leftSection={<IconSend size={16} />} onClick={() => void submitRaw()} loading={rawSubmitting}>
            Submit raw spec
          </Button>
        </Group>
      </Modal>
    </Stack>
  );
}
