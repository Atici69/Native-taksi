import 'dart:convert';
import 'dart:math';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

abstract interface class SessionTokenStore {
  Future<String?> readAccessToken();
  Future<String?> readRefreshToken();
  Future<void> writeTokens({required String accessToken, required String refreshToken});
  Future<void> clear();
}

class FlutterSecureSessionTokenStore implements SessionTokenStore {
  FlutterSecureSessionTokenStore([FlutterSecureStorage? storage])
      : _storage = storage ?? const FlutterSecureStorage();

  final FlutterSecureStorage _storage;
  static const _accessKey = 'tag_access_token';
  static const _refreshKey = 'tag_refresh_token';

  @override
  Future<String?> readAccessToken() => _storage.read(key: _accessKey);

  @override
  Future<String?> readRefreshToken() => _storage.read(key: _refreshKey);

  @override
  Future<void> writeTokens({
    required String accessToken,
    required String refreshToken,
  }) async {
    if (accessToken.isEmpty || refreshToken.isEmpty) {
      throw ArgumentError('Both session tokens are required.');
    }
    await _storage.write(key: _accessKey, value: accessToken);
    await _storage.write(key: _refreshKey, value: refreshToken);
  }

  @override
  Future<void> clear() async {
    await _storage.delete(key: _accessKey);
    await _storage.delete(key: _refreshKey);
  }
}

class ApiException implements Exception {
  const ApiException(this.statusCode, this.code);

  final int statusCode;
  final String code;

  @override
  String toString() => 'API request failed ($statusCode): $code';
}

class TagApiClient {
  TagApiClient({
    required String baseUrl,
    required SessionTokenStore tokenStore,
    http.Client? client,
  })  : _baseUri = _validateBaseUri(baseUrl),
        _tokenStore = tokenStore,
        _client = client ?? http.Client();

  final Uri _baseUri;
  final SessionTokenStore _tokenStore;
  final http.Client _client;

  static Uri _validateBaseUri(String value) {
    final uri = Uri.tryParse(value.trim());
    if (uri == null || !uri.hasAuthority ||
        !(uri.scheme == 'https' ||
            (uri.scheme == 'http' &&
                (uri.host == 'localhost' || uri.host == '10.0.2.2')))) {
      throw ArgumentError('API_BASE_URL must use HTTPS (HTTP is allowed only for local development).');
    }
    return uri;
  }

  static String newIdempotencyKey() {
    final random = Random.secure();
    final bytes = List<int>.generate(24, (_) => random.nextInt(256));
    return base64Url.encode(bytes).replaceAll('=', '');
  }

  Uri _uri(String path) => _baseUri.resolve(path);

