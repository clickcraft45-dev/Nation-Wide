import { plainToInstance } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

class EnvironmentVariables {
  @IsString()
  DATABASE_URL!: string;

  @IsString()
  REDIS_URL!: string;

  @IsString()
  @MinLength(16)
  JWT_ACCESS_SECRET!: string;

  @IsString()
  @MinLength(16)
  JWT_REFRESH_SECRET!: string;

  @IsString()
  JWT_ACCESS_EXPIRES_IN!: string;

  @IsString()
  JWT_REFRESH_EXPIRES_IN!: string;

  @IsInt()
  @Min(1)
  @Max(65535)
  PORT!: number;

  // Worker processes to fork (see main.ts). Unset or 1 keeps the single-process behaviour; set
  // it to the box's core count to use more than one core, and keep
  // WEB_CONCURRENCY * DATABASE_URL's connection_limit under Postgres' max_connections.
  @IsOptional()
  @IsInt()
  @Min(1)
  WEB_CONCURRENCY?: number;

  // A comma-separated CORS allow-list, not a single address — see main.ts. Do not interpolate
  // it into a link; use publicFrontendUrl() for that.
  @IsOptional()
  @IsString()
  FRONTEND_URL?: string;

  // The one canonical public address of the frontend, used to build OAuth redirects, password
  // reset links and the operations review link. Falls back to the first non-localhost entry of
  // FRONTEND_URL when unset.
  @IsOptional()
  @IsString()
  PUBLIC_FRONTEND_URL?: string;

  // Cloudflare Turnstile on register, login and forgot-password (see TurnstileGuard). The check
  // is off while the secret is unset.
  @IsOptional()
  @IsString()
  TURNSTILE_SECRET?: string;

  @IsOptional()
  @IsString()
  TURNSTILE_HOSTNAMES?: string;

  // The backend's own public origin, e.g. https://api.nationwidelogistics.co. Required only by
  // invoice delivery: Meta's servers fetch the attachment from a link we build, so this has to
  // be the externally-reachable origin, never localhost or an internal AWS DNS name.
  @IsOptional()
  @IsString()
  PUBLIC_BASE_URL?: string;

  // Gupshup (the WhatsApp BSP). Optional as a group: MessagingAdapterRegistry falls back to the
  // stub unless ALL are present, so a partially-configured deployment logs loudly at boot rather
  // than throwing on the first customer notification.
  @IsOptional()
  @IsString()
  GUPSHUP_API_KEY?: string;

  @IsOptional()
  @IsString()
  GUPSHUP_SOURCE_PHONE?: string;

  @IsOptional()
  @IsString()
  GUPSHUP_APP_NAME?: string;

  @IsOptional()
  @IsString()
  GUPSHUP_TEMPLATES?: string;

  // Web Push (PushService). Both keys unset simply disables push; generate a pair with
  // `npx web-push generate-vapid-keys`. The private key is a secret.
  @IsOptional()
  @IsString()
  VAPID_PUBLIC_KEY?: string;

  @IsOptional()
  @IsString()
  VAPID_PRIVATE_KEY?: string;

  @IsOptional()
  @IsString()
  VAPID_SUBJECT?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  TRACKING_PROVIDER_TIMEOUT_MS?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  TRACKING_CACHE_TTL_ACTIVE_SECONDS?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  TRACKING_CACHE_TTL_TERMINAL_SECONDS?: number;

  // How long a RATED quote's computed provider options stay selectable before the customer
  // must request a fresh quote (Section: Quote expiration). Defaults to 48 at the call site.
  @IsOptional()
  @IsInt()
  @Min(1)
  QUOTE_VALIDITY_HOURS?: number;

  @IsOptional()
  @IsString()
  WHATSAPP_WEBHOOK_VERIFY_TOKEN?: string;

  // Meta App Secret — signs the X-Hub-Signature-256 header on every inbound webhook POST.
  // Optional so the app still boots before a real WABA exists; the webhook POST handler itself
  // rejects with 401 if this isn't set (see WhatsAppWebhookController).
  @IsOptional()
  @IsString()
  WHATSAPP_APP_SECRET?: string;

  // YouPI PG, the self-hosted UPI checkout behind "Pay now" (see YoupiClient). Optional as a
  // group: online payment is simply not offered unless all four are set. The API key
  // (mk_live_...) and the webhook secret are two different secrets on the gateway.
  @IsOptional()
  @IsString()
  YOUPI_API_URL?: string;

  @IsOptional()
  @IsString()
  YOUPI_MERCHANT_ID?: string;

  @IsOptional()
  @IsString()
  YOUPI_MERCHANT_API_KEY?: string;

  @IsOptional()
  @IsString()
  @MinLength(16)
  YOUPI_WEBHOOK_SECRET?: string;

