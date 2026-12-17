// ignore_for_file: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tag_taksi/auth/auth_gate.dart';
import 'package:tag_taksi/location/location_service.dart';
import 'package:tag_taksi/main.dart';

class FakeAuthGateway implements AuthGateway {
  FakeAuthGateway({
    this.authenticated = true,
    this.rideStatus = 'requested',
    this.feeEnabled = false,
    this.userRoles = const ['passenger'],
  });

  final bool authenticated;
  final String rideStatus;
  final bool feeEnabled;
  final List<String> userRoles;
  bool passengerServiceFeeEnabled = false;
  int passengerServiceFeeAmountMinor = 2000;
  int passengerServiceFeeVatRateBps = 0;
  String? lastFeeChangeReason;
  String? receivedCode;
  String? receivedChallenge;
  bool? lastOnline;
  String? lastVehicleId;
  bool locationConsent = false;
  double? lastLatitude;
  double? lastLongitude;
  String? acceptedRideId;
  String? arrivedRideId;
  String? startedRideId;
  String? cancelledRideId;
  String? cancellationReason;

  @override
  Future<String?> readAccessToken() async => authenticated ? 'test-access' : null;

  @override
  Future<String?> readRefreshToken() async => null;

  @override
  Future<void> refreshSession() async {}

  @override
  Future<Map<String, dynamic>> currentUser() async => {
    'id': 'test-user',
    'roles': userRoles,
  };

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

  double? lastDestinationLatitude;
  double? lastDestinationLongitude;

  @override
  Future<Map<String, dynamic>> requestRide({
    required double pickupLatitude,
    required double pickupLongitude,
    double? destinationLatitude,
    double? destinationLongitude,
  }) async {
    lastLatitude = pickupLatitude;
    lastLongitude = pickupLongitude;
    lastDestinationLatitude = destinationLatitude;
    lastDestinationLongitude = destinationLongitude;
    return {'rideId': 'test-ride'};
  }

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

  @override
  Future<Map<String, dynamic>> getRide(String rideId) async => {
    'ride': {
      'rideId': rideId,
      'status': rideStatus,
      'meterFareMinor': feeEnabled ? 18450 : null,
      'meterFareCurrency': feeEnabled ? 'TRY' : null,
      'passengerServiceFee': feeEnabled
          ? {
              'baseMinor': 2000,
              'vatRateBps': 2000,
              'vatMinor': 400,
              'totalMinor': 2400,
              'currency': 'TRY',
            }
          : null,
    },
  };

  final List<Map<String, dynamic>> testMessages = [];

  @override
  Future<List<Map<String, dynamic>>> rideMessages(String rideId) async =>
      List<Map<String, dynamic>>.from(testMessages);

  @override
  Future<void> sendRideMessage(String rideId, String body) async {
    testMessages.add({
      'id': 'message-${testMessages.length + 1}',
      'rideId': rideId,
      'senderUserId': 'test-user',
      'recipientUserId': 'other-user',
      'originalBody': body,
      'displayedBody': body,
      'sourceLanguage': 'tr',
      'targetLanguage': 'tr',
      'translationStatus': 'ready',
      'createdAt': DateTime.utc(2026, 12, 18),
    });
  }

  @override
  Future<Map<String, dynamic>> passengerServiceFeeSettings() async => {
    'settings': {
      'enabled': passengerServiceFeeEnabled,
      'amountMinor': passengerServiceFeeAmountMinor,
      'vatRateBps': passengerServiceFeeVatRateBps,
      'version': 1,
      'updatedBy': null,
      'updatedAt': DateTime.utc(2026, 12, 18).toIso8601String(),
      'changeReason': 'initial_configuration',
    },
    'preview': {
      'enabled': passengerServiceFeeEnabled,
      'configVersion': 1,
      'baseMinor': passengerServiceFeeEnabled ? passengerServiceFeeAmountMinor : 0,
      'vatRateBps': passengerServiceFeeVatRateBps,
      'vatMinor': passengerServiceFeeEnabled
          ? passengerServiceFeeAmountMinor * passengerServiceFeeVatRateBps ~/ 10000
          : 0,
      'totalMinor': passengerServiceFeeEnabled
          ? passengerServiceFeeAmountMinor +
              passengerServiceFeeAmountMinor * passengerServiceFeeVatRateBps ~/ 10000
          : 0,
      'currency': 'TRY',
    },
  };

