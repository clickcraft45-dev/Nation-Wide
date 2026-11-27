import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ShippingProvider } from './interfaces/shipping-provider.interface';
import { StubShippingProviderAdapter } from './adapters/stub/stub-shipping-provider.adapter';
import { ICLShippingProviderAdapter } from './adapters/icl/icl-shipping-provider.adapter';
import { ManualShippingProviderAdapter } from './adapters/manual/manual-shipping-provider.adapter';
import {
  XPRESION_TRACKED_ACCOUNTS,
  XpresionShippingProviderAdapter,
  xpresionAdapterClass,
} from './adapters/xpresion/xpresion-shipping-provider.adapter';

/**
 * Resolves a shipping_providers.adapter_class value to the concrete adapter instance that
 * implements it. Adding DHL/FedEx/UPS later means adding a new adapter class and registering
 * it here — the Tracking module, database schema, and frontend never change (Section 11).
 */
@Injectable()
export class ProviderAdapterRegistry {
  private readonly adaptersByClassName = new Map<string, ShippingProvider>();

  constructor(
    stubAdapter: StubShippingProviderAdapter,
    iclAdapter: ICLShippingProviderAdapter,
    manualAdapter: ManualShippingProviderAdapter,
    config: ConfigService,
  ) {
    this.adaptersByClassName.set('StubShippingProviderAdapter', stubAdapter);
    this.adaptersByClassName.set('ICLShippingProviderAdapter', iclAdapter);
    this.adaptersByClassName.set(
      'ManualShippingProviderAdapter',
      manualAdapter,
    );
    // The name staff typed for hand-made provider rows: the same no-scans placeholder.
    this.adaptersByClassName.set('ManualAdapter', manualAdapter);
    // World First, Atlantic and United Express: live tracking with the login their AWBs were
    // booked with.
    for (const account of XPRESION_TRACKED_ACCOUNTS) {
      this.adaptersByClassName.set(
        xpresionAdapterClass(account.code),
        new XpresionShippingProviderAdapter(account, config),
      );
    }
  }

  resolve(adapterClass: string): ShippingProvider {
    const adapter = this.adaptersByClassName.get(adapterClass);
    if (!adapter) {
      throw new Error(
        `No adapter registered for adapterClass "${adapterClass}"`,
      );
    }
    return adapter;
  }
}
