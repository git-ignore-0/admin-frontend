# CMS Admin Technical Reference

Django Core owns identity, permissions, data, and business rules. CMS Admin provides the interface and calls Core through a same-origin backend for frontend (BFF). Farmer Web has its own routes, BFF, and data scope.

## Source Code and Responsibilities

| Topic                                                              | Source in this repository                                                                                                                           |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routes, authenticated layout, and navigation                       | [App Router](../app), [navigation definitions](../lib/admin-navigation.ts)                                                                          |
| Allowed Core endpoints, methods, identifiers, and query parameters | [BFF allowlist](../lib/backend-target.ts), [endpoint fixtures](../tests/fixtures/bff-endpoints.tsv)                                                 |
| API client, response normalization, and pagination                 | [API client](../lib/client-api.ts), [response validation](../lib/api-response.ts), [pagination hook](../lib/use-paginated-list.ts)                  |
| Session-scoped cache, translations, and theming                    | [Query provider](../components/admin-query-provider.tsx), [Vietnamese and English dictionary](../lib/admin-i18n.ts), [theme](../lib/admin-theme.ts) |
| Stack, configuration, and operational commands                     | [Package manifest](../package.json), [development and deployment](development.md)                                                                   |

Admin routes live in the `app/(admin)` route group. The layout redirects users without a session to `/login`. See the [Django Core documentation](https://github.com/git-ignore-0/backend/blob/dev/docs/backend.md) for permissions, validation, and API contracts.

## OAuth Sessions and BFF

| Step                     | Contract                                                                                                                                                                                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sign in                  | `GET /api/auth/login` generates state and a PKCE S256 challenge. The callback exchanges the code through the confidential client, then reads `/api/v1/admin/session`. CMS Admin requests the `profile email content:manage` scopes. Core checks the admin scope and `website_admin` group. |
| Session cookie           | The AES-256-GCM-encrypted cookie stores the access and refresh tokens. It uses HttpOnly and SameSite=Lax, with Secure enabled in production. A unique session ID prevents a late refresh from overwriting a newer session. Rotating `ADMIN_SESSION_SECRET` invalidates CMS sessions.       |
| Read and write Core data | The browser calls `/api/backend/<path>`. The BFF checks the allowlist and `X-NFV-Admin-Session` binding before adding the bearer token on the server. Mutations require an Origin header matching `ADMIN_ORIGIN` and `X-NFV-Admin-Request: 1`. Core checks permissions for each endpoint.  |
| Sign out                 | `POST /api/auth/logout` checks the Origin header and the form's session binding. Django and Flarum have separate sessions.                                                                                                                                                                 |

The BFF refreshes access tokens with fewer than 30 seconds until expiration and deduplicates refreshes within each process. It uses `private, no-store`, forwards response streams and download headers, keeps HTTP 204 responses bodyless, and rejects upstream redirects.

An upstream 401 ends the corresponding session. Connection errors return 502. A timeout after 10 seconds waiting for upstream response headers returns 504.

See [session management](../lib/session.ts), [OAuth](../lib/oauth.ts), [CSRF protection](../lib/csrf.ts), and the [BFF route](../app/api/backend/%5B...path%5D/route.ts).

## Request and State Lifecycle

- **State ownership.** The URL holds applied filters and the current page. The QueryClient holds Core data for the session. Forms hold drafts. Include the record identifier, filters, page, and locale in the query key when they affect the payload.
- **Reads.** Pass an `AbortSignal` and discard stale responses based on the read request, session, record, and revision. Use `api<T>` for `data`, `apiEnvelope` when metadata is needed, and `response: "no-content"` for 204. Validate response shapes before caching them.
- **Writes.** Use the capability and version supplied by Core. On conflict, preserve the draft and refetch the record. If the response is lost, preserve the original intent, key, and payload where the endpoint supports this, block conflicting operations, and reconcile against the original record. A replay requires user action and preserves the original intent. Some endpoints provide dedicated receipts.
- **Cache.** Invalidate related queries after a valid response. When updating a detail query directly, use the authoritative response. A transient read error may leave the correct query's snapshot visible while read access remains valid. Clear affected data when the session changes or access is revoked. `csrf_rejected` rejects only the attempted write.

`AdminQueryProvider` keeps the same QueryClient across navigation and locale changes within a document. AppShell rechecks the session binding on restoration from the back/forward cache. Farmer Web uses a separate QueryClient scoped to its token.

Automatic retries are disabled for queries and mutations. Before updating the cache after an asynchronous operation, confirm that the session and request are still current.

## UI Foundation

| Component                     | Usage                                                                                                                                                                                                                                                      |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Theme, locale, and navigation | Use Mantine 8, Tabler Icons, and [AdminUiProvider](../components/admin-ui-provider.tsx). Use the theme for tokens and states, with CSS modules where needed. AppShell owns the sidebar and breadcrumbs. Child routes supply dynamic labels.                |
| Lists                         | [ListToolbar](../components/list-toolbar.tsx) keeps filter drafts until the user selects Apply. [DataListPaper](../components/data-list-paper.tsx) gives the table horizontal scrolling and places pagination outside the scroll area.                     |
| Details and confirmations     | The [record detail drawer](../components/record-detail-drawer.ts) preserves context on desktop. A dedicated detail route serves mobile. [ConfirmationDialog](../components/confirmation-dialog.tsx) gives initial focus to Cancel for destructive actions. |
| Shared input controls         | Use [PhoneInput](../components/phone-input.tsx), [AddressFields](../components/address-fields.tsx), and the [rich-text editor](../components/lazy-rich-text-editor.tsx). Preserve validation and data compatibility in the existing adapters.              |

Each module handles its permissions, data, and mutations. UI Foundation supplies controls, focus management, and loading, error, and empty states.

- **Accessibility.** Label inputs, give icon buttons accessible names, and keep focus indicators visible. Restore focus to the opening control when a dialog closes.
- **Dates and locales.** Display times in Vietnam time, with Workshop using the event's time zone. Preserve date-only ISO values. Keep drafts for the same session and record when switching languages.
- **Showcase.** Open `/dev/ui-foundation` after signing in to the development environment.

## Business Contracts

| Domain        | Contract                                                                                                                                                                                                                                                                                               | Source                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Store catalog | `UNIT` sends a whole number of portions and can link to CSA quota. `WEIGHT` supports retail sales at a price in VND/kg. The UI accepts kilograms and sends whole grams. Flows involving WEIGHT use contract version 2 and retain the original contract version on replay.                              | [Commerce API](../lib/commerce-api.ts), [quantity conversion](../lib/commerce-quantity.ts)                   |
| Store orders  | Core owns quotes, snapshot amounts, and workflow capabilities, including those for legacy orders and original CSA orders. A quote is tied to the current draft. Version 2 approval selects one Farm per line. Core allocates batches from that Farm.                                                   | [Store order API](../lib/admin-store-order-api.ts), [order parser](../lib/store-orders.ts)                   |
| CSA           | Legacy quota has a separate source. Membership pricing and duration use snapshot values. The last receipt date is one day before `end_date`. Keep `delivery_date` in `YYYY-MM-DD` format. Selection deadlines and companion order cutoffs use Vietnam time.                                            | [Memberships](../app/%28admin%29/memberships), [CSA rounds](../app/%28admin%29/csa-rounds)                   |
| Farm          | Source and batch writes use the identifier, revision, or generation supplied by Core. Add/Re-add and Bulk Supply look up receipts by `creation_key`. If the response to a batch edit is lost, refetch the batch and check its UUID, version, and generation.                                           | [Farm API](../lib/farms-api.ts)                                                                              |
| Farmer Web    | A link at `/farmer#token=…` supplies the `X-Farm-Token` header to the separate BFF, with `credentials: omit`. Access is scoped to the Farm and token. Clear caches, drafts, and intents when the token changes or access is revoked. Approving a supply request creates a batch in a Core transaction. | [Farmer BFF](../app/api/farmer/%5B...path%5D/route.ts), [Farmer Web client](../components/farmer-supply.tsx) |

Reconcile uncertain writes according to the operation.

- **Store orders.** If the create response is lost, look up `creation_key` or explicitly use `close-creation`. A GET 404 leaves the outcome unresolved. Check receipts against the order UUID, action, and key. Sharing links carry a token in the URL fragment and use `PUBLIC_FE_ORIGIN`.
- **Membership assignment.** The API has no per-submission receipt. Reconcile by user, Farmbrite order reference, plan, pricing option, and start date. A matching record confirms the current data.
- **Farm deletion.** Block writes for the same Farm while DELETE is in flight or its outcome is unknown. A valid DELETE 204 or GET 404 clears the Farm's cached data. A new delete attempt requires confirmation and the current capability.

Account and content lists use the data Core authorizes. When editing a shipping address, use `shipping_address` and `expected_updated_at`. When publishing content, use the endpoint's revision or version and preserve the draft on conflict.
