# Firebase Cloud Messaging

## Server configuration

Set `FCM_SERVICE_ACCOUNT_JSON` as a protected server environment secret containing the Firebase service-account JSON. Never commit this value or include it in a mobile build. The service account needs permission to send Firebase Cloud Messaging messages for the configured project.

The API exchanges a short-lived OAuth access token using the service-account JWT flow and calls the FCM HTTP v1 API. Access tokens are cached in memory until shortly before expiry.

## Device token lifecycle

Authenticated mobile clients register the FCM token using:

- `POST /v1/me/push-token` with `{ "platform": "android" | "ios", "token": "..." }`.
- `DELETE /v1/me/push-token` with `{ "token": "..." }` on logout or token rotation.

The token is associated with the authenticated user, not a client-supplied user ID. Migration `0021_device_push_tokens.sql` must be applied first.

## Delivery behavior

- Push outbox rows are claimed with `FOR UPDATE SKIP LOCKED`.
- Provider calls occur after the claim transaction commits.
- Temporary failures use bounded exponential retry; exhausted rows are marked failed.
- Notifications contain a generic localized visible message and data fields for the app to route to the relevant screen.
- Push payloads intentionally exclude ride addresses, message bodies, meter amounts, and other sensitive content.
- Delivery is at-least-once. Mobile clients should deduplicate using `notificationId` / `idempotencyKey`.

## Remaining mobile setup

The Flutter applications still need Firebase project configuration, FCM SDK setup, runtime notification permission handling, token refresh registration, foreground/background message handlers, and real Android/iOS device tests. The backend adapter alone does not prove that push notifications appear on a user's phone.
