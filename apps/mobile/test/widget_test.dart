// ignore_for_file: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tag_taksi/auth/auth_gate.dart';
import 'package:tag_taksi/location/location_service.dart';
import 'package:tag_taksi/main.dart';

class FakeAuthGateway implements AuthGateway {
  FakeAuthGateway({this.authenticated = true});

  final bool authenticated;
  String? receivedCode;
  String? receivedChallenge;
  bool? lastOnline;
  String? lastVehicleId;
  bool locationConsent = false;
  double? lastLatitude;
  double? lastLongitude;
  String? acceptedRideId;

  @override
  Future<String?> readAccessToken() async => authenticated ? 'test-access' : null;

  @override
  Future<String?> readRefreshToken() async => null;

  @override
  Future<void> refreshSession() async {}

  @override
  Future<Map<String, dynamic>> currentUser() async => {'id': 'test-user'};

  @override
  Future<String> requestOtp(String phoneE164, {required String language}) async =>
      '00000000-0000-4000-8000-000000000001';

  @override
  Future<void> verifyOtp({
    required String challengeId,
    required String phoneE164,
    required String code,
  }) async {
    receivedChallenge = challengeId;
    receivedCode = code;
  }

  @override
  Future<Map<String, dynamic>> requestRide({
    required double pickupLatitude,
    required double pickupLongitude,
  }) async => {'rideId': 'test-ride'};

  @override
  Future<List<Map<String, dynamic>>> listDriverVehicles() async => [{
    'vehicleId': 'vehicle-1',
    'plateNumber': '34ABC123',
    'make': 'Toyota',
    'model': 'Corolla',
    'modelYear': 2022,
    'approvalStatus': 'approved',
    'active': true,
  }];

  @override
  Future<List<Map<String, dynamic>>> driverOffers() async => [{
    'rideId': 'ride-1',
    'distanceMeters': 450,
    'pickup': {'latitude': 41.0, 'longitude': 29.0},
    'destination': null,
    'estimatedFareMinor': 12345,
  }];

  String? arrivedRideId;
  String? startedRideId;
  String? cancelledRideId;
  String? cancellationReason;

  @override
  Future<void> acceptRide(String rideId) async {
    acceptedRideId = rideId;
  }

  @override
  Future<void> markDriverArrived(String rideId) async {
    arrivedRideId = rideId;
  }

  @override
  Future<void> startRide(String rideId) async {
    startedRideId = rideId;
  }

  String? arrivedRideId;
  String? startedRideId;

  @override
  Future<void> markDriverArrived(String rideId) async {
    arrivedRideId = rideId;
  }

  @override
  Future<void> startRide(String rideId) async {
    startedRideId = rideId;
  }

  @override
  Future<Map<String, dynamic>> getRide(String rideId) async => {
    'ride': {'rideId': rideId, 'status': 'requested'},
  };

  @override
  Future<void> cancelRide(String rideId, {required String reason}) async {
    cancelledRideId = rideId;
    cancellationReason = reason;
  }

  @override
  Future<void> setDriverPresence({required bool online, String? vehicleId}) async {
    lastOnline = online;
    lastVehicleId = vehicleId;
  }

  @override
  Future<void> setLocationConsent(bool granted) async {
    locationConsent = granted;
  }

  @override
  Future<void> publishDriverLocation({
    required double latitude,
    required double longitude,
    required double accuracyMeters,
  }) async {
    lastLatitude = latitude;
    lastLongitude = longitude;
  }

  @override
  Future<void> clearSession() async {}
}

class FakeLocationGateway implements LocationGateway {
  @override
  Future<bool> isServiceEnabled() async => true;

  @override
  Future<LocationPermissionState> checkPermission() async =>
      LocationPermissionState.whileInUse;

  @override
  Future<LocationPermissionState> requestPermission() async =>
      LocationPermissionState.whileInUse;

  @override
  Future<DevicePosition> getCurrentPosition() async => DevicePosition(
        latitude: 41.0,
        longitude: 29.0,
        accuracyMeters: 5,
        timestamp: DateTime.utc(2026, 12, 17),
      );
}

