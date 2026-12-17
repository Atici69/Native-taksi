import 'dart:io' show Platform;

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
  Stream<DevicePosition> getPositionStream({required bool background});
  Future<bool> openAppSettings();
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
  Stream<DevicePosition> getPositionStream({required bool background}) {
    final LocationSettings settings;
    if (Platform.isAndroid) {
      settings = AndroidSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: 10,
        intervalDuration: const Duration(seconds: 10),
        foregroundNotificationConfig: background
            ? const ForegroundNotificationConfig(
                notificationTitle: 'TAG Taksi sürücü konumu',
                notificationText: 'Yolculuk çağrıları için konumunuz paylaşılıyor.',
                notificationChannelName: 'TAG Taksi konum hizmeti',
                enableWakeLock: true,
                setOngoing: true,
              )
            : null,
      );
    } else if (Platform.isIOS) {
      settings = AppleSettings(
        accuracy: LocationAccuracy.best,
        distanceFilter: 10,
        activityType: ActivityType.automotiveNavigation,
        pauseLocationUpdatesAutomatically: false,
        showBackgroundLocationIndicator: background,
        allowBackgroundLocationUpdates: background,
      );
    } else {
      settings = const LocationSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: 10,
      );
    }

    return Geolocator.getPositionStream(locationSettings: settings).map(
      (position) => DevicePosition(
        latitude: position.latitude,
        longitude: position.longitude,
        accuracyMeters: position.accuracy,
        timestamp: position.timestamp,
      ),
    );
  }

  @override
  Future<bool> openAppSettings() => Geolocator.openAppSettings();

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

  Future<LocationPermissionState> _ensurePermission({required bool requireBackground}) async {
    if (!await _gateway.isServiceEnabled()) {
      throw const LocationServiceException(
        'Location services are disabled.',
        code: 'location_service_disabled',
      );
    }

    var permission = await _gateway.checkPermission();
    if (permission == LocationPermissionState.denied) {
      permission = await _gateway.requestPermission();
    }
    if (permission == LocationPermissionState.deniedForever) {
      throw const LocationServiceException(
        'Location permission was denied permanently.',
        code: 'location_permission_denied_forever',
      );
    }
    if (permission == LocationPermissionState.denied) {
      throw const LocationServiceException(
        'Location permission was not granted.',
        code: 'location_permission_denied',
      );
    }
    if (requireBackground && permission != LocationPermissionState.always) {
      throw const LocationServiceException(
        'Allow location access all the time in system settings to stay online in the background.',
        code: 'background_location_permission_required',
      );
    }
    return permission;
  }

  Future<DevicePosition> getCurrentPosition({bool requireBackground = false}) async {
    await _ensurePermission(requireBackground: requireBackground);
    return _gateway.getCurrentPosition();
  }

  Future<Stream<DevicePosition>> startPositionStream({bool background = false}) async {
    await _ensurePermission(requireBackground: background);
    return _gateway.getPositionStream(background: background);
  }

  Future<bool> openAppSettings() => _gateway.openAppSettings();
}

class LocationServiceException implements Exception {
  const LocationServiceException(this.message, {this.code});

  final String message;
  final String? code;

  @override
  String toString() => message;
}
