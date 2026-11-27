import { Injectable } from '@nestjs/common';
import type {
  NormalizedTrackingResult,
  ShippingProvider,
} from '../../interfaces/shipping-provider.interface';

/**
 * For resellers whose tracking feed is not connected yet (World First, Atlantic, United Express):
 * the AWB sits on the order and the customer sees it, but no scans are invented. Staff move the
 * status by hand (Shipments > override) until a real adapter replaces this one. Unlike the stub,
 * it never fabricates events, so it is safe on real orders.
 */
@Injectable()
export class ManualShippingProviderAdapter implements ShippingProvider {
  trackShipment(): Promise<NormalizedTrackingResult> {
    return Promise.resolve({ events: [] });
  }
}
