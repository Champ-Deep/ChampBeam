import api from './client';
import { asArray } from './_shared';

export interface DeliveryPerson {
  user_id: string;
  email: string;
  full_name: string | null;
}

interface DeliveryBase {
  delivery_id: string;
  file_id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  note: string | null;
  sent_at: string;
  picked_up_at: string | null;
  download_url: string;
}

export interface InboxItem extends DeliveryBase {
  sender: DeliveryPerson;
}

export interface SentItem extends DeliveryBase {
  recipient: DeliveryPerson;
}

export interface InboxParams {
  q?: string;
  sender?: string;
  since?: string;
  status?: 'new' | 'all';
  limit?: number;
}

export const NOTE_MAX = 1000;

export const deliveriesApi = {
  async recipients(q: string): Promise<DeliveryPerson[]> {
    const response = await api.get<DeliveryPerson[]>('/files/recipients', { params: q.trim() ? { q: q.trim() } : {} });
    return asArray<DeliveryPerson>(response.data);
  },
  async send(fileId: string, recipientUserId: string, note?: string | null) {
    const response = await api.post<{ delivery_id: string; recipient: DeliveryPerson }>(`/files/${fileId}/send`, {
      recipient_user_id: recipientUserId,
      note: note?.trim() || null,
    });
    return response.data;
  },
  async inbox(params: InboxParams = {}): Promise<InboxItem[]> {
    const response = await api.get<InboxItem[]>('/files/inbox', { params });
    return asArray<InboxItem>(response.data);
  },
  async sent(): Promise<SentItem[]> {
    const response = await api.get<SentItem[]>('/files/sent');
    return asArray<SentItem>(response.data);
  },
  async ack(deliveryId: string): Promise<void> {
    await api.post(`/files/inbox/${deliveryId}/ack`);
  },
  async revoke(deliveryId: string): Promise<void> {
    await api.delete(`/files/sent/${deliveryId}`);
  },
  downloadHref(deliveryId: string): string {
    return `${api.defaults.baseURL ?? '/api/v1'}/files/inbox/${deliveryId}/download`;
  },
};
