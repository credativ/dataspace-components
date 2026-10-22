// SPDX-License-Identifier: Apache-2.0

import { CopyId } from '../components/CopyId';
import type { DetailField } from '../components/DetailView';
import { edcId, edcProps, type EdcRecord } from './edc';

/** Structured detail fields for an EDC asset — shared by Assets and the Dashboard. */
export function assetDetailFields(a: EdcRecord): DetailField[] {
  const props = edcProps(a);
  const dataAddress = (a['dataAddress'] ?? a['edc:dataAddress'] ?? {}) as EdcRecord;
  const baseUrl = String(dataAddress['baseUrl'] ?? dataAddress['edc:baseUrl'] ?? '');
  return [
    { label: '@id', value: <CopyId value={edcId(a)} />, full: true },
    { label: 'Name', value: String(props['name'] ?? '') },
    { label: 'Asset type', value: String(props['asset_type'] ?? props['AAS Type'] ?? '') },
    { label: 'idShort', value: String(props['idShort'] ?? '') },
    { label: 'Content type', value: String(props['contenttype'] ?? props['contentType'] ?? '') },
    { label: 'Data address type', value: String(dataAddress['type'] ?? dataAddress['@type'] ?? '') },
    { label: 'Base URL', value: baseUrl, full: true },
  ];
}
