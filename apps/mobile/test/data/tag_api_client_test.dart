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

  test('ride request sends optional destination coordinates separately from pickup', () async {
    http.Request? captured;
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: FakeTokenStore(),
      client: MockClient((request) async {
        captured = request;
        return http.Response(jsonEncode({'rideId': 'ride-with-destination'}), 201);
      }),
    );

    await client.requestRide(
      pickupLatitude: 41.0,
      pickupLongitude: 29.0,
      destinationLatitude: 41.1,
      destinationLongitude: 29.1,
      idempotencyKey: 'ride-destination-001',
    );

    final body = jsonDecode(captured!.body) as Map<String, dynamic>;
    expect(body['pickup'], {'latitude': 41.0, 'longitude': 29.0});
    expect(body['destination'], {'latitude': 41.1, 'longitude': 29.1});
    expect(captured!.headers['idempotency-key'], 'ride-destination-001');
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

  test('driver offers are loaded and ride acceptance carries idempotency key', () async {
    final requests = <http.Request>[];
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: FakeTokenStore(),
      client: MockClient((request) async {
        requests.add(request);
        if (request.method == 'GET') {
          return http.Response(jsonEncode({
            'offers': [{
              'rideId': 'ride-1',
              'distanceMeters': 450,
              'pickup': {'latitude': 41.0, 'longitude': 29.0},
              'destination': null,
              'estimatedFareMinor': 12345,
            }],
          }), 200);
        }
        return http.Response(jsonEncode({'rideId': 'ride-1', 'status': 'accepted'}), 200);
      }),
    );

    final offers = await client.driverOffers();
    await client.acceptRide('ride-1', idempotencyKey: 'accept-ride-1');

    expect(offers['offers'], isA<List<dynamic>>());
    expect(requests.last.url.path, '/v1/rides/ride-1/accept');
    expect(requests.last.headers['idempotency-key'], 'accept-ride-1');
    client.close();
  });

  test('driver arrival and ride start call the lifecycle endpoints', () async {
    final requests = <http.Request>[];
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: FakeTokenStore(),
      client: MockClient((request) async {
        requests.add(request);
        return http.Response(jsonEncode({'rideId': 'ride-1', 'status': 'updated'}), 200);
      }),
    );

    await client.markDriverArrived('ride-1', idempotencyKey: 'arrive-1');
    await client.startRide('ride-1', idempotencyKey: 'start-1');

    expect(requests[0].url.path, '/v1/rides/ride-1/arrived');
    expect(requests[0].headers['idempotency-key'], 'arrive-1');
    expect(requests[1].url.path, '/v1/rides/ride-1/start');
    expect(requests[1].headers['idempotency-key'], 'start-1');
    client.close();
  });

  test('ride messages can be loaded and sent with an idempotency key', () async {
    final requests = <http.Request>[];
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: FakeTokenStore(),
      client: MockClient((request) async {
        requests.add(request);
        if (request.method == 'GET') {
          return http.Response(jsonEncode({'messages': []}), 200);
        }
        return http.Response(jsonEncode({'message': {'id': 'message-1'}}), 201);
      }),
    );

    final messages = await client.rideMessages('ride-1');
    await client.sendRideMessage('ride-1', 'Merhaba', idempotencyKey: 'message-001');

    expect(messages['messages'], isEmpty);
    expect(requests[0].url.path, '/v1/rides/ride-1/messages');
    expect(requests[1].url.path, '/v1/rides/ride-1/messages');
    expect(jsonDecode(requests[1].body), {'body': 'Merhaba'});
    expect(requests[1].headers['idempotency-key'], 'message-001');
    client.close();
  });

  test('admin passenger service fee settings use protected GET and PATCH endpoints', () async {
    final requests = <http.Request>[];
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: FakeTokenStore(),
      client: MockClient((request) async {
        requests.add(request);
        return http.Response(jsonEncode({
          'settings': {
            'enabled': true,
            'amountMinor': 2000,
            'vatRateBps': 2000,
            'version': 2,
          },
          'preview': {
            'enabled': true,
            'baseMinor': 2000,
            'vatRateBps': 2000,
            'vatMinor': 400,
            'totalMinor': 2400,
            'currency': 'TRY',
          },
        }), 200);
      }),
    );

    await client.passengerServiceFeeSettings();
    await client.updatePassengerServiceFeeSettings(
      enabled: true,
      amountMinor: 2000,
      vatRateBps: 2000,
      reason: 'approved configuration',
    );

    expect(requests[0].method, 'GET');
    expect(requests[0].url.path, '/v1/admin/passenger-service-fee');
    expect(requests[1].method, 'PATCH');
    expect(requests[1].url.path, '/v1/admin/passenger-service-fee');
    expect(jsonDecode(requests[1].body), {
      'enabled': true,
      'amountMinor': 2000,
      'vatRateBps': 2000,
      'reason': 'approved configuration',
    });
    client.close();
  });

  test('notification inbox loads and mark-read is scoped by notification ID', () async {
    final requests = <http.Request>[];
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: FakeTokenStore(),
      client: MockClient((request) async {
        requests.add(request);
        if (request.method == 'GET') {
          return http.Response(jsonEncode({'notifications': []}), 200);
        }
        return http.Response('', 204);
      }),
    );

    final inbox = await client.notifications(limit: 15);
    await client.markNotificationRead('notification-1');

    expect(inbox['notifications'], isEmpty);
    expect(requests[0].url.path, '/v1/notifications');
    expect(requests[0].url.queryParameters['limit'], '15');
    expect(requests[1].method, 'POST');
    expect(requests[1].url.path, '/v1/notifications/notification-1/read');
    client.close();
  });

  test('ride history requests participant-scoped rides from the API', () async {
    http.Request? captured;
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: FakeTokenStore(),
      client: MockClient((request) async {
        captured = request;
        return http.Response(jsonEncode({'rides': []}), 200);
      }),
    );

    final history = await client.rideHistory(limit: 20);

    expect(history['rides'], isEmpty);
    expect(captured?.url.path, '/v1/rides');
    expect(captured?.url.queryParameters['limit'], '20');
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


  test('push token registration and revocation use authenticated endpoints', () async {
    final requests = <http.Request>[];
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: FakeTokenStore(),
      client: MockClient((request) async {
        requests.add(request);
        return http.Response('', 204);
      }),
    );

    await client.registerPushToken(platform: 'android', token: 'x' * 64);
    await client.revokePushToken('x' * 64);

    expect(requests[0].method, 'POST');
    expect(requests[0].url.path, '/v1/me/push-token');
    expect(jsonDecode(requests[0].body), {
      'platform': 'android',
      'token': 'x' * 64,
    });
    expect(requests[0].headers['authorization'], 'Bearer access-token');
    expect(requests[1].method, 'DELETE');
    expect(requests[1].url.path, '/v1/me/push-token');
    expect(jsonDecode(requests[1].body), {'token': 'x' * 64});
    client.close();
  });

  test('push token registration rejects unsupported platforms', () async {
    final client = TagApiClient(
      baseUrl: 'https://api.tagtaksi.example',
      tokenStore: FakeTokenStore(),
      client: MockClient((_) async => http.Response('', 204)),
    );
    await expectLater(
      client.registerPushToken(platform: 'web', token: 'x' * 64),
      throwsArgumentError,
    );
    client.close();
  });

}
