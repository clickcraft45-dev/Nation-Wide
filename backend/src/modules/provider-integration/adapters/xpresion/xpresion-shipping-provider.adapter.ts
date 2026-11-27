import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type {
  NormalizedTrackingResult,
  ShippingProvider,
} from '../../interfaces/shipping-provider.interface';
import {
  resolveAccount,
  XPRESION_ACCOUNTS,
  type XpresionAccountDef,
} from '../../../awb-booking/xpresion-accounts';
import {
  parseXpresionTracking,
  postJson,
  trackingUrlFor,
  type XpresionTrackingBody,
} from './xpresion-tracking';

/** The shipping_providers.adapter_class for a reseller's tracking, e.g. "XpresionShippingProviderAdapter:WORLDFIRST". */
export function xpresionAdapterClass(accountCode: string): string {
  return `XpresionShippingProviderAdapter:${accountCode}`;
}

/** The resellers tracked through this adapter. ICL keeps its own (its tracking login differs). */
export const XPRESION_TRACKED_ACCOUNTS: XpresionAccountDef[] =
  XPRESION_ACCOUNTS.filter((a) => a.dialect === 'XPRESION');

/**
 * Live tracking for an AWB booked with World First, Atlantic or United Express. Signs in with the
 * same login the AWB was booked with (AWB_<CODE>_USER_ID / _PASSWORD), at that reseller's
 * /api/v1/Tracking/Tracking (AWB_<CODE>_TRACKING_URL overrides it). Besides the scans, it reports
 * the network carrier's own waybill once the reseller has issued one.
 */
export class XpresionShippingProviderAdapter implements ShippingProvider {
  private readonly logger: Logger;

  constructor(
    private readonly account: XpresionAccountDef,
    private readonly config: Pick<ConfigService, 'get'>,
  ) {
    this.logger = new Logger(`XpresionTracking:${account.code}`);
  }

  async trackShipment(awb: string): Promise<NormalizedTrackingResult> {
    const account = resolveAccount(this.account, this.config);
    if (!account.userId || !account.password) {
      throw new Error(
        `${account.name} tracking is not configured: set AWB_${account.code}_USER_ID and AWB_${account.code}_PASSWORD`,
      );
    }
    const override = this.config
      .get<string>(`AWB_${account.code}_TRACKING_URL`)
      ?.trim();
    const url = override || trackingUrlFor(account.url);
    const timeoutMs =
      this.config.get<number>('TRACKING_PROVIDER_TIMEOUT_MS') ?? 6000;

    const response = await postJson(
      url,
      {
        UserID: account.userId,
        Password: account.password,
        AWBNo: awb,
        Type: 'A',
      },
      timeoutMs,
    );
    if (response.status < 200 || response.status >= 300) {
      throw new Error(
        `${account.name} Tracking API returned HTTP ${response.status} for AWB ${awb}`,
      );
    }

    const parsed = JSON.parse(response.body) as
      XpresionTrackingBody | { Response?: XpresionTrackingBody };
    // The answer is flat; tolerate the wrapped form ICL's build uses, in case a host changes.
    const body: XpresionTrackingBody =
      'Response' in parsed && parsed.Response
        ? parsed.Response
        : (parsed as XpresionTrackingBody);

    return parseXpresionTracking(
      body,
      awb,
      (message) => this.logger.warn(message),
      account.name,
    );
  }
}
