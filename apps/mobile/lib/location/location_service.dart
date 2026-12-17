import 'package:geolocator/geolocator.dart';

enum LocationPermissionState { denied, deniedForever, whileInUse, always }

class DevicePosition {
  const DevicePosition({
    required this.latitude,
    required this.longitude,
    required this.accuracyMeters,
    required this.timestamp,
  });

  final double latitude;
  final double longitude;
  final double accuracyMeters;
  final DateTime timestamp;
}

abstract interface class LocationGateway {
  Future<bool> isServiceEnabled();
  Future<LocationPermissionState> checkPermission();
  Future<LocationPermissionState> requestPermission();
  Future<DevicePosition> getCurrentPosition();
}

class GeolocatorGateway implements LocationGateway {
  LocationPermissionState _mapPermission(LocationPermission permission) {
    return switch (permission) {
      LocationPermission.denied => LocationPermissionState.denied,
      LocationPermission.deniedForever => LocationPermissionState.deniedForever,
      LocationPermission.whileInUse => LocationPermissionState.whileInUse,
      LocationPermission.always => LocationPermissionState.always,
      LocationPermission.unableToDetermine => LocationPermissionState.denied,
    };
  }

  @override
  Future<bool> isServiceEnabled() => Geolocator.isLocationServiceEnabled();

  @override
  Future<LocationPermissionState> checkPermission() async =>
      _mapPermission(await Geolocator.checkPermission());

  @override
  Future<LocationPermissionState> requestPermission() async =>
      _mapPermission(await Geolocator.requestPermission());

  @override
  Future<DevicePosition> getCurrentPosition() async {
    final position = await Geolocator.getCurrentPosition(
      locationSettings: const LocationSettings(
        accuracy: LocationAccuracy.high,
        timeLimit: Duration(seconds: 15),
      ),
    );
    return DevicePosition(
      latitude: position.latitude,
      longitude: position.longitude,
      accuracyMeters: position.accuracy,
      timestamp: position.timestamp,
    );
  }
}

class LocationService {
  LocationService(this._gateway);

  final LocationGateway _gateway;

  Future<DevicePosition> getCurrentPosition() async {
    if (!await _gateway.isServiceEnabled()) {
      throw const LocationServiceException('Location services are disabled.');
    }

    var permission = await _gateway.checkPermission();
    if (permission == LocationPermissionState.denied) {
      permission = await _gateway.requestPermission();
    }
    if (permission == LocationPermissionState.denied ||
        permission == LocationPermissionState.deniedForever) {
      throw const LocationServiceException('Location permission was not granted.');
    }

    return _gateway.getCurrentPosition();
  }
}

class LocationServiceException implements Exception {
  const LocationServiceException(this.message);

  final String message;

  @override
  String toString() => message;
}
