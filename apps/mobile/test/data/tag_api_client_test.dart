import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:tag_taksi/data/tag_api_client.dart';

class FakeTokenStore implements SessionTokenStore {
  String? access = 'access-token';
  String? refresh = 'refresh-token';
  bool cleared = false;

  @override
  Future<String?> readAccessToken() async => access;

  @override
  Future<String?> readRefreshToken() async => refresh;

  @override
  Future<void> writeTokens({required String accessToken, required String refreshToken}) async {
    access = accessToken;
    refresh = refreshToken;
  }

  @override
  Future<void> clear() async {
    cleared = true;
    access = null;
    refresh = null;
  }
}

void main() {
  test('client sends bearer token and idempotency key for ride request', () async {
    final store = FakeTokenStore();
    http.Request? captured;
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: store,
      client: MockClient((request) async {
        captured = request;
        return http.Response(
          jsonEncode({'rideId': 'ride-1', 'offersCreated': 2}),
          201,
          headers: {'content-type': 'application/json'},
        );
      }),
    );

    final response = await client.requestRide(
      pickupLatitude: 41.0,
      pickupLongitude: 29.0,
      idempotencyKey: 'request-001',
    );

    expect(response['rideId'], 'ride-1');
    expect(captured?.headers['authorization'], 'Bearer access-token');
    expect(captured?.headers['idempotency-key'], 'request-001');
    expect(jsonDecode(captured!.body)['pickup']['latitude'], 41.0);
    client.close();
  });

  test('OTP request returns the server challenge ID and selected language', () async {
    http.Request? captured;
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: FakeTokenStore(),
      client: MockClient((request) async {
        captured = request;
        return http.Response(
          jsonEncode({
            'challengeId': '00000000-0000-4000-8000-000000000001',
            'expiresAt': '2026-12-17T20:00:00.000Z',
          }),
          202,
        );
      }),
    );

    final challengeId = await client.requestOtp(
      '+905551112233',
      language: 'tr',
    );

    expect(challengeId, '00000000-0000-4000-8000-000000000001');
    expect(jsonDecode(captured!.body), {
      'phoneE164': '+905551112233',
      'language': 'tr',
    });
    client.close();
  });

  test('OTP verification stores access and refresh tokens securely', () async {
    final store = FakeTokenStore();
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: store,
      client: MockClient((request) async => http.Response(
        jsonEncode({
          'user': {'id': 'user-1', 'roles': ['passenger']},
          'tokens': {
            'accessToken': 'new-access',
            'refreshToken': 'new-refresh',
            'tokenType': 'Bearer',
          },
        }),
        200,
      )),
    );
    await client.verifyOtp(
      challengeId: '00000000-0000-4000-8000-000000000001',
      phoneE164: '+905551112233',
      code: '123456',
    );
    expect(store.access, 'new-access');
    expect(store.refresh, 'new-refresh');
    client.close();
  });

  test('refresh rotates both tokens and logout clears secure storage', () async {
    final store = FakeTokenStore();
    var callCount = 0;
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: store,
      client: MockClient((request) async {
        callCount++;
        if (request.url.path.endsWith('/refresh')) {
          expect(jsonDecode(request.body)['refreshToken'], 'refresh-token');
          return http.Response(jsonEncode({
            'user': {'id': 'user-1', 'roles': ['passenger']},
            'tokens': {
              'accessToken': 'rotated-access',
              'refreshToken': 'rotated-refresh',
              'tokenType': 'Bearer',
            },
          }), 200);
        }
        return http.Response('', 204);
      }),
    );
    await client.refreshSession();
    expect(store.access, 'rotated-access');
    expect(store.refresh, 'rotated-refresh');
    await client.logout();
    expect(store.cleared, isTrue);
    expect(callCount, 2);
    client.close();
  });

  test('driver wallet returns integer kuruş balance and TRY currency', () async {
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: FakeTokenStore(),
      client: MockClient((request) async {
        expect(request.url.path, '/v1/driver/wallet');
        return http.Response(jsonEncode({
          'balanceMinor': 12345,
          'currency': 'TRY',
        }), 200);
      }),
    );

    final wallet = await client.driverWallet();

    expect(wallet['balanceMinor'], 12345);
    expect(wallet['currency'], 'TRY');
    client.close();
  });

  test('driver presence uses the backend status enum contract', () async {
    http.Request? captured;
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: FakeTokenStore(),
      client: MockClient((request) async {
        captured = request;
        return http.Response('', 204);
      }),
    );

    await client.setDriverPresence(online: true, vehicleId: 'vehicle-1');

    expect(jsonDecode(captured!.body), {
      'status': 'online',
      'vehicleId': 'vehicle-1',
    });
    client.close();
  });

  test('driver vehicle list reads server approval and active state', () async {
    http.Request? captured;
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: FakeTokenStore(),
      client: MockClient((request) async {
        captured = request;
        return http.Response(jsonEncode({
          'vehicles': [{
            'vehicleId': 'vehicle-1',
            'plateNumber': '34ABC123',
            'make': 'Toyota',
            'model': 'Corolla',
            'modelYear': 2022,
            'approvalStatus': 'approved',
            'active': true,
          }],
        }), 200);
      }),
    );

    final vehicles = await client.listDriverVehicles();

    expect(captured?.url.path, '/v1/driver/vehicles');
    expect(vehicles.single['approvalStatus'], 'approved');
    expect(vehicles.single['active'], true);
    client.close();
  });

  test('driver wallet ledger requests only driver account history', () async {
    http.Request? captured;
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: FakeTokenStore(),
      client: MockClient((request) async {
        captured = request;
        return http.Response(jsonEncode({
          'entries': [{
            'entryId': 'entry-1',
            'journalId': 'journal-1',
            'eventType': 'dealer_topup',
            'externalReference': 'TOPUP-1',
            'direction': 'credit',
            'amountMinor': 50000,
            'currency': 'TRY',
            'createdAt': '2026-12-17T12:00:00.000Z',
          }],
        }), 200);
      }),
    );

    final ledger = await client.walletLedger(accountKind: 'driver_available', limit: 5);

    expect(captured?.url.path, '/v1/wallet/ledger');
    expect(captured?.url.queryParameters['accountKind'], 'driver_available');
    expect(captured?.url.queryParameters['limit'], '5');
    expect(ledger['entries'], isA<List<dynamic>>());
    client.close();
  });

  test('API error is surfaced with status and stable error code', () async {
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: FakeTokenStore(),
      client: MockClient((request) async => http.Response(
        jsonEncode({'error': 'forbidden'}),
        403,
      )),
    );
    await expectLater(
      client.currentUser(),
      throwsA(isA<ApiException>()
          .having((error) => error.statusCode, 'statusCode', 403)
          .having((error) => error.code, 'code', 'forbidden')),
    );
    client.close();
  });

  test('missing session token is rejected before network request', () async {
    final store = FakeTokenStore()..access = null;
    var requested = false;
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: store,
      client: MockClient((request) async {
        requested = true;
        return http.Response('{}', 200);
      }),
    );
    await expectLater(client.currentUser(), throwsA(isA<ApiException>()));
    expect(requested, isFalse);
    client.close();
  });

  test('API base URL must use HTTPS outside local development', () {
    expect(
      () => TagApiClient(
        baseUrl: 'http://api.tagtaksi.example',
        tokenStore: FakeTokenStore(),
        client: MockClient((request) async => http.Response('{}', 200)),
      ),
      throwsArgumentError,
    );
  });
}