  Future<Map<String, dynamic>> _request(
    String method,
    String path, {
    Map<String, dynamic>? body,
    Map<String, String>? extraHeaders,
    bool authenticated = true,
  }) async {
    final headers = <String, String>{
      'accept': 'application/json',
      if (body != null) 'content-type': 'application/json',
      ...?extraHeaders,
    };
    if (authenticated) {
      final token = await _tokenStore.readAccessToken();
      if (token == null || token.isEmpty) {
        throw const ApiException(401, 'session_required');
      }
      headers['authorization'] = 'Bearer $token';
    }

    final request = http.Request(method, _uri(path))..headers.addAll(headers);
    if (body != null) request.body = jsonEncode(body);
    final streamed = await _client.send(request);
    final response = await http.Response.fromStream(streamed);
    final decoded = response.body.isEmpty
        ? <String, dynamic>{}
        : _decodeObject(response.body);

    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw ApiException(
        response.statusCode,
        decoded['error']?.toString() ?? 'http_error',
      );
    }
    return decoded;
  }

  Map<String, dynamic> _decodeObject(String source) {
    final decoded = jsonDecode(source);
    if (decoded is Map<String, dynamic>) return decoded;
    throw const FormatException('API response must be a JSON object.');
  }

  Future<String> requestOtp(String phoneE164, {String language = 'tr'}) async {
    if (!RegExp(r'^\+[1-9]\d{7,14}$').hasMatch(phoneE164)) {
      throw ArgumentError.value(phoneE164, 'phoneE164', 'Must be an E.164 phone number.');
    }
    if (!const {'tr', 'en', 'ar'}.contains(language)) {
      throw ArgumentError.value(language, 'language', 'Unsupported language.');
    }
    final response = await _request(
      'POST',
      '/v1/auth/otp/request',
      body: {'phoneE164': phoneE164, 'language': language},
      authenticated: false,
    );
    final challengeId = response['challengeId']?.toString();
    if (challengeId == null ||
        !RegExp(r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$').hasMatch(challengeId)) {
      throw const FormatException('OTP request response did not contain a valid challenge ID.');
    }
    return challengeId;
  }

  Future<void> verifyOtp({
    required String challengeId,
    required String phoneE164,
    required String code,
  }) async {
    if (!RegExp(r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$').hasMatch(challengeId)) {
      throw ArgumentError.value(challengeId, 'challengeId', 'Must be a UUID.');
    }
    if (!RegExp(r'^\+[1-9]\d{7,14}$').hasMatch(phoneE164)) {
      throw ArgumentError.value(phoneE164, 'phoneE164', 'Must be an E.164 phone number.');
    }
    if (!RegExp(r'^\d{6}$').hasMatch(code)) {
      throw ArgumentError.value(code, 'code', 'Must be a six-digit OTP.');
    }
    final response = await _request(
      'POST',
      '/v1/auth/otp/verify',
      body: {
        'challengeId': challengeId,
        'phoneE164': phoneE164,
        'code': code,
      },
      authenticated: false,
    );
    final tokens = response['tokens'];
    if (tokens is! Map<String, dynamic>) {
      throw const FormatException('OTP verification response did not contain a tokens object.');
    }
    final access = tokens['accessToken']?.toString();
    final refresh = tokens['refreshToken']?.toString();
    if (access == null || access.isEmpty || refresh == null || refresh.isEmpty) {
      throw const FormatException('OTP verification response did not contain valid session tokens.');
    }
    await _tokenStore.writeTokens(accessToken: access, refreshToken: refresh);
  }

  Future<void> refreshSession() async {
    final refresh = await _tokenStore.readRefreshToken();
    if (refresh == null || refresh.isEmpty) {
      throw const ApiException(401, 'refresh_session_required');
    }
    final response = await _request(
      'POST',
      '/v1/auth/refresh',
      body: {'refreshToken': refresh},
      authenticated: false,
    );
    final tokens = response['tokens'];
    if (tokens is! Map<String, dynamic>) {
      throw const FormatException('Refresh response did not contain a tokens object.');
    }
    final access = tokens['accessToken']?.toString();
    final nextRefresh = tokens['refreshToken']?.toString();
    if (access == null || access.isEmpty ||
        nextRefresh == null || nextRefresh.isEmpty) {
      throw const FormatException('Refresh response did not contain valid rotated session tokens.');
    }
    await _tokenStore.writeTokens(accessToken: access, refreshToken: nextRefresh);
  }

  Future<void> logout() async {
    try {
      await _request('POST', '/v1/auth/logout');
    } finally {
      await _tokenStore.clear();
    }
  }

  Future<Map<String, dynamic>> currentUser() => _request('GET', '/v1/me');

  Future<Map<String, dynamic>> requestRide({
    required double pickupLatitude,
    required double pickupLongitude,
    double? destinationLatitude,
    double? destinationLongitude,
    String? idempotencyKey,
  }) {
    if ((destinationLatitude == null) != (destinationLongitude == null)) {
      throw ArgumentError("Both destination coordinates must be supplied together.");
    }
    final destinationProvided = destinationLatitude != null && destinationLongitude != null;
    return _request(
      'POST',
      '/v1/rides',
      body: {
        'pickup': {
          'latitude': pickupLatitude,
          'longitude': pickupLongitude,
        },
        if (destinationProvided)
          'destination': {
            'latitude': destinationLatitude,
            'longitude': destinationLongitude,
          },
      },
      extraHeaders: {
        'idempotency-key': idempotencyKey ?? newIdempotencyKey(),
      },
    );
  }

  Future<Map<String, dynamic>> rideHistory({int limit = 30}) =>
      _request('GET', '/v1/rides?limit=$limit');

  Future<Map<String, dynamic>> getRide(String rideId) =>
      _request('GET', '/v1/rides/${Uri.encodeComponent(rideId)}');

  Future<Map<String, dynamic>> driverOffers() =>
      _request('GET', '/v1/driver/offers');

  Future<Map<String, dynamic>> acceptRide(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/accept',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> markDriverArrived(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/arrived',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> startRide(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/start',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> cancelRide(
    String rideId, {
    required String reason,
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/cancel',
        body: {'reason': reason},
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> setLocationConsent(bool granted) =>
      _request(
        'POST',
        '/v1/driver/location-consent',
        body: {'granted': granted},
      );

  Future<Map<String, dynamic>> setDriverPresence({
    required bool online,
    String? vehicleId,
  }) =>
      _request(
        'POST',
        '/v1/driver/presence',
        body: {
          'status': online ? 'online' : 'offline',
          if (vehicleId != null) 'vehicleId': vehicleId,
        },
      );

  Future<Map<String, dynamic>> publishDriverLocation({
    required double latitude,
    required double longitude,
    required double accuracyMeters,
  }) =>
      _request(
        'POST',
        '/v1/driver/location',
        body: {
          'latitude': latitude,
          'longitude': longitude,
          'accuracyMeters': accuracyMeters,
        },
      );

  Future<Map<String, dynamic>> sendRideMessage(
    String rideId,
    String body, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/messages',
        body: {'body': body},
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> rideMessages(String rideId, {int limit = 50}) =>
      _request(
        'GET',
        '/v1/rides/${Uri.encodeComponent(rideId)}/messages?limit=$limit',
      );

  Future<Map<String, dynamic>> notifications({int limit = 30}) =>
      _request('GET', '/v1/notifications?limit=$limit');

  Future<Map<String, dynamic>> driverWallet() =>
      _request('GET', '/v1/driver/wallet');

  Future<Map<String, dynamic>> dealerWallet() =>
      _request('GET', '/v1/dealer/wallet');

  Future<Map<String, dynamic>> dealerDrivers() =>
      _request('GET', '/v1/dealer/drivers');

  Future<Map<String, dynamic>> walletLedger({
    required String accountKind,
    int limit = 50,
  }) {
    if (!const {'driver_available', 'dealer_clearing'}.contains(accountKind) ||
        limit < 1 || limit > 100) {
      throw ArgumentError('Wallet ledger query is invalid.');
    }
    return _request('GET', '/v1/wallet/ledger?accountKind=$accountKind&limit=$limit');
  }

  Future<Map<String, dynamic>> createDriverApplication() =>
      _request('POST', '/v1/driver/applications', body: const {});

  Future<Map<String, dynamic>> submitDriverApplication() =>
      _request('POST', '/v1/driver/applications/submit', body: const {});

  Future<Map<String, dynamic>> registerVehicle({
    required String plateNumber,
    required String make,
    required String model,
    int? modelYear,
  }) =>
      _request(
        'POST',
        '/v1/driver/vehicles',
        body: {
          'plateNumber': plateNumber,
          'make': make,
          'model': model,
          if (modelYear != null) 'modelYear': modelYear,
        },
      );

  Future<Map<String, dynamic>> activateVehicle(String vehicleId) =>
      _request(
        'POST',
        '/v1/driver/vehicles/${Uri.encodeComponent(vehicleId)}/activate',
        body: const {},
      );

  Future<Map<String, dynamic>> createDocumentUploadIntent({
    required String documentType,
    required String contentType,
    required int sizeBytes,
  }) =>
      _request(
        'POST',
        '/v1/driver/documents/upload-intent',
        body: {
          'documentType': documentType,
          'contentType': contentType,
          'sizeBytes': sizeBytes,
        },
      );

  Future<Map<String, dynamic>> finalizeDocumentUpload({
    required String documentType,
    required String objectKey,
  }) =>
      _request(
        'POST',
        '/v1/driver/documents/finalize',
        body: {
          'documentType': documentType,
          'objectKey': objectKey,
        },
      );

  Future<Map<String, dynamic>> currentTariff({
    required String regionCode,
    required String vehicleClass,
  }) =>
      _request(
        'GET',
        '/v1/tariffs/current?regionCode=${Uri.encodeQueryComponent(regionCode)}&vehicleClass=${Uri.encodeQueryComponent(vehicleClass)}',
        authenticated: false,
      );

  Future<Map<String, dynamic>> estimateFare({
    required String regionCode,
    required String vehicleClass,
    required int distanceMeters,
    required int durationSeconds,
  }) =>
      _request(
        'POST',
        '/v1/tariffs/estimate',
        body: {
          'regionCode': regionCode,
          'vehicleClass': vehicleClass,
          'distanceMeters': distanceMeters,
          'durationSeconds': durationSeconds,
        },
      );

  Future<Map<String, dynamic>> markNotificationRead(String notificationId) =>
      _request(
        'POST',
        '/v1/notifications/${Uri.encodeComponent(notificationId)}/read',
        body: const {},
      );

  Future<Map<String, dynamic>> provisionWalletAccounts() =>
      _request('POST', '/v1/wallet/provision', body: const {});

  Future<Map<String, dynamic>> dealerTopUpDriver({
    required String driverId,
    required int amountMinor,
    required String externalReference,
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/dealer/drivers/${Uri.encodeComponent(driverId)}/wallet/topups',
        body: {
          'amountMinor': amountMinor,
          'externalReference': externalReference,
        },
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  void close() => _client.close();
}
).hasMatch(phoneE164)) {
      throw ArgumentError.value(phoneE164, 'phoneE164', 'Must be an E.164 phone number.');
    }
    if (!const {'tr', 'en', 'ar'}.contains(language)) {
      throw ArgumentError.value(language, 'language', 'Unsupported language.');
    }
    final response = await _request(
      'POST',
      '/v1/auth/otp/request',
      body: {'phoneE164': phoneE164, 'language': language},
      authenticated: false,
    );
    final challengeId = response['challengeId']?.toString();
    if (challengeId == null ||
        !RegExp(r'^[0-9a-fA-F-]{36}

  Future<void> refreshSession() async {
    final refresh = await _tokenStore.readRefreshToken();
    if (refresh == null || refresh.isEmpty) {
      throw const ApiException(401, 'refresh_session_required');
    }
    final response = await _request(
      'POST',
      '/v1/auth/refresh',
      body: {'refreshToken': refresh},
      authenticated: false,
    );
    final access = response['accessToken']?.toString();
    final nextRefresh = response['refreshToken']?.toString();
    if (access == null || nextRefresh == null) {
      throw const FormatException('Refresh response did not contain rotated session tokens.');
    }
    await _tokenStore.writeTokens(accessToken: access, refreshToken: nextRefresh);
  }

  Future<void> logout() async {
    try {
      await _request('POST', '/v1/auth/logout');
    } finally {
      await _tokenStore.clear();
    }
  }

  Future<Map<String, dynamic>> currentUser() => _request('GET', '/v1/me');

  Future<Map<String, dynamic>> requestRide({
    required double pickupLatitude,
    required double pickupLongitude,
    double? destinationLatitude,
    double? destinationLongitude,
    String? idempotencyKey,
  }) {
    if ((destinationLatitude == null) != (destinationLongitude == null)) {
      throw ArgumentError("Both destination coordinates must be supplied together.");
    }
    final destinationProvided = destinationLatitude != null && destinationLongitude != null;
    return _request(
      'POST',
      '/v1/rides',
      body: {
        'pickup': {
          'latitude': pickupLatitude,
          'longitude': pickupLongitude,
        },
        if (destinationProvided)
          'destination': {
            'latitude': destinationLatitude,
            'longitude': destinationLongitude,
          },
      },
      extraHeaders: {
        'idempotency-key': idempotencyKey ?? newIdempotencyKey(),
      },
    );
  }

  Future<Map<String, dynamic>> rideHistory({int limit = 30}) =>
      _request('GET', '/v1/rides?limit=$limit');

  Future<Map<String, dynamic>> getRide(String rideId) =>
      _request('GET', '/v1/rides/${Uri.encodeComponent(rideId)}');

  Future<Map<String, dynamic>> driverOffers() =>
      _request('GET', '/v1/driver/offers');

  Future<Map<String, dynamic>> acceptRide(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/accept',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> markDriverArrived(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/arrived',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> startRide(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/start',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> cancelRide(
    String rideId, {
    required String reason,
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/cancel',
        body: {'reason': reason},
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> setLocationConsent(bool granted) =>
      _request(
        'POST',
        '/v1/driver/location-consent',
        body: {'granted': granted},
      );

  Future<Map<String, dynamic>> setDriverPresence({
    required bool online,
    String? vehicleId,
  }) =>
      _request(
        'POST',
        '/v1/driver/presence',
        body: {
          'online': online,
          if (vehicleId != null) 'vehicleId': vehicleId,
        },
      );

  Future<Map<String, dynamic>> publishDriverLocation({
    required double latitude,
    required double longitude,
    required double accuracyMeters,
  }) =>
      _request(
        'POST',
        '/v1/driver/location',
        body: {
          'latitude': latitude,
          'longitude': longitude,
          'accuracyMeters': accuracyMeters,
        },
      );

  Future<Map<String, dynamic>> sendRideMessage(
    String rideId,
    String body, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/messages',
        body: {'body': body},
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> rideMessages(String rideId, {int limit = 50}) =>
      _request(
        'GET',
        '/v1/rides/${Uri.encodeComponent(rideId)}/messages?limit=$limit',
      );

  Future<Map<String, dynamic>> notifications({int limit = 30}) =>
      _request('GET', '/v1/notifications?limit=$limit');

  Future<Map<String, dynamic>> driverWallet() =>
      _request('GET', '/v1/driver/wallet');

  Future<Map<String, dynamic>> dealerWallet() =>
      _request('GET', '/v1/dealer/wallet');

  Future<Map<String, dynamic>> dealerDrivers() =>
      _request('GET', '/v1/dealer/drivers');

  Future<Map<String, dynamic>> walletLedger({
    required String accountKind,
    int limit = 50,
  }) {
    if (!const {'driver_available', 'dealer_clearing'}.contains(accountKind) ||
        limit < 1 || limit > 100) {
      throw ArgumentError('Wallet ledger query is invalid.');
    }
    return _request('GET', '/v1/wallet/ledger?accountKind=$accountKind&limit=$limit');
  }

  Future<Map<String, dynamic>> createDriverApplication() =>
      _request('POST', '/v1/driver/applications', body: const {});

  Future<Map<String, dynamic>> submitDriverApplication() =>
      _request('POST', '/v1/driver/applications/submit', body: const {});

  Future<Map<String, dynamic>> registerVehicle({
    required String plateNumber,
    required String make,
    required String model,
    int? modelYear,
  }) =>
      _request(
        'POST',
        '/v1/driver/vehicles',
        body: {
          'plateNumber': plateNumber,
          'make': make,
          'model': model,
          if (modelYear != null) 'modelYear': modelYear,
        },
      );

  Future<Map<String, dynamic>> activateVehicle(String vehicleId) =>
      _request(
        'POST',
        '/v1/driver/vehicles/${Uri.encodeComponent(vehicleId)}/activate',
        body: const {},
      );

  Future<Map<String, dynamic>> createDocumentUploadIntent({
    required String documentType,
    required String contentType,
    required int sizeBytes,
  }) =>
      _request(
        'POST',
        '/v1/driver/documents/upload-intent',
        body: {
          'documentType': documentType,
          'contentType': contentType,
          'sizeBytes': sizeBytes,
        },
      );

  Future<Map<String, dynamic>> finalizeDocumentUpload({
    required String documentType,
    required String objectKey,
  }) =>
      _request(
        'POST',
        '/v1/driver/documents/finalize',
        body: {
          'documentType': documentType,
          'objectKey': objectKey,
        },
      );

  Future<Map<String, dynamic>> currentTariff({
    required String regionCode,
    required String vehicleClass,
  }) =>
      _request(
        'GET',
        '/v1/tariffs/current?regionCode=${Uri.encodeQueryComponent(regionCode)}&vehicleClass=${Uri.encodeQueryComponent(vehicleClass)}',
        authenticated: false,
      );

  Future<Map<String, dynamic>> estimateFare({
    required String regionCode,
    required String vehicleClass,
    required int distanceMeters,
    required int durationSeconds,
  }) =>
      _request(
        'POST',
        '/v1/tariffs/estimate',
        body: {
          'regionCode': regionCode,
          'vehicleClass': vehicleClass,
          'distanceMeters': distanceMeters,
          'durationSeconds': durationSeconds,
        },
      );

  Future<Map<String, dynamic>> markNotificationRead(String notificationId) =>
      _request(
        'POST',
        '/v1/notifications/${Uri.encodeComponent(notificationId)}/read',
        body: const {},
      );

  Future<Map<String, dynamic>> provisionWalletAccounts() =>
      _request('POST', '/v1/wallet/provision', body: const {});

  Future<Map<String, dynamic>> dealerTopUpDriver({
    required String driverId,
    required int amountMinor,
    required String externalReference,
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/dealer/drivers/${Uri.encodeComponent(driverId)}/wallet/topups',
        body: {
          'amountMinor': amountMinor,
          'externalReference': externalReference,
        },
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  void close() => _client.close();
}
).hasMatch(challengeId)) {
      throw const FormatException('OTP request response did not contain a valid challenge ID.');
    }
    return challengeId;
  }

  Future<void> verifyOtp({
    required String challengeId,
    required String phoneE164,
    required String code,
  }) async {
    if (!RegExp(r'^[0-9a-fA-F-]{36}

  Future<void> refreshSession() async {
    final refresh = await _tokenStore.readRefreshToken();
    if (refresh == null || refresh.isEmpty) {
      throw const ApiException(401, 'refresh_session_required');
    }
    final response = await _request(
      'POST',
      '/v1/auth/refresh',
      body: {'refreshToken': refresh},
      authenticated: false,
    );
    final access = response['accessToken']?.toString();
    final nextRefresh = response['refreshToken']?.toString();
    if (access == null || nextRefresh == null) {
      throw const FormatException('Refresh response did not contain rotated session tokens.');
    }
    await _tokenStore.writeTokens(accessToken: access, refreshToken: nextRefresh);
  }

  Future<void> logout() async {
    try {
      await _request('POST', '/v1/auth/logout');
    } finally {
      await _tokenStore.clear();
    }
  }

  Future<Map<String, dynamic>> currentUser() => _request('GET', '/v1/me');

  Future<Map<String, dynamic>> requestRide({
    required double pickupLatitude,
    required double pickupLongitude,
    double? destinationLatitude,
    double? destinationLongitude,
    String? idempotencyKey,
  }) {
    if ((destinationLatitude == null) != (destinationLongitude == null)) {
      throw ArgumentError("Both destination coordinates must be supplied together.");
    }
    final destinationProvided = destinationLatitude != null && destinationLongitude != null;
    return _request(
      'POST',
      '/v1/rides',
      body: {
        'pickup': {
          'latitude': pickupLatitude,
          'longitude': pickupLongitude,
        },
        if (destinationProvided)
          'destination': {
            'latitude': destinationLatitude,
            'longitude': destinationLongitude,
          },
      },
      extraHeaders: {
        'idempotency-key': idempotencyKey ?? newIdempotencyKey(),
      },
    );
  }

  Future<Map<String, dynamic>> rideHistory({int limit = 30}) =>
      _request('GET', '/v1/rides?limit=$limit');

  Future<Map<String, dynamic>> getRide(String rideId) =>
      _request('GET', '/v1/rides/${Uri.encodeComponent(rideId)}');

  Future<Map<String, dynamic>> driverOffers() =>
      _request('GET', '/v1/driver/offers');

  Future<Map<String, dynamic>> acceptRide(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/accept',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> markDriverArrived(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/arrived',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> startRide(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/start',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> cancelRide(
    String rideId, {
    required String reason,
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/cancel',
        body: {'reason': reason},
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> setLocationConsent(bool granted) =>
      _request(
        'POST',
        '/v1/driver/location-consent',
        body: {'granted': granted},
      );

  Future<Map<String, dynamic>> setDriverPresence({
    required bool online,
    String? vehicleId,
  }) =>
      _request(
        'POST',
        '/v1/driver/presence',
        body: {
          'online': online,
          if (vehicleId != null) 'vehicleId': vehicleId,
        },
      );

  Future<Map<String, dynamic>> publishDriverLocation({
    required double latitude,
    required double longitude,
    required double accuracyMeters,
  }) =>
      _request(
        'POST',
        '/v1/driver/location',
        body: {
          'latitude': latitude,
          'longitude': longitude,
          'accuracyMeters': accuracyMeters,
        },
      );

  Future<Map<String, dynamic>> sendRideMessage(
    String rideId,
    String body, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/messages',
        body: {'body': body},
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> rideMessages(String rideId, {int limit = 50}) =>
      _request(
        'GET',
        '/v1/rides/${Uri.encodeComponent(rideId)}/messages?limit=$limit',
      );

  Future<Map<String, dynamic>> notifications({int limit = 30}) =>
      _request('GET', '/v1/notifications?limit=$limit');

  Future<Map<String, dynamic>> driverWallet() =>
      _request('GET', '/v1/driver/wallet');

  Future<Map<String, dynamic>> dealerWallet() =>
      _request('GET', '/v1/dealer/wallet');

  Future<Map<String, dynamic>> dealerDrivers() =>
      _request('GET', '/v1/dealer/drivers');

  Future<Map<String, dynamic>> walletLedger({
    required String accountKind,
    int limit = 50,
  }) {
    if (!const {'driver_available', 'dealer_clearing'}.contains(accountKind) ||
        limit < 1 || limit > 100) {
      throw ArgumentError('Wallet ledger query is invalid.');
    }
    return _request('GET', '/v1/wallet/ledger?accountKind=$accountKind&limit=$limit');
  }

  Future<Map<String, dynamic>> createDriverApplication() =>
      _request('POST', '/v1/driver/applications', body: const {});

  Future<Map<String, dynamic>> submitDriverApplication() =>
      _request('POST', '/v1/driver/applications/submit', body: const {});

  Future<Map<String, dynamic>> registerVehicle({
    required String plateNumber,
    required String make,
    required String model,
    int? modelYear,
  }) =>
      _request(
        'POST',
        '/v1/driver/vehicles',
        body: {
          'plateNumber': plateNumber,
          'make': make,
          'model': model,
          if (modelYear != null) 'modelYear': modelYear,
        },
      );

  Future<Map<String, dynamic>> activateVehicle(String vehicleId) =>
      _request(
        'POST',
        '/v1/driver/vehicles/${Uri.encodeComponent(vehicleId)}/activate',
        body: const {},
      );

  Future<Map<String, dynamic>> createDocumentUploadIntent({
    required String documentType,
    required String contentType,
    required int sizeBytes,
  }) =>
      _request(
        'POST',
        '/v1/driver/documents/upload-intent',
        body: {
          'documentType': documentType,
          'contentType': contentType,
          'sizeBytes': sizeBytes,
        },
      );

  Future<Map<String, dynamic>> finalizeDocumentUpload({
    required String documentType,
    required String objectKey,
  }) =>
      _request(
        'POST',
        '/v1/driver/documents/finalize',
        body: {
          'documentType': documentType,
          'objectKey': objectKey,
        },
      );

  Future<Map<String, dynamic>> currentTariff({
    required String regionCode,
    required String vehicleClass,
  }) =>
      _request(
        'GET',
        '/v1/tariffs/current?regionCode=${Uri.encodeQueryComponent(regionCode)}&vehicleClass=${Uri.encodeQueryComponent(vehicleClass)}',
        authenticated: false,
      );

  Future<Map<String, dynamic>> estimateFare({
    required String regionCode,
    required String vehicleClass,
    required int distanceMeters,
    required int durationSeconds,
  }) =>
      _request(
        'POST',
        '/v1/tariffs/estimate',
        body: {
          'regionCode': regionCode,
          'vehicleClass': vehicleClass,
          'distanceMeters': distanceMeters,
          'durationSeconds': durationSeconds,
        },
      );

  Future<Map<String, dynamic>> markNotificationRead(String notificationId) =>
      _request(
        'POST',
        '/v1/notifications/${Uri.encodeComponent(notificationId)}/read',
        body: const {},
      );

  Future<Map<String, dynamic>> provisionWalletAccounts() =>
      _request('POST', '/v1/wallet/provision', body: const {});

  Future<Map<String, dynamic>> dealerTopUpDriver({
    required String driverId,
    required int amountMinor,
    required String externalReference,
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/dealer/drivers/${Uri.encodeComponent(driverId)}/wallet/topups',
        body: {
          'amountMinor': amountMinor,
          'externalReference': externalReference,
        },
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  void close() => _client.close();
}
).hasMatch(challengeId)) {
      throw ArgumentError.value(challengeId, 'challengeId', 'Must be a UUID.');
    }
    if (!RegExp(r'^\\+[1-9]\\d{7,14}

  Future<void> refreshSession() async {
    final refresh = await _tokenStore.readRefreshToken();
    if (refresh == null || refresh.isEmpty) {
      throw const ApiException(401, 'refresh_session_required');
    }
    final response = await _request(
      'POST',
      '/v1/auth/refresh',
      body: {'refreshToken': refresh},
      authenticated: false,
    );
    final access = response['accessToken']?.toString();
    final nextRefresh = response['refreshToken']?.toString();
    if (access == null || nextRefresh == null) {
      throw const FormatException('Refresh response did not contain rotated session tokens.');
    }
    await _tokenStore.writeTokens(accessToken: access, refreshToken: nextRefresh);
  }

  Future<void> logout() async {
    try {
      await _request('POST', '/v1/auth/logout');
    } finally {
      await _tokenStore.clear();
    }
  }

  Future<Map<String, dynamic>> currentUser() => _request('GET', '/v1/me');

  Future<Map<String, dynamic>> requestRide({
    required double pickupLatitude,
    required double pickupLongitude,
    double? destinationLatitude,
    double? destinationLongitude,
    String? idempotencyKey,
  }) {
    if ((destinationLatitude == null) != (destinationLongitude == null)) {
      throw ArgumentError("Both destination coordinates must be supplied together.");
    }
    final destinationProvided = destinationLatitude != null && destinationLongitude != null;
    return _request(
      'POST',
      '/v1/rides',
      body: {
        'pickup': {
          'latitude': pickupLatitude,
          'longitude': pickupLongitude,
        },
        if (destinationProvided)
          'destination': {
            'latitude': destinationLatitude,
            'longitude': destinationLongitude,
          },
      },
      extraHeaders: {
        'idempotency-key': idempotencyKey ?? newIdempotencyKey(),
      },
    );
  }

  Future<Map<String, dynamic>> rideHistory({int limit = 30}) =>
      _request('GET', '/v1/rides?limit=$limit');

  Future<Map<String, dynamic>> getRide(String rideId) =>
      _request('GET', '/v1/rides/${Uri.encodeComponent(rideId)}');

  Future<Map<String, dynamic>> driverOffers() =>
      _request('GET', '/v1/driver/offers');

  Future<Map<String, dynamic>> acceptRide(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/accept',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> markDriverArrived(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/arrived',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> startRide(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/start',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> cancelRide(
    String rideId, {
    required String reason,
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/cancel',
        body: {'reason': reason},
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> setLocationConsent(bool granted) =>
      _request(
        'POST',
        '/v1/driver/location-consent',
        body: {'granted': granted},
      );

  Future<Map<String, dynamic>> setDriverPresence({
    required bool online,
    String? vehicleId,
  }) =>
      _request(
        'POST',
        '/v1/driver/presence',
        body: {
          'online': online,
          if (vehicleId != null) 'vehicleId': vehicleId,
        },
      );

  Future<Map<String, dynamic>> publishDriverLocation({
    required double latitude,
    required double longitude,
    required double accuracyMeters,
  }) =>
      _request(
        'POST',
        '/v1/driver/location',
        body: {
          'latitude': latitude,
          'longitude': longitude,
          'accuracyMeters': accuracyMeters,
        },
      );

  Future<Map<String, dynamic>> sendRideMessage(
    String rideId,
    String body, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/messages',
        body: {'body': body},
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> rideMessages(String rideId, {int limit = 50}) =>
      _request(
        'GET',
        '/v1/rides/${Uri.encodeComponent(rideId)}/messages?limit=$limit',
      );

  Future<Map<String, dynamic>> notifications({int limit = 30}) =>
      _request('GET', '/v1/notifications?limit=$limit');

  Future<Map<String, dynamic>> driverWallet() =>
      _request('GET', '/v1/driver/wallet');

  Future<Map<String, dynamic>> dealerWallet() =>
      _request('GET', '/v1/dealer/wallet');

  Future<Map<String, dynamic>> dealerDrivers() =>
      _request('GET', '/v1/dealer/drivers');

  Future<Map<String, dynamic>> walletLedger({
    required String accountKind,
    int limit = 50,
  }) {
    if (!const {'driver_available', 'dealer_clearing'}.contains(accountKind) ||
        limit < 1 || limit > 100) {
      throw ArgumentError('Wallet ledger query is invalid.');
    }
    return _request('GET', '/v1/wallet/ledger?accountKind=$accountKind&limit=$limit');
  }

  Future<Map<String, dynamic>> createDriverApplication() =>
      _request('POST', '/v1/driver/applications', body: const {});

  Future<Map<String, dynamic>> submitDriverApplication() =>
      _request('POST', '/v1/driver/applications/submit', body: const {});

  Future<Map<String, dynamic>> registerVehicle({
    required String plateNumber,
    required String make,
    required String model,
    int? modelYear,
  }) =>
      _request(
        'POST',
        '/v1/driver/vehicles',
        body: {
          'plateNumber': plateNumber,
          'make': make,
          'model': model,
          if (modelYear != null) 'modelYear': modelYear,
        },
      );

  Future<Map<String, dynamic>> activateVehicle(String vehicleId) =>
      _request(
        'POST',
        '/v1/driver/vehicles/${Uri.encodeComponent(vehicleId)}/activate',
        body: const {},
      );

  Future<Map<String, dynamic>> createDocumentUploadIntent({
    required String documentType,
    required String contentType,
    required int sizeBytes,
  }) =>
      _request(
        'POST',
        '/v1/driver/documents/upload-intent',
        body: {
          'documentType': documentType,
          'contentType': contentType,
          'sizeBytes': sizeBytes,
        },
      );

  Future<Map<String, dynamic>> finalizeDocumentUpload({
    required String documentType,
    required String objectKey,
  }) =>
      _request(
        'POST',
        '/v1/driver/documents/finalize',
        body: {
          'documentType': documentType,
          'objectKey': objectKey,
        },
      );

  Future<Map<String, dynamic>> currentTariff({
    required String regionCode,
    required String vehicleClass,
  }) =>
      _request(
        'GET',
        '/v1/tariffs/current?regionCode=${Uri.encodeQueryComponent(regionCode)}&vehicleClass=${Uri.encodeQueryComponent(vehicleClass)}',
        authenticated: false,
      );

  Future<Map<String, dynamic>> estimateFare({
    required String regionCode,
    required String vehicleClass,
    required int distanceMeters,
    required int durationSeconds,
  }) =>
      _request(
        'POST',
        '/v1/tariffs/estimate',
        body: {
          'regionCode': regionCode,
          'vehicleClass': vehicleClass,
          'distanceMeters': distanceMeters,
          'durationSeconds': durationSeconds,
        },
      );

  Future<Map<String, dynamic>> markNotificationRead(String notificationId) =>
      _request(
        'POST',
        '/v1/notifications/${Uri.encodeComponent(notificationId)}/read',
        body: const {},
      );

  Future<Map<String, dynamic>> provisionWalletAccounts() =>
      _request('POST', '/v1/wallet/provision', body: const {});

  Future<Map<String, dynamic>> dealerTopUpDriver({
    required String driverId,
    required int amountMinor,
    required String externalReference,
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/dealer/drivers/${Uri.encodeComponent(driverId)}/wallet/topups',
        body: {
          'amountMinor': amountMinor,
          'externalReference': externalReference,
        },
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  void close() => _client.close();
}
).hasMatch(phoneE164)) {
      throw ArgumentError.value(phoneE164, 'phoneE164', 'Must be an E.164 phone number.');
    }
    if (!RegExp(r'^\\d{6}

  Future<void> refreshSession() async {
    final refresh = await _tokenStore.readRefreshToken();
    if (refresh == null || refresh.isEmpty) {
      throw const ApiException(401, 'refresh_session_required');
    }
    final response = await _request(
      'POST',
      '/v1/auth/refresh',
      body: {'refreshToken': refresh},
      authenticated: false,
    );
    final access = response['accessToken']?.toString();
    final nextRefresh = response['refreshToken']?.toString();
    if (access == null || nextRefresh == null) {
      throw const FormatException('Refresh response did not contain rotated session tokens.');
    }
    await _tokenStore.writeTokens(accessToken: access, refreshToken: nextRefresh);
  }

  Future<void> logout() async {
    try {
      await _request('POST', '/v1/auth/logout');
    } finally {
      await _tokenStore.clear();
    }
  }

  Future<Map<String, dynamic>> currentUser() => _request('GET', '/v1/me');

  Future<Map<String, dynamic>> requestRide({
    required double pickupLatitude,
    required double pickupLongitude,
    double? destinationLatitude,
    double? destinationLongitude,
    String? idempotencyKey,
  }) {
    if ((destinationLatitude == null) != (destinationLongitude == null)) {
      throw ArgumentError("Both destination coordinates must be supplied together.");
    }
    final destinationProvided = destinationLatitude != null && destinationLongitude != null;
    return _request(
      'POST',
      '/v1/rides',
      body: {
        'pickup': {
          'latitude': pickupLatitude,
          'longitude': pickupLongitude,
        },
        if (destinationProvided)
          'destination': {
            'latitude': destinationLatitude,
            'longitude': destinationLongitude,
          },
      },
      extraHeaders: {
        'idempotency-key': idempotencyKey ?? newIdempotencyKey(),
      },
    );
  }

  Future<Map<String, dynamic>> rideHistory({int limit = 30}) =>
      _request('GET', '/v1/rides?limit=$limit');

  Future<Map<String, dynamic>> getRide(String rideId) =>
      _request('GET', '/v1/rides/${Uri.encodeComponent(rideId)}');

  Future<Map<String, dynamic>> driverOffers() =>
      _request('GET', '/v1/driver/offers');

  Future<Map<String, dynamic>> acceptRide(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/accept',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> markDriverArrived(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/arrived',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> startRide(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/start',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> cancelRide(
    String rideId, {
    required String reason,
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/cancel',
        body: {'reason': reason},
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> setLocationConsent(bool granted) =>
      _request(
        'POST',
        '/v1/driver/location-consent',
        body: {'granted': granted},
      );

  Future<Map<String, dynamic>> setDriverPresence({
    required bool online,
    String? vehicleId,
  }) =>
      _request(
        'POST',
        '/v1/driver/presence',
        body: {
          'online': online,
          if (vehicleId != null) 'vehicleId': vehicleId,
        },
      );

  Future<Map<String, dynamic>> publishDriverLocation({
    required double latitude,
    required double longitude,
    required double accuracyMeters,
  }) =>
      _request(
        'POST',
        '/v1/driver/location',
        body: {
          'latitude': latitude,
          'longitude': longitude,
          'accuracyMeters': accuracyMeters,
        },
      );

  Future<Map<String, dynamic>> sendRideMessage(
    String rideId,
    String body, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/messages',
        body: {'body': body},
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> rideMessages(String rideId, {int limit = 50}) =>
      _request(
        'GET',
        '/v1/rides/${Uri.encodeComponent(rideId)}/messages?limit=$limit',
      );

  Future<Map<String, dynamic>> notifications({int limit = 30}) =>
      _request('GET', '/v1/notifications?limit=$limit');

  Future<Map<String, dynamic>> driverWallet() =>
      _request('GET', '/v1/driver/wallet');

  Future<Map<String, dynamic>> dealerWallet() =>
      _request('GET', '/v1/dealer/wallet');

  Future<Map<String, dynamic>> dealerDrivers() =>
      _request('GET', '/v1/dealer/drivers');

  Future<Map<String, dynamic>> walletLedger({
    required String accountKind,
    int limit = 50,
  }) {
    if (!const {'driver_available', 'dealer_clearing'}.contains(accountKind) ||
        limit < 1 || limit > 100) {
      throw ArgumentError('Wallet ledger query is invalid.');
    }
    return _request('GET', '/v1/wallet/ledger?accountKind=$accountKind&limit=$limit');
  }

  Future<Map<String, dynamic>> createDriverApplication() =>
      _request('POST', '/v1/driver/applications', body: const {});

  Future<Map<String, dynamic>> submitDriverApplication() =>
      _request('POST', '/v1/driver/applications/submit', body: const {});

  Future<Map<String, dynamic>> registerVehicle({
    required String plateNumber,
    required String make,
    required String model,
    int? modelYear,
  }) =>
      _request(
        'POST',
        '/v1/driver/vehicles',
        body: {
          'plateNumber': plateNumber,
          'make': make,
          'model': model,
          if (modelYear != null) 'modelYear': modelYear,
        },
      );

  Future<Map<String, dynamic>> activateVehicle(String vehicleId) =>
      _request(
        'POST',
        '/v1/driver/vehicles/${Uri.encodeComponent(vehicleId)}/activate',
        body: const {},
      );

  Future<Map<String, dynamic>> createDocumentUploadIntent({
    required String documentType,
    required String contentType,
    required int sizeBytes,
  }) =>
      _request(
        'POST',
        '/v1/driver/documents/upload-intent',
        body: {
          'documentType': documentType,
          'contentType': contentType,
          'sizeBytes': sizeBytes,
        },
      );

  Future<Map<String, dynamic>> finalizeDocumentUpload({
    required String documentType,
    required String objectKey,
  }) =>
      _request(
        'POST',
        '/v1/driver/documents/finalize',
        body: {
          'documentType': documentType,
          'objectKey': objectKey,
        },
      );

  Future<Map<String, dynamic>> currentTariff({
    required String regionCode,
    required String vehicleClass,
  }) =>
      _request(
        'GET',
        '/v1/tariffs/current?regionCode=${Uri.encodeQueryComponent(regionCode)}&vehicleClass=${Uri.encodeQueryComponent(vehicleClass)}',
        authenticated: false,
      );

  Future<Map<String, dynamic>> estimateFare({
    required String regionCode,
    required String vehicleClass,
    required int distanceMeters,
    required int durationSeconds,
  }) =>
      _request(
        'POST',
        '/v1/tariffs/estimate',
        body: {
          'regionCode': regionCode,
          'vehicleClass': vehicleClass,
          'distanceMeters': distanceMeters,
          'durationSeconds': durationSeconds,
        },
      );

  Future<Map<String, dynamic>> markNotificationRead(String notificationId) =>
      _request(
        'POST',
        '/v1/notifications/${Uri.encodeComponent(notificationId)}/read',
        body: const {},
      );

  Future<Map<String, dynamic>> provisionWalletAccounts() =>
      _request('POST', '/v1/wallet/provision', body: const {});

  Future<Map<String, dynamic>> dealerTopUpDriver({
    required String driverId,
    required int amountMinor,
    required String externalReference,
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/dealer/drivers/${Uri.encodeComponent(driverId)}/wallet/topups',
        body: {
          'amountMinor': amountMinor,
          'externalReference': externalReference,
        },
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  void close() => _client.close();
}
).hasMatch(code)) {
      throw ArgumentError.value(code, 'code', 'Must be a six-digit OTP.');
    }
    final response = await _request(
      'POST',
      '/v1/auth/otp/verify',
      body: {
        'challengeId': challengeId,
        'phoneE164': phoneE164,
        'code': code,
      },
      authenticated: false,
    );
    final tokens = response['tokens'];
    if (tokens is! Map<String, dynamic>) {
      throw const FormatException('OTP verification response did not contain a tokens object.');
    }
    final access = tokens['accessToken']?.toString();
    final refresh = tokens['refreshToken']?.toString();
    if (access == null || access.isEmpty || refresh == null || refresh.isEmpty) {
      throw const FormatException('OTP verification response did not contain valid session tokens.');
    }
    await _tokenStore.writeTokens(accessToken: access, refreshToken: refresh);
  }

  Future<void> refreshSession() async {
    final refresh = await _tokenStore.readRefreshToken();
    if (refresh == null || refresh.isEmpty) {
      throw const ApiException(401, 'refresh_session_required');
    }
    final response = await _request(
      'POST',
      '/v1/auth/refresh',
      body: {'refreshToken': refresh},
      authenticated: false,
    );
    final access = response['accessToken']?.toString();
    final nextRefresh = response['refreshToken']?.toString();
    if (access == null || nextRefresh == null) {
      throw const FormatException('Refresh response did not contain rotated session tokens.');
    }
    await _tokenStore.writeTokens(accessToken: access, refreshToken: nextRefresh);
  }

  Future<void> logout() async {
    try {
      await _request('POST', '/v1/auth/logout');
    } finally {
      await _tokenStore.clear();
    }
  }

  Future<Map<String, dynamic>> currentUser() => _request('GET', '/v1/me');

  Future<Map<String, dynamic>> requestRide({
    required double pickupLatitude,
    required double pickupLongitude,
    double? destinationLatitude,
    double? destinationLongitude,
    String? idempotencyKey,
  }) {
    if ((destinationLatitude == null) != (destinationLongitude == null)) {
      throw ArgumentError("Both destination coordinates must be supplied together.");
    }
    final destinationProvided = destinationLatitude != null && destinationLongitude != null;
    return _request(
      'POST',
      '/v1/rides',
      body: {
        'pickup': {
          'latitude': pickupLatitude,
          'longitude': pickupLongitude,
        },
        if (destinationProvided)
          'destination': {
            'latitude': destinationLatitude,
            'longitude': destinationLongitude,
          },
      },
      extraHeaders: {
        'idempotency-key': idempotencyKey ?? newIdempotencyKey(),
      },
    );
  }

  Future<Map<String, dynamic>> rideHistory({int limit = 30}) =>
      _request('GET', '/v1/rides?limit=$limit');

  Future<Map<String, dynamic>> getRide(String rideId) =>
      _request('GET', '/v1/rides/${Uri.encodeComponent(rideId)}');

  Future<Map<String, dynamic>> driverOffers() =>
      _request('GET', '/v1/driver/offers');

  Future<Map<String, dynamic>> acceptRide(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/accept',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> markDriverArrived(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/arrived',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> startRide(
    String rideId, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/start',
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> cancelRide(
    String rideId, {
    required String reason,
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/cancel',
        body: {'reason': reason},
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> setLocationConsent(bool granted) =>
      _request(
        'POST',
        '/v1/driver/location-consent',
        body: {'granted': granted},
      );

  Future<Map<String, dynamic>> setDriverPresence({
    required bool online,
    String? vehicleId,
  }) =>
      _request(
        'POST',
        '/v1/driver/presence',
        body: {
          'online': online,
          if (vehicleId != null) 'vehicleId': vehicleId,
        },
      );

  Future<Map<String, dynamic>> publishDriverLocation({
    required double latitude,
    required double longitude,
    required double accuracyMeters,
  }) =>
      _request(
        'POST',
        '/v1/driver/location',
        body: {
          'latitude': latitude,
          'longitude': longitude,
          'accuracyMeters': accuracyMeters,
        },
      );

  Future<Map<String, dynamic>> sendRideMessage(
    String rideId,
    String body, {
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/rides/${Uri.encodeComponent(rideId)}/messages',
        body: {'body': body},
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  Future<Map<String, dynamic>> rideMessages(String rideId, {int limit = 50}) =>
      _request(
        'GET',
        '/v1/rides/${Uri.encodeComponent(rideId)}/messages?limit=$limit',
      );

  Future<Map<String, dynamic>> notifications({int limit = 30}) =>
      _request('GET', '/v1/notifications?limit=$limit');

  Future<Map<String, dynamic>> driverWallet() =>
      _request('GET', '/v1/driver/wallet');

  Future<Map<String, dynamic>> dealerWallet() =>
      _request('GET', '/v1/dealer/wallet');

  Future<Map<String, dynamic>> dealerDrivers() =>
      _request('GET', '/v1/dealer/drivers');

  Future<Map<String, dynamic>> walletLedger({
    required String accountKind,
    int limit = 50,
  }) {
    if (!const {'driver_available', 'dealer_clearing'}.contains(accountKind) ||
        limit < 1 || limit > 100) {
      throw ArgumentError('Wallet ledger query is invalid.');
    }
    return _request('GET', '/v1/wallet/ledger?accountKind=$accountKind&limit=$limit');
  }

  Future<Map<String, dynamic>> createDriverApplication() =>
      _request('POST', '/v1/driver/applications', body: const {});

  Future<Map<String, dynamic>> submitDriverApplication() =>
      _request('POST', '/v1/driver/applications/submit', body: const {});

  Future<Map<String, dynamic>> registerVehicle({
    required String plateNumber,
    required String make,
    required String model,
    int? modelYear,
  }) =>
      _request(
        'POST',
        '/v1/driver/vehicles',
        body: {
          'plateNumber': plateNumber,
          'make': make,
          'model': model,
          if (modelYear != null) 'modelYear': modelYear,
        },
      );

  Future<Map<String, dynamic>> activateVehicle(String vehicleId) =>
      _request(
        'POST',
        '/v1/driver/vehicles/${Uri.encodeComponent(vehicleId)}/activate',
        body: const {},
      );

  Future<Map<String, dynamic>> createDocumentUploadIntent({
    required String documentType,
    required String contentType,
    required int sizeBytes,
  }) =>
      _request(
        'POST',
        '/v1/driver/documents/upload-intent',
        body: {
          'documentType': documentType,
          'contentType': contentType,
          'sizeBytes': sizeBytes,
        },
      );

  Future<Map<String, dynamic>> finalizeDocumentUpload({
    required String documentType,
    required String objectKey,
  }) =>
      _request(
        'POST',
        '/v1/driver/documents/finalize',
        body: {
          'documentType': documentType,
          'objectKey': objectKey,
        },
      );

  Future<Map<String, dynamic>> currentTariff({
    required String regionCode,
    required String vehicleClass,
  }) =>
      _request(
        'GET',
        '/v1/tariffs/current?regionCode=${Uri.encodeQueryComponent(regionCode)}&vehicleClass=${Uri.encodeQueryComponent(vehicleClass)}',
        authenticated: false,
      );

  Future<Map<String, dynamic>> estimateFare({
    required String regionCode,
    required String vehicleClass,
    required int distanceMeters,
    required int durationSeconds,
  }) =>
      _request(
        'POST',
        '/v1/tariffs/estimate',
        body: {
          'regionCode': regionCode,
          'vehicleClass': vehicleClass,
          'distanceMeters': distanceMeters,
          'durationSeconds': durationSeconds,
        },
      );

  Future<Map<String, dynamic>> markNotificationRead(String notificationId) =>
      _request(
        'POST',
        '/v1/notifications/${Uri.encodeComponent(notificationId)}/read',
        body: const {},
      );

  Future<Map<String, dynamic>> provisionWalletAccounts() =>
      _request('POST', '/v1/wallet/provision', body: const {});

  Future<Map<String, dynamic>> dealerTopUpDriver({
    required String driverId,
    required int amountMinor,
    required String externalReference,
    String? idempotencyKey,
  }) =>
      _request(
        'POST',
        '/v1/dealer/drivers/${Uri.encodeComponent(driverId)}/wallet/topups',
        body: {
          'amountMinor': amountMinor,
          'externalReference': externalReference,
        },
        extraHeaders: {'idempotency-key': idempotencyKey ?? newIdempotencyKey()},
      );

  void close() => _client.close();
}