  @override
  Future<Map<String, dynamic>> updatePassengerServiceFeeSettings({
    required bool enabled,
    required int amountMinor,
    required int vatRateBps,
    required String reason,
  }) async {
    passengerServiceFeeEnabled = enabled;
    passengerServiceFeeAmountMinor = amountMinor;
    passengerServiceFeeVatRateBps = vatRateBps;
    lastFeeChangeReason = reason;
    return passengerServiceFeeSettings();
  }

  final List<Map<String, dynamic>> testRides = [];

  @override
  Future<List<Map<String, dynamic>>> rideHistory({int limit = 30}) async =>
      testRides.take(limit).toList(growable: false);

  final List<Map<String, dynamic>> testNotifications = [];

  @override
  Future<List<Map<String, dynamic>>> notifications({int limit = 30}) async =>
      testNotifications.take(limit).toList(growable: false);

  @override
  Future<void> markNotificationRead(String notificationId) async {
    final index = testNotifications.indexWhere((item) => item['id'] == notificationId);
    if (index >= 0) {
      testNotifications[index] = {
        ...testNotifications[index],
        'readAt': DateTime.utc(2026, 12, 18),
      };
    }
  }

  @override
  Future<void> registerPushToken({required String platform, required String token}) async {}

  @override
  Future<void> revokePushToken(String token) async {}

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
  FakeLocationGateway({this.permission = LocationPermissionState.always});

  final LocationPermissionState permission;
  bool settingsOpened = false;

  @override
  Future<bool> isServiceEnabled() async => true;

  @override
  Future<LocationPermissionState> checkPermission() async => permission;

  @override
  Future<LocationPermissionState> requestPermission() async => permission;

  @override
  Future<DevicePosition> getCurrentPosition() async => DevicePosition(
        latitude: 41.0,
        longitude: 29.0,
        accuracyMeters: 5,
        timestamp: DateTime.utc(2026, 12, 17),
      );

  @override
  Stream<DevicePosition> getPositionStream({required bool background}) =>
      const Stream.empty();

