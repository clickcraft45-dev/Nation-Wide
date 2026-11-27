import type { ConfigService } from '@nestjs/config';

/**
 * The resellers we book AWBs with. All three run the Xpresion platform, so the request is the
 * same and only the host and our account differ. Credentials come from the environment only:
 *
 *   AWB_<CODE>_USER_ID, AWB_<CODE>_PASSWORD   the API login (required to book)
 *   AWB_<CODE>_CUSTOMER_CODE                  our customer code there (defaults to the user ID)
 *   AWB_<CODE>_URL                            override the Awbentry URL (a UAT host, say)
 *   AWB_<CODE>_PRINT_URL                      override the printawb URL; by default it is the
 *                                             Awbentry URL with its last part swapped for printawb
 *   AWB_<CODE>_SHIPPING_PROVIDER_CODE        the shipping_providers.code the AWB is tracked
 *                                             under, so a booked AWB lands on the order's shipment
 *
 * An account without a user ID and password is listed but cannot book.
 */
export interface XpresionAccountDef {
  code: string;
  name: string;
  url: string;
  /** ICL runs its own build of the API: a few fields differ (see buildAwbEntryPayload). */
  dialect: 'XPRESION' | 'ICL';
  /** The shipping_providers row its AWBs are tracked under, when one already exists. */
  defaultShippingProviderCode?: string;
}

export const XPRESION_ACCOUNTS: XpresionAccountDef[] = [
  {
    code: 'WORLDFIRST',
    name: 'World First',
    url: 'https://xpresion.worldfirst.in/api/v1/Awbentry/Awbentry',
    dialect: 'XPRESION',
    // The provider row staff already map World First AWBs under.
    defaultShippingProviderCode: 'WF',
  },
  {
    code: 'ATLANTIC',
    name: 'Atlantic',
    url: 'https://cloud.atlanticcourier.net/api/v1/Awbentry/Awbentry',
    dialect: 'XPRESION',
    defaultShippingProviderCode: 'ATLANTIC',
  },
  {
    code: 'UNITEDEXPRESS',
    name: 'United Express',
    url: 'https://go.unitedexpress.in/api/v1/Awbentry/Awbentry',
    dialect: 'XPRESION',
    defaultShippingProviderCode: 'UNITED',
  },
  {
    // Their test host is https://uatcloud.iclinternational.in/api/v1/Awbentry/Awbentry: set
    // AWB_ICL_URL to it (with the test login) to try bookings without creating real AWBs.
    code: 'ICL',
    name: 'ICL',
    url: 'https://cloud.iclinternational.in/api/v1/Awbentry/Awbentry',
    dialect: 'ICL',
    // ICL tracking is already wired (ICLShippingProviderAdapter), so its AWBs track straight away.
    defaultShippingProviderCode: 'ICL',
  },
];

export interface XpresionAccount extends XpresionAccountDef {
  /** Where a booked AWB's documents are fetched again (Awbentry/printawb). */
  printUrl: string;
  userId: string | null;
  password: string | null;
  customerCode: string | null;
  shippingProviderCode: string | null;
  configured: boolean;
}

export function resolveAccount(
  def: XpresionAccountDef,
  config: Pick<ConfigService, 'get'>,
): XpresionAccount {
  const env = (key: string) => {
    const value = config.get<string>(`AWB_${def.code}_${key}`);
    return value && value.trim() ? value.trim() : null;
  };
  const userId = env('USER_ID');
  const password = env('PASSWORD');
  const url = env('URL') ?? def.url;
  return {
    ...def,
    url,
    printUrl: env('PRINT_URL') ?? printUrlFor(url),
    userId,
    password,
    customerCode: env('CUSTOMER_CODE') ?? userId,
    shippingProviderCode:
      env('SHIPPING_PROVIDER_CODE') ?? def.defaultShippingProviderCode ?? null,
    configured: Boolean(userId && password),
  };
}

/**
 * The printawb URL beside an Awbentry URL: every reseller (ICL too) serves it at
 * /api/v1/Awbentry/printawb on the same host, so a UAT booking URL gives the UAT print URL.
 */
export function printUrlFor(awbEntryUrl: string): string {
  const url = new URL(awbEntryUrl);
  url.pathname = url.pathname.replace(/\/[^/]*\/?$/, '/printawb');
  return url.toString();
}
