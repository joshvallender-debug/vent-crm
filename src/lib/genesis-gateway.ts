/**
 * Compatibility re-export for legacy imports. All requests route directly to
 * same-origin Cloudflare Pages Functions (`/api/*`) via `api-client.ts`.
 */
export {
  apiGetIfChanged as gatewayGetIfChanged,
  apiRequest as gatewayRequest,
  GatewayInvalidFieldsError,
  hasPendingGatewayRequests,
  isEmptyString,
  whenGatewayIdle,
  type ClientOptions,
  type ConditionalGetResult,
  type GatewayInvalidField,
  type GatewayResponse,
} from './api-client';