  @override
  Future<bool> openAppSettings() async {
    settingsOpened = true;
    return true;
  }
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


  });

  testWidgets('passenger requests a taxi, sees server status and can cancel', (tester) async {
    final gateway = FakeAuthGateway();
    await tester.pumpWidget(TagTaksiApp(
      authGateway: gateway,
      locationGateway: FakeLocationGateway(),
    ));
    await tester.pumpAndSettle();

    final callTaxiButton = find.text('Taksi çağır').last;
    await tester.ensureVisible(callTaxiButton);
    await tester.pumpAndSettle();
    await tester.tap(callTaxiButton);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.byType(AlertDialog), findsOneWidget);

    await tester.tap(find.text('Devam et'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(find.text('Varış noktasını seç'), findsOneWidget);
    expect(find.textContaining('Harita sağlayıcısı yapılandırılmamış'), findsOneWidget);
    await tester.tap(find.text('Varış noktası olmadan devam et'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(gateway.lastLatitude, 41.0);
    expect(gateway.lastDestinationLatitude, isNull);
    expect(gateway.lastDestinationLongitude, isNull);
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

  testWidgets('completed passenger ride shows meter fare and service fee separately', (tester) async {
    final gateway = FakeAuthGateway(rideStatus: 'completed', feeEnabled: true);
    await tester.pumpWidget(TagTaksiApp(
      authGateway: gateway,
      locationGateway: FakeLocationGateway(),
    ));
    await tester.pumpAndSettle();

    final callTaxiButton = find.text('Taksi çağır').last;
    await tester.ensureVisible(callTaxiButton);
    await tester.pumpAndSettle();
    await tester.tap(callTaxiButton);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(find.text('Devam et'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(find.text('Varış noktası olmadan devam et'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pump(const Duration(milliseconds: 300));

    expect(find.text('Taksimetre ücreti: 184,50 ₺'), findsOneWidget);
    expect(find.text('TAG Taksi hizmet bedeli: 20,00 ₺'), findsOneWidget);
    expect(find.text('Hizmet bedeli KDV tutarı: 4,00 ₺'), findsOneWidget);
    expect(find.text('Hizmet bedeli toplamı: 24,00 ₺'), findsOneWidget);
  });

  testWidgets('passenger can send a message during an accepted ride', (tester) async {
    final gateway = FakeAuthGateway(rideStatus: 'accepted');
    await tester.pumpWidget(TagTaksiApp(
      authGateway: gateway,
      locationGateway: FakeLocationGateway(),
    ));
    await tester.pumpAndSettle();

    final callTaxiButton = find.text('Taksi çağır').last;
    await tester.ensureVisible(callTaxiButton);
    await tester.pumpAndSettle();
    await tester.tap(callTaxiButton);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(find.text('Devam et'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(find.text('Varış noktası olmadan devam et'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pump(const Duration(milliseconds: 300));

    final chatButton = find.text('Yolculuk mesajları');
    await tester.ensureVisible(chatButton);
    await tester.pump();
    await tester.tap(chatButton);
    await tester.pumpAndSettle();

    expect(find.text('Henüz mesaj yok. İlk mesajı gönderebilirsin.'), findsOneWidget);
    await tester.enterText(find.byType(TextField).last, 'Merhaba, geliyorum.');
    await tester.tap(find.byTooltip('Mesaj gönder'));
    await tester.pumpAndSettle();

    expect(gateway.testMessages, hasLength(1));
    expect(gateway.testMessages.single['originalBody'], 'Merhaba, geliyorum.');
    expect(find.text('Merhaba, geliyorum.'), findsOneWidget);
  });

  testWidgets('ride history shows meter fare and separate passenger service fee', (tester) async {
    final gateway = FakeAuthGateway();
    gateway.testRides.add({
      'rideId': 'ride-history-1',
      'status': 'completed',
      'passengerUserId': 'test-user',
      'driverUserId': 'driver-1',
      'vehicleId': 'vehicle-1',
      'pickup': {'latitude': 41.0, 'longitude': 29.0},
      'destination': {'latitude': 41.1, 'longitude': 29.1},
      'requestedAt': DateTime.utc(2026, 12, 18, 10).toIso8601String(),
      'meterFareMinor': 18450,
      'meterFareCurrency': 'TRY',
      'passengerServiceFee': {
        'baseMinor': 2000,
        'vatRateBps': 2000,
        'vatMinor': 400,
        'totalMinor': 2400,
        'currency': 'TRY',
      },
    });
    await tester.pumpWidget(TagTaksiApp(
      authGateway: gateway,
      locationGateway: FakeLocationGateway(),
    ));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Yolculuklar'));
    await tester.pumpAndSettle();

    expect(find.text('Yolculuk geçmişi yüklenemedi.'), findsNothing);
    expect(find.text('Yolculuk tamamlandı.'), findsOneWidget);
    await tester.tap(find.text('Yolculuk tamamlandı.'));
    await tester.pumpAndSettle();

    expect(find.text('Taksimetre ücreti'), findsOneWidget);
    expect(find.text('184,50 ₺'), findsOneWidget);
    expect(find.text('TAG Taksi hizmet bedeli'), findsOneWidget);
    expect(find.text('20,00 ₺'), findsOneWidget);
    expect(find.text('Hizmet bedeli KDV tutarı'), findsOneWidget);
    expect(find.text('4,00 ₺'), findsOneWidget);
    expect(find.text('Hizmet bedeli toplamı'), findsOneWidget);
    expect(find.text('24,00 ₺'), findsOneWidget);
  });

  testWidgets('notification center displays inbox items and marks them read', (tester) async {
    final gateway = FakeAuthGateway();
    gateway.testNotifications.add({
      'id': 'notification-1',
      'templateKey': 'ride.request.new',
      'language': 'tr',
      'templateVariables': {'rideId': 'ride-1'},
      'createdAt': DateTime.utc(2026, 12, 18, 10),
      'readAt': null,
    });
    await tester.pumpWidget(TagTaksiApp(
      authGateway: gateway,
      locationGateway: FakeLocationGateway(),
    ));
    await tester.pumpAndSettle();

    final notificationsButton = find.byTooltip('Bildirimler');
    expect(notificationsButton, findsOneWidget);
    await tester.tap(notificationsButton);
    await tester.pumpAndSettle();

    expect(find.text('Yeni taksi çağrısı'), findsOneWidget);
    await tester.tap(find.text('Okundu'));
    await tester.pumpAndSettle();

    expect(gateway.testNotifications.single['readAt'], isNotNull);
  });

  testWidgets('system admin can change passenger service fee settings', (tester) async {
    final gateway = FakeAuthGateway(userRoles: const ['system_admin']);
    await tester.pumpWidget(TagTaksiApp(
      authGateway: gateway,
      locationGateway: FakeLocationGateway(),
    ));
    await tester.pumpAndSettle();

    final adminButton = find.byTooltip('Yönetim');
    expect(adminButton, findsOneWidget);
    await tester.tap(adminButton);
    await tester.pumpAndSettle();

    expect(find.text('Yolcu hizmet bedeli ayarları'), findsOneWidget);
    expect(find.textContaining('tahsilat henüz bu ekrana bağlı değildir'), findsOneWidget);

    final feeSwitch = find.byType(Switch);
    await tester.ensureVisible(feeSwitch);
    await tester.pump();
    await tester.tap(feeSwitch);
    await tester.pump();

    final fields = find.byType(TextField);
    await tester.enterText(fields.at(0), '25,00');
    await tester.enterText(fields.at(1), '20');
    await tester.enterText(fields.at(2), 'Yönetim onayı');

    final saveButton = find.text('Ayarları kaydet');
    await tester.ensureVisible(saveButton);
    await tester.pump();
    await tester.tap(saveButton);
    await tester.pumpAndSettle();

    expect(gateway.passengerServiceFeeEnabled, isTrue);
    expect(gateway.passengerServiceFeeAmountMinor, 2500);
    expect(gateway.passengerServiceFeeVatRateBps, 2000);
    expect(gateway.lastFeeChangeReason, 'Yönetim onayı');
    expect(find.text('Hizmet bedeli ayarları kaydedildi.'), findsOneWidget);
  });

  testWidgets('passenger does not see the system admin fee settings action', (tester) async {
    await tester.pumpWidget(TagTaksiApp(
      authGateway: FakeAuthGateway(userRoles: const ['passenger']),
      locationGateway: FakeLocationGateway(),
    ));
    await tester.pumpAndSettle();

    expect(find.byTooltip('Yönetim'), findsNothing);
  });

  testWidgets('driver remains online when app enters background with location stream active', (tester) async {
    final authGateway = FakeAuthGateway();
    await tester.pumpWidget(TagTaksiApp(
      authGateway: authGateway,
      locationGateway: FakeLocationGateway(),
    ));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Sürücü'));
    await tester.pumpAndSettle();
    final onlineSwitch = find.byType(Switch);
    await tester.ensureVisible(onlineSwitch);
    await tester.pump();
    await tester.tap(onlineSwitch);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(find.text('Devam et'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(authGateway.lastOnline, isTrue);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    await tester.pump();

    expect(authGateway.lastOnline, isTrue);
  });

  testWidgets('driver cannot go online without always-on location permission', (tester) async {
    final gateway = FakeLocationGateway(permission: LocationPermissionState.whileInUse);
    final authGateway = FakeAuthGateway();
    await tester.pumpWidget(TagTaksiApp(
      authGateway: authGateway,
      locationGateway: gateway,
    ));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Sürücü'));
    await tester.pumpAndSettle();

    final onlineSwitch = find.byType(Switch);
    await tester.ensureVisible(onlineSwitch);
    await tester.pump();
    await tester.tap(onlineSwitch);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    await tester.tap(find.text('Devam et'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(find.text('Arka plan konum izni gerekli'), findsOneWidget);
    expect(authGateway.lastOnline, isNull);
    await tester.tap(find.text('Ayarları aç'));
    await tester.pumpAndSettle();
    expect(gateway.settingsOpened, isTrue);
    expect(authGateway.lastOnline, isNull);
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