void main() {
  testWidgets('starts in Turkish passenger mode and switches to driver mode', (tester) async {
    await tester.pumpWidget(TagTaksiApp(authGateway: FakeAuthGateway()));
    await tester.pumpAndSettle();

    expect(find.text('Yolcu modu'), findsOneWidget);
    expect(find.text('Taksi çağır'), findsNWidgets(2));

    await tester.tap(find.text('Sürücü'));
    await tester.pumpAndSettle();

    expect(find.text('Sürücü modu'), findsOneWidget);
    // The driver-specific cards are below the viewport; the mode title verifies the role switch.
  });

  testWidgets('switches application language to English', (tester) async {
    await tester.pumpWidget(TagTaksiApp(authGateway: FakeAuthGateway()));
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('Dil'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('English'));
    await tester.pumpAndSettle();

    expect(find.text('Passenger mode'), findsOneWidget);
    expect(find.text('Request a taxi'), findsNWidgets(2));
  });

  testWidgets('driver availability uses an approved vehicle and backend API', (tester) async {
    final gateway = FakeAuthGateway();
    await tester.pumpWidget(TagTaksiApp(
      authGateway: gateway,
      locationGateway: FakeLocationGateway(),
    ));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Sürücü'));
    await tester.pumpAndSettle();

    expect(find.text('34ABC123 • Toyota Corolla'), findsOneWidget);
    await tester.tap(find.byType(Switch));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Sürücü konum paylaşımı'), findsOneWidget);
    await tester.tap(find.text('Devam et'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(gateway.lastOnline, isTrue);
    expect(gateway.lastVehicleId, 'vehicle-1');
    expect(gateway.locationConsent, isTrue);
    expect(gateway.lastLatitude, 41.0);
    expect(gateway.lastLongitude, 29.0);
    expect(find.text('Yeni yolculuk talebi'), findsOneWidget);
    expect(find.text('Alım noktasına uzaklık: 450 m'), findsOneWidget);

    final acceptButton = find.byType(FilledButton).last;
    await tester.ensureVisible(acceptButton);
    await tester.pump();
    await tester.tap(acceptButton);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(gateway.acceptedRideId, 'ride-1');
    final arrivedButton = find.text('Yolcuya ulaştım');
    await tester.ensureVisible(arrivedButton);
    await tester.pump();
    await tester.tap(arrivedButton);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(gateway.arrivedRideId, 'ride-1');

    final startButton = find.text('Yolculuğu başlat');
    await tester.ensureVisible(startButton);
    await tester.pump();
    await tester.tap(startButton);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(gateway.startedRideId, 'ride-1');
    expect(find.textContaining('onaylı taksimetre cihazı'), findsOneWidget);
  });

  testWidgets('passenger requests a taxi, sees server status and can cancel', (tester) async {
    final gateway = FakeAuthGateway();
    await tester.pumpWidget(TagTaksiApp(
      authGateway: gateway,
      locationGateway: FakeLocationGateway(),
    ));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Taksi çağır').last);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Konum paylaşımı'), findsOneWidget);

    await tester.tap(find.text('Devam et'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(gateway.lastLatitude, 41.0);
    expect(gateway.lastLongitude, 29.0);
    expect(find.text('Yolculuk talebin sürücülere iletildi.'), findsOneWidget);

    final cancelButton = find.text('Çağrıyı iptal et');
    await tester.ensureVisible(cancelButton);
    await tester.pump();
    await tester.tap(cancelButton);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(gateway.cancelledRideId, 'test-ride');
    expect(gateway.cancellationReason, 'passenger_cancelled');
    expect(find.text('Yolculuk iptal edildi.'), findsOneWidget);
  });

  testWidgets('requires phone verification before opening the app', (tester) async {
    final gateway = FakeAuthGateway(authenticated: false);
    await tester.pumpWidget(TagTaksiApp(authGateway: gateway));
    await tester.pumpAndSettle();

    expect(find.text('Telefon numaranla giriş yap'), findsOneWidget);
    await tester.enterText(find.byType(TextField).first, '+12025550123');
    await tester.tap(find.text('Doğrulama kodu gönder'));
    await tester.pumpAndSettle();

    expect(find.text('6 haneli doğrulama kodu'), findsOneWidget);
    await tester.enterText(find.byType(TextField).last, '654321');
    await tester.tap(find.text('Doğrula ve devam et'));
    await tester.pumpAndSettle();

    expect(gateway.receivedChallenge, '00000000-0000-4000-8000-000000000001');
    expect(gateway.receivedCode, '654321');
    expect(find.text('Yolcu modu'), findsOneWidget);
  });

  testWidgets('Arabic locale uses right-to-left layout direction', (tester) async {
    await tester.pumpWidget(TagTaksiApp(authGateway: FakeAuthGateway()));
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('Dil'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('العربية'));
    await tester.pumpAndSettle();

    expect(find.text('وضع الراكب'), findsOneWidget);
    expect(
      Directionality.of(tester.element(find.text('وضع الراكب'))),
      TextDirection.rtl,
    );
  });
}
