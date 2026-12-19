/* eslint-disable @typescript-eslint/no-explicit-any -- the healthportal response
   shapes are not typed in this project; the responses are validated at runtime. */
import { apiFetch, BookingWriteError, classifyBookingWriteError } from './tokenManager';

const IS_PROD = typeof import.meta !== 'undefined' && Boolean(import.meta.env?.PROD);

// Use literal `import.meta.env.VITE_*` accesses so Vite statically inlines them.
export const API_BASE_URL = (
  (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_API_BASE_URL : '') ||
  (IS_PROD
    ? 'https://healthcationapi.aiwohealth.com'
    : 'https://healthcationdevapi.aiwodev.dpdns.org')
)
  .trim()
  .replace(/\/+$/, '');

export const AUTH_BASE_URL = (
  (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_AUTH_BASE_URL : '') ||
  (IS_PROD ? 'https://auth.aiwohealth.com/api/auth' : 'https://qa.auth.aiwohealth.com/api/auth')
)
  .trim()
  .replace(/\/+$/, '');

export const BRANCH_ID = 'b0a11c00-0000-4000-8000-000000000002';
export const BRANCH_CODE = 'MUM';

export interface Practitioner {
  id: string;
  name: string;
  designation?: string;
}

export interface Slot {
  id: string;
  date: string;
  start_time: string;
  end_time: string;
  hasDoctor?: boolean;
}

export function getFallbackBasePrice(serviceName?: string, serviceCode?: string): number | null {
  const name = (serviceName || '').toLowerCase();
  const code = (serviceCode || '').toLowerCase();
  if (name.includes('rmr') && !name.includes('vo2')) return 4999;
  if (name.includes('vo2')) return 7999;
  if (name.includes('rmr')) return 4999;
  if (name.includes('sculpt') || code.includes('sculpt') || code.includes('pfms')) return 3500;
  if (name.includes('posture') || code.includes('posture')) return 4999;
  if (name.includes('iv ') || name.includes('iv therapy') || code.includes('iv_')) return 1000;
  return null;
}

export async function fetchFreshTotalPrice(
  serviceIds: string[],
  branchCode: string = BRANCH_CODE,
  serviceNameHint?: string
): Promise<number> {
  const res = await apiFetch(
    `/doctor/service-types/list?pageNo=1&pagesize=200&pagination_required=false&search=&branch_code=${branchCode}`
  );
  if (!res.ok) throw new Error(`Could not verify service price (${res.status})`);
  const json = await res.json().catch(() => ({}));
  const rows: any[] = json?.data ?? json?.rows ?? (Array.isArray(json) ? json : []);

  let total = 0;
  for (const id of serviceIds) {
    const matched = rows.find((s) => String(s?.id) === String(id));
    const parsed = Number(matched?.base_price);
    const effectivePrice =
      Number.isFinite(parsed) && parsed > 0
        ? parsed
        : getFallbackBasePrice(serviceNameHint || matched?.name, matched?.code);
    if (!matched || effectivePrice === null || !Number.isFinite(effectivePrice) || effectivePrice <= 0) {
      throw new Error(
        'Consultation fee is not configured for this service yet. Please contact support.'
      );
    }
    total += effectivePrice;
  }
  return Math.round(total * 100) / 100;
}