  // Optional so the app still boots when ICL isn't the active adapter (e.g. local dev on the
  // stub). ICLShippingProviderAdapter itself throws a clear error if invoked without these set.
  // AWB booking accounts with the Xpresion resellers (see awb-booking/xpresion-accounts.ts).
  // All optional: an account without its login is listed but cannot book.
  @IsOptional()
  @IsString()
  AWB_WORLDFIRST_USER_ID?: string;

  @IsOptional()
  @IsString()
  AWB_WORLDFIRST_PASSWORD?: string;

  @IsOptional()
  @IsString()
  AWB_WORLDFIRST_CUSTOMER_CODE?: string;

  @IsOptional()
  @IsString()
  AWB_WORLDFIRST_URL?: string;

  @IsOptional()
  @IsString()
  AWB_WORLDFIRST_PRINT_URL?: string;

  @IsOptional()
  @IsString()
  AWB_WORLDFIRST_SHIPPING_PROVIDER_CODE?: string;

  @IsOptional()
  @IsString()
  AWB_ATLANTIC_USER_ID?: string;

  @IsOptional()
  @IsString()
  AWB_ATLANTIC_PASSWORD?: string;

  @IsOptional()
  @IsString()
  AWB_ATLANTIC_CUSTOMER_CODE?: string;

  @IsOptional()
  @IsString()
  AWB_ATLANTIC_URL?: string;

  @IsOptional()
  @IsString()
  AWB_ATLANTIC_PRINT_URL?: string;

  @IsOptional()
  @IsString()
  AWB_ATLANTIC_SHIPPING_PROVIDER_CODE?: string;

  @IsOptional()
  @IsString()
  AWB_UNITEDEXPRESS_USER_ID?: string;

  @IsOptional()
  @IsString()
  AWB_UNITEDEXPRESS_PASSWORD?: string;

  @IsOptional()
  @IsString()
  AWB_UNITEDEXPRESS_CUSTOMER_CODE?: string;

  @IsOptional()
  @IsString()
  AWB_UNITEDEXPRESS_URL?: string;

  @IsOptional()
  @IsString()
  AWB_UNITEDEXPRESS_PRINT_URL?: string;

  @IsOptional()
  @IsString()
  AWB_UNITEDEXPRESS_SHIPPING_PROVIDER_CODE?: string;

  @IsOptional()
  @IsString()
  AWB_ICL_USER_ID?: string;

  @IsOptional()
  @IsString()
  AWB_ICL_PASSWORD?: string;

  @IsOptional()
  @IsString()
  AWB_ICL_CUSTOMER_CODE?: string;

  @IsOptional()
  @IsString()
  AWB_ICL_URL?: string;

  @IsOptional()
  @IsString()
  AWB_ICL_PRINT_URL?: string;

  @IsOptional()
  @IsString()
  AWB_ICL_SHIPPING_PROVIDER_CODE?: string;

  @IsOptional()
  @IsString()
  ICL_TRACKING_API_URL?: string;

  @IsOptional()
  @IsString()
  ICL_API_USER_ID?: string;

  @IsOptional()
  @IsString()
  ICL_API_PASSWORD?: string;

  // The OSRM instance cancellation fees are measured against. Optional: unset falls back to the
  // public demo server, which is rate-limited and fine only for development.
  @IsOptional()
  @IsString()
  ROUTING_URL?: string;

  // Optional so the app still boots without Google sign-in configured — GoogleConfiguredGuard
  // gives a clear "not configured" response if /auth/google is hit before these are set, rather
  // than crashing the whole app the way getOrThrow() would at boot.
  @IsOptional()
  @IsString()
  GOOGLE_CLIENT_ID?: string;

  @IsOptional()
  @IsString()
  GOOGLE_CLIENT_SECRET?: string;

  @IsOptional()
  @IsString()
  GOOGLE_CALLBACK_URL?: string;

  // ---------------------------------------------------------------------------
  // S3 — the permanent store for invoice PDFs, company logos and rate-card PDFs.
  // ---------------------------------------------------------------------------
  // There is deliberately NO AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY here. On EC2 the SDK
  // reads the instance IAM role through its default provider chain; adding static keys to this
  // list is what would make committing one possible, so the option does not exist.
  @IsOptional()
  @IsString()
  AWS_REGION?: string;

  // Optional so the app still boots (and /health still answers) with storage unconfigured —
  // StorageService throws a named error on first use instead, which is far easier to diagnose
  // than a boot loop. Every deployment that issues invoices must set it.
  @IsOptional()
  @IsString()
  S3_BUCKET_NAME?: string;
}

export function validateEnv(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const validated = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });

  const errors = validateSync(validated, { skipMissingProperties: false });

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration:\n${errors.toString()}`);
  }

  return validated;
}
