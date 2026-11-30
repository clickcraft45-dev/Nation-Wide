import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  NormalizedTrackingResult,
  ShippingProvider,
} from '../../interfaces/shipping-provider.interface';
import {
  parseXpresionTracking,
  postJson,
  type XpresionTrackingBody,
} from '../xpresion/xpresion-tracking';

// ICL runs its own build of the Xpresion platform; the parsing (status vocabulary, DD/MM/YYYY
// dates, HHMM times, history vs summary) is shared with the other resellers in
// ../xpresion/xpresion-tracking.ts. ICL's one difference: the answer is wrapped in `Response`.
interface ICLTrackingResponse {
  Response?: XpresionTrackingBody;
}

/**
 * Real ICL Tracking API integration (Section 6/31), replacing StubShippingProviderAdapter for
 * the ICL provider row. Endpoint confirmed by ICL directly: POST {ICL_TRACKING_API_URL} with a
 * JSON body carrying auth fields alongside the AWB (no separate header auth, no CustomerCode
 * required for tracking — unlike their Booking API).
 */
@Injectable()
export class ICLShippingProviderAdapter implements ShippingProvider {
  private readonly logger = new Logger(ICLShippingProviderAdapter.name);

  constructor(private readonly configService: ConfigService) {}

  async trackShipment(
    externalTrackingNumber: string,
  ): Promise<NormalizedTrackingResult> {
    const baseUrl = this.configService.get<string>('ICL_TRACKING_API_URL');
    const userId = this.configService.get<string>('ICL_API_USER_ID');
    const password = this.configService.get<string>('ICL_API_PASSWORD');
    const timeoutMs =
      this.configService.get<number>('TRACKING_PROVIDER_TIMEOUT_MS') ?? 6000;

    if (!baseUrl || !userId || !password) {
      throw new Error(
        'ICLShippingProviderAdapter is not configured: set ICL_TRACKING_API_URL, ICL_API_USER_ID, and ICL_API_PASSWORD',
      );
    }

    const response = await postJson(
      baseUrl,
      { UserID: userId, Password: password, AWBNo: externalTrackingNumber },
      timeoutMs,
    );

    if (response.status < 200 || response.status >= 300) {
      throw new Error(
        `ICL Tracking API returned HTTP ${response.status} for AWB ${externalTrackingNumber}`,
      );
    }

    const parsed = JSON.parse(response.body) as ICLTrackingResponse;
    // The whole answer, not just the scans: it also carries the network carrier's own waybill
    // (the forwarding number), which World First, Atlantic and United Express already surface.
    return parseXpresionTracking(
      parsed.Response ?? {},
      externalTrackingNumber,
      (message) => this.logger.warn(message),
      'ICL',
    );
  }
}
