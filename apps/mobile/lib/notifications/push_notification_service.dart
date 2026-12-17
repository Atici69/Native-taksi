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

  Future<void> start() async {
    if (!_initialized || platformName == null) return;
    final messaging = FirebaseMessaging.instance;
    final permission = await messaging.requestPermission(
      alert: true,
      badge: true,
      sound: true,
      provisional: false,
    );
    if (permission.authorizationStatus == AuthorizationStatus.denied) return;

    final token = await messaging.getToken();
    if (token != null && token.isNotEmpty) {
      _currentToken = token;
      await onTokenRegistered(token);
    }

    _tokenSubscription = messaging.onTokenRefresh.listen((nextToken) {
      final previousToken = _currentToken;
      _currentToken = nextToken;
      if (previousToken != null && previousToken != nextToken) {
        unawaited(onTokenRevoked(previousToken).catchError((_) {}));
      }
      unawaited(onTokenRegistered(nextToken).catchError((_) {}));
    });

    _messageSubscription = FirebaseMessaging.onMessage.listen((_) {
      onNotificationReceived();
    });
    _openedSubscription = FirebaseMessaging.onMessageOpenedApp.listen((_) {
      onNotificationReceived();
    });
    final initialMessage = await messaging.getInitialMessage();
    if (initialMessage != null) onNotificationReceived();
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
    await _tokenSubscription?.cancel();
    await _messageSubscription?.cancel();
    await _openedSubscription?.cancel();
  }
}
