import {
  CourtPaymentAuthorizePayload,
  CourtPaymentQueuePayload,
  CourtProviderStatusResponse,
  CourtSearchRequestPayload,
  CourtSearchResponsePayload,
  CourtSyncStatusPayload,
} from '@/types';

const BASE = (() => {
  if (typeof __API_BASE__ !== 'undefined' && __API_BASE__) {
    return __API_BASE__;
  }
  if (typeof window !== 'undefined') {
    return window.location.origin;
  }
  return '';
})();

function withBase(path: string): string {
  return `${BASE}${path}`;
}

function isHtmlPayload(payload: string): boolean {
  const trimmed = payload.trim().toLowerCase();
  return trimmed.startsWith('<!doctype') || trimmed.startsWith('<html');
}

async function parseJsonResponse<T>(response: Response, action: string): Promise<T> {
  const contentType = response.headers.get('content-type') ?? '';
  const text = await response.text();

  if (!response.ok) {
    let detail = '';
    if (contentType.includes('application/json') && text) {
      try {
        const parsed = JSON.parse(text) as { detail?: string; error?: string; message?: string };
        detail = parsed.detail ?? parsed.error ?? parsed.message ?? '';
      } catch {
        // Keep generic error message when JSON parsing fails.
      }
    } else if (isHtmlPayload(text)) {
      detail = 'API route returned HTML; backend may be offline or API base/proxy is misconfigured.';
    }
    const suffix = detail ? `: ${detail}` : '';
    throw new Error(`${action} failed (${response.status})${suffix}`);
  }

  if (!contentType.includes('application/json')) {
    if (isHtmlPayload(text)) {
      throw new Error(`${action} unavailable: received HTML instead of JSON. Check backend routing.`);
    }
    throw new Error(`${action} returned non-JSON payload.`);
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`${action} returned malformed JSON.`);
  }
}

export async function fetchCourtProviderStatus(): Promise<CourtProviderStatusResponse> {
  const response = await fetch(withBase('/courts/providers'));
  return parseJsonResponse<CourtProviderStatusResponse>(response, 'Court provider status');
}

export async function searchCourtRecords(
  payload: CourtSearchRequestPayload
): Promise<CourtSearchResponsePayload> {
  const response = await fetch(withBase('/courts/search'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<CourtSearchResponsePayload>(response, 'Court search');
}

export async function fetchCourtSyncStatus(caseId: string, jurisdiction?: string): Promise<CourtSyncStatusPayload> {
  const params = new URLSearchParams({ case_id: caseId });
  if (jurisdiction) {
    params.set('jurisdiction', jurisdiction);
  }
  const response = await fetch(withBase(`/courts/sync/status?${params.toString()}`));
  return parseJsonResponse<CourtSyncStatusPayload>(response, 'Court sync status');
}

export async function fetchCourtPaymentQueue(caseId?: string): Promise<CourtPaymentQueuePayload> {
  const params = new URLSearchParams();
  if (caseId) {
    params.set('case_id', caseId);
  }
  const query = params.toString();
  const suffix = query ? `?${query}` : '';
  const response = await fetch(withBase(`/courts/payments/queue${suffix}`));
  return parseJsonResponse<CourtPaymentQueuePayload>(response, 'Court payment queue');
}

export async function authorizeCourtPayment(
  queueId: string,
  maxAmountCents?: number
): Promise<CourtPaymentAuthorizePayload> {
  const response = await fetch(withBase('/courts/payments/authorize'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      queue_id: queueId,
      max_amount_cents: maxAmountCents,
      approved_by: 'centcom-ui',
    }),
  });
  return parseJsonResponse<CourtPaymentAuthorizePayload>(response, 'Court payment authorize');
}