export const bookingService = {
  // Fetch all services (to map a service name to its service_type_id).
  getServices: async (): Promise<any[]> => {
    const res = await apiFetch(
      `/doctor/service-types/list?pageNo=1&pagesize=200&pagination_required=false&search=&branch_code=${BRANCH_CODE}`
    );
    if (!res.ok) throw new Error(`Failed to fetch services (${res.status})`);
    const data = await res.json();
    return data.data || data;
  },

  fetchFreshTotalPrice,

  // Fetch available slots for a service (no practitioner selection). Combines
  // consecutive 15-minute slots for the same resource into bookable blocks.
  getServiceAvailableSlots: async (serviceId: string, date: string): Promise<Slot[]> => {
    const params = new URLSearchParams({ date, service_type_id: serviceId });

    const res = await apiFetch(
      `/doctor/availability/service-available-slots?${params.toString()}`
    );

    if (!res.ok) throw new Error(`Failed to fetch service slots (${res.status})`);
    const payload = await res.json();

    if (payload.slots && Array.isArray(payload.slots)) {
      const slotsByResource: Record<string, any[]> = {};
      for (const slot of payload.slots) {
        const isAvailable = slot.available || slot.unavailable_reason === 'incomplete_resource_types';
        if (!isAvailable) continue;
        if (!slotsByResource[slot.resource_id]) slotsByResource[slot.resource_id] = [];
        slotsByResource[slot.resource_id].push(slot);
      }

      const allCombinedSlots: Slot[] = [];
      const seenTimes = new Set<string>();

      for (const resourceId in slotsByResource) {
        const sorted = slotsByResource[resourceId].sort((a: any, b: any) =>
          a.start_time.localeCompare(b.start_time)
        );
        let i = 0;
        while (i < sorted.length - 1) {
          const slot1 = sorted[i];
          const slot2 = sorted[i + 1];

          // Only form 30-minute slots that start on the hour (:00) or half-hour (:30)
          const [, startM] = slot1.start_time.split(':');
          const min = parseInt(startM, 10);
          if (min !== 0 && min !== 30) {
            i += 1;
            continue;
          }

          if (slot1.end_time === slot2.start_time) {
            const timeKey = `${slot1.start_time}-${slot2.end_time}`;
            if (!seenTimes.has(timeKey)) {
              seenTimes.add(timeKey);
              allCombinedSlots.push({
                id: `${slot1.slot_id},${slot2.slot_id}`,
                date: payload.date || date,
                start_time: slot1.start_time,
                end_time: slot2.end_time,
                hasDoctor:
                  (slot1.resource_type || '').toLowerCase().includes('doctor') ||
                  (slot2.resource_type || '').toLowerCase().includes('doctor'),
              });
            }
            i += 2;
          } else {
            i += 1;
          }
        }
      }

      const validSlots = allCombinedSlots.filter((slot) => {
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const todayStr = `${year}-${month}-${day}`;

        let targetDateStr = date || payload.date || '';
        if (targetDateStr.includes('T')) {
          targetDateStr = targetDateStr.split('T')[0];
        }
        const match = targetDateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (match) {
          targetDateStr = `${match[1]}-${match[2]}-${match[3]}`;
        } else if (targetDateStr) {
          const parsed = new Date(targetDateStr);
          if (!isNaN(parsed.getTime())) {
            const pYear = parsed.getFullYear();
            const pMonth = String(parsed.getMonth() + 1).padStart(2, '0');
            const pDay = String(parsed.getDate()).padStart(2, '0');
            targetDateStr = `${pYear}-${pMonth}-${pDay}`;
          }
        }

        if (targetDateStr < todayStr) return false;
        if (targetDateStr > todayStr) return true;

        const [hourStr, minStr] = slot.start_time.split(':');
        const slotHour = parseInt(hourStr, 10);
        const slotMin = parseInt(minStr, 10);
        const slotTime = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate(),
          slotHour,
          slotMin,
          0,
          0
        );

        return slotTime > now;
      });

      return validSlots.sort((a, b) => a.start_time.localeCompare(b.start_time));
    }

    return [];
  },

  // Decrypt an encrypted_user_id returned by aiwo-auth on duplicate registration.
  decryptUserId: async (encryptedUserId: string): Promise<any> => {
    const res = await apiFetch('/user/user-id-crypto/encrypt', {
      method: 'POST',
      body: JSON.stringify({ user_id: encryptedUserId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.success === false) {
      throw new BookingWriteError(classifyBookingWriteError(res.status, data));
    }
    return data;
  },

  // Fetch existing patient record(s) for a user_id.
  getPatientsByUserId: async (userId: string | number): Promise<any> => {
    const res = await apiFetch(`/doctor/patient/GetPatientsByUserId/${userId}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.message || `Failed to fetch patient record (${res.status})`);
    }
    return data;
  },

  // Create patient record via healthportal webhook.
  createPatientWebhook: async (payload: Record<string, any>): Promise<any> => {
    const res = await apiFetch('/doctor/webhooks/user-created', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.success === false) {
      throw new BookingWriteError(classifyBookingWriteError(res.status, data));
    }
    return data;
  },

  // Insert appointment with payment. Returns the payload including checkout_url.
  insertAppointmentWithPayment: async (payload: any): Promise<any> => {
    const res = await apiFetch('/appointment/appointments/InsertAppointmentWithPayment', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.success === false) {
      throw new BookingWriteError(classifyBookingWriteError(res.status, data));
    }
    return data;
  },
};
