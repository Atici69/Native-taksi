// ignore_for_file: deprecated_member_use

import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';

class PushNotificationService {
  PushNotificationService({
    required this.onTokenRegistered,
    required this.onTokenRevoked,
    required this.onNotificationReceived,
  });

  final Future<void> Function(String token) onTokenRegistered;
  final Future<void> Function(String token) onTokenRevoked;
  final VoidCallback onNotificationReceived;

  static bool _initialized = false;
  static String? _currentToken;

  static bool get isInitialized => _initialized;

  static String? get platformName {
    if (kIsWeb) return null;
    if (defaultTargetPlatform == TargetPlatform.android) return 'android';
    if (defaultTargetPlatform == TargetPlatform.iOS) return 'ios';
    return null;
  }

  static Future<bool> initializeFromEnvironment() async {
    const apiKey = String.fromEnvironment('FIREBASE_API_KEY');
    const projectId = String.fromEnvironment('FIREBASE_PROJECT_ID');
    const senderId = String.fromEnvironment('FIREBASE_MESSAGING_SENDER_ID');
    const androidAppId = String.fromEnvironment('FIREBASE_ANDROID_APP_ID');
    const iosAppId = String.fromEnvironment('FIREBASE_IOS_APP_ID');
    const iosBundleId = String.fromEnvironment('FIREBASE_IOS_BUNDLE_ID');

    if (apiKey.isEmpty || projectId.isEmpty || senderId.isEmpty) return false;

    final platform = platformName;
    final appId = platform == 'android'
        ? androidAppId
        : platform == 'ios'
            ? iosAppId
            : '';
    if (appId.isEmpty || (platform == 'ios' && iosBundleId.isEmpty)) return false;

    try {
      await Firebase.initializeApp(
        options: FirebaseOptions(
          apiKey: apiKey,
          appId: appId,
          messagingSenderId: senderId,
          projectId: projectId,
          iosBundleId: platform == 'ios' ? iosBundleId : null,
        ),
      );
      _initialized = true;
      return true;
    } catch (_) {
      _initialized = false;
      return false;
    }
  }

  StreamSubscription<String>? _tokenSubscription;
  StreamSubscription<RemoteMessage>? _messageSubscription;
  StreamSubscription<RemoteMessage>? _openedSubscription;
  String? _registeredToken;
  bool _started = false;

  Future<void> start() async {
    if (!_initialized || platformName == null || _started) return;
    _started = true;
    _attachListeners();

    final permission = await FirebaseMessaging.instance.requestPermission(
      alert: true,
      badge: true,
      sound: true,
      provisional: false,
    );
    if (!_isAuthorized(permission.authorizationStatus)) return;
    await refreshTokenRegistration();
    final initialMessage = await FirebaseMessaging.instance.getInitialMessage();
    if (initialMessage != null) onNotificationReceived();
  }

  void _attachListeners() {
    final messaging = FirebaseMessaging.instance;
    _tokenSubscription ??= messaging.onTokenRefresh.listen((nextToken) {
      unawaited(_registerToken(nextToken));
    });
    _messageSubscription ??= FirebaseMessaging.onMessage.listen((_) {
      onNotificationReceived();
    });
    _openedSubscription ??= FirebaseMessaging.onMessageOpenedApp.listen((_) {
      onNotificationReceived();
    });
  }

  bool _isAuthorized(AuthorizationStatus status) =>
      status == AuthorizationStatus.authorized ||
      status == AuthorizationStatus.provisional;

  /// Re-checks permission and token when the app returns from system settings.
  /// This also retries iOS token registration when the APNs token was not
  /// available during the initial launch.
  Future<void> refreshTokenRegistration() async {
    if (!_initialized || platformName == null || !_started) return;
    try {
      final settings = await FirebaseMessaging.instance.getNotificationSettings();
      if (!_isAuthorized(settings.authorizationStatus)) return;
      final token = await FirebaseMessaging.instance.getToken();
      if (token != null && token.isNotEmpty) await _registerToken(token);
    } catch (_) {
      // A later app-resume event retries transient APNs/FCM registration errors.
    }
  }

  Future<void> _registerToken(String token) async {
    if (token.isEmpty || token == _registeredToken) return;
    final previousToken = _registeredToken;
    try {
      await onTokenRegistered(token);
      _registeredToken = token;
      _currentToken = token;
      if (previousToken != null && previousToken != token) {
        await onTokenRevoked(previousToken).catchError((_) {});
      }
    } catch (_) {
      // Keep the old registered token and allow the next refresh to retry.
    }
  }

  static Future<String?> currentToken() async {
    if (!_initialized || platformName == null) return null;
    try {
      final token = await FirebaseMessaging.instance.getToken();
      if (token != null && token.isNotEmpty) _currentToken = token;
      return _currentToken;
    } catch (_) {
      return _currentToken;
    }
  }

  Future<void> dispose() async {
    _started = false;
    await _tokenSubscription?.cancel();
    await _messageSubscription?.cancel();
    await _openedSubscription?.cancel();
    _tokenSubscription = null;
    _messageSubscription = null;
    _openedSubscription = null;
  }
}
