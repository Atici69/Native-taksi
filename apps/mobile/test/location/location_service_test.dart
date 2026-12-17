import 'package:flutter_test/flutter_test.dart';
import 'package:tag_taksi/location/location_service.dart';

class FakeLocationGateway implements LocationGateway {
  bool serviceEnabled = true;
  LocationPermissionState permission = LocationPermissionState.whileInUse;
  LocationPermissionState requestedPermission = LocationPermissionState.whileInUse;
  int requestCount = 0;

  @override
  Future<bool> isServiceEnabled() async => serviceEnabled;

  @override
  Future<LocationPermissionState> checkPermission() async => permission;

  @override
  Future<LocationPermissionState> requestPermission() async {
    requestCount++;
    return requestedPermission;
  }

  @override
  Future<DevicePosition> getCurrentPosition() async => DevicePosition(
        latitude: 41.0082,
        longitude: 28.9784,
        accuracyMeters: 8,
        timestamp: DateTime.utc(2026, 12, 17),
      );
}

void main() {
  test('returns current location when permission is already granted', () async {
    final gateway = FakeLocationGateway();
    final result = await LocationService(gateway).getCurrentPosition();
    expect(result.latitude, 41.0082);
    expect(gateway.requestCount, 0);
  });

  test('requests permission when initially denied', () async {
    final gateway = FakeLocationGateway()
      ..permission = LocationPermissionState.denied;
    final result = await LocationService(gateway).getCurrentPosition();
    expect(result.longitude, 28.9784);
    expect(gateway.requestCount, 1);
  });

  test('fails when location services are disabled', () async {
    final gateway = FakeLocationGateway()..serviceEnabled = false;
    await expectLater(
      LocationService(gateway).getCurrentPosition(),
      throwsA(isA<LocationServiceException>()),
    );
  });

  test('fails when permission remains denied', () async {
    final gateway = FakeLocationGateway()
      ..permission = LocationPermissionState.denied
      ..requestedPermission = LocationPermissionState.deniedForever;
    await expectLater(
      LocationService(gateway).getCurrentPosition(),
      throwsA(isA<LocationServiceException>()),
    );
  });
}
