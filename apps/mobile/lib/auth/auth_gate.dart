import 'package:flutter/material.dart';
import '../data/tag_api_client.dart';
import '../l10n/generated/app_localizations.dart';
import '../notifications/push_notification_service.dart';

abstract interface class AuthGateway {
  Future<String?> readAccessToken();
  Future<String?> readRefreshToken();
  Future<void> refreshSession();
  Future<Map<String, dynamic>> currentUser();
  Future<String> requestOtp(String phoneE164, {required String language});
  Future<void> verifyOtp({
    required String challengeId,
    required String phoneE164,
    required String code,
  });
  Future<Map<String, dynamic>> requestRide({
    required double pickupLatitude,
    required double pickupLongitude,
    double? destinationLatitude,
    double? destinationLongitude,
  });
  Future<List<Map<String, dynamic>>> listDriverVehicles();
  Future<List<Map<String, dynamic>>> driverOffers();
  Future<void> acceptRide(String rideId);
  Future<void> markDriverArrived(String rideId);
  Future<void> startRide(String rideId);
  Future<Map<String, dynamic>> getRide(String rideId);
  Future<List<Map<String, dynamic>>> rideMessages(String rideId);
  Future<void> sendRideMessage(String rideId, String body);
  Future<Map<String, dynamic>> passengerServiceFeeSettings();
  Future<Map<String, dynamic>> updatePassengerServiceFeeSettings({
    required bool enabled,
    required int amountMinor,
    required int vatRateBps,
    required String reason,
  });
  Future<List<Map<String, dynamic>>> notifications({int limit = 30});
  Future<void> markNotificationRead(String notificationId);
  Future<void> registerPushToken({required String platform, required String token});
  Future<void> revokePushToken(String token);
  Future<List<Map<String, dynamic>>> rideHistory({int limit = 30});
  Future<void> cancelRide(String rideId, {required String reason});
  Future<void> setDriverPresence({required bool online, String? vehicleId});
  Future<void> setLocationConsent(bool granted);
  Future<void> publishDriverLocation({
    required double latitude,
    required double longitude,
    required double accuracyMeters,
  });
  Future<void> clearSession();
}

class TagApiAuthGateway implements AuthGateway {
  const TagApiAuthGateway({
    required this.client,
    required this.tokenStore,
  });

  final TagApiClient client;
  final SessionTokenStore tokenStore;

  @override
  Future<String?> readAccessToken() => tokenStore.readAccessToken();

  @override
  Future<String?> readRefreshToken() => tokenStore.readRefreshToken();

  @override
  Future<void> refreshSession() => client.refreshSession();

  @override
  Future<Map<String, dynamic>> currentUser() => client.currentUser();

  @override
  Future<String> requestOtp(String phoneE164, {required String language}) =>
      client.requestOtp(phoneE164, language: language);

  @override
  Future<void> verifyOtp({
    required String challengeId,
    required String phoneE164,
    required String code,
  }) =>
      client.verifyOtp(
        challengeId: challengeId,
        phoneE164: phoneE164,
        code: code,
      );

  @override
  Future<Map<String, dynamic>> requestRide({
    required double pickupLatitude,
    required double pickupLongitude,
    double? destinationLatitude,
    double? destinationLongitude,
  }) =>
      client.requestRide(
        pickupLatitude: pickupLatitude,
        pickupLongitude: pickupLongitude,
        destinationLatitude: destinationLatitude,
        destinationLongitude: destinationLongitude,
      );

  @override
  Future<List<Map<String, dynamic>>> listDriverVehicles() =>
      client.listDriverVehicles();

  @override
  Future<List<Map<String, dynamic>>> driverOffers() async {
    final response = await client.driverOffers();
    final rawOffers = response['offers'];
    if (rawOffers is! List) {
      throw const FormatException('Driver offers response did not contain an offers list.');
    }
    return rawOffers.map((item) {
      if (item is! Map<String, dynamic>) {
        throw const FormatException('Driver offers response contains an invalid item.');
      }
      return Map<String, dynamic>.from(item);
    }).toList(growable: false);
  }

  @override
  Future<void> acceptRide(String rideId) async {
    await client.acceptRide(rideId);
  }

  @override
  Future<void> markDriverArrived(String rideId) async {
    await client.markDriverArrived(rideId);
  }

  @override
  Future<void> startRide(String rideId) async {
    await client.startRide(rideId);
  }

  @override
  Future<Map<String, dynamic>> getRide(String rideId) => client.getRide(rideId);

  @override
  Future<List<Map<String, dynamic>>> rideMessages(String rideId) async {
    final response = await client.rideMessages(rideId);
    final rawMessages = response['messages'];
    if (rawMessages is! List) {
      throw const FormatException('Ride messages response did not contain a messages list.');
    }
    return rawMessages.map((item) {
      if (item is! Map<String, dynamic>) {
        throw const FormatException('Ride messages response contains an invalid item.');
      }
      return Map<String, dynamic>.from(item);
    }).toList(growable: false);
  }

  @override
  Future<void> sendRideMessage(String rideId, String body) async {
    await client.sendRideMessage(rideId, body);
  }

  @override
  Future<Map<String, dynamic>> passengerServiceFeeSettings() =>
      client.passengerServiceFeeSettings();

  @override
  Future<Map<String, dynamic>> updatePassengerServiceFeeSettings({
    required bool enabled,
    required int amountMinor,
    required int vatRateBps,
    required String reason,
  }) =>
      client.updatePassengerServiceFeeSettings(
        enabled: enabled,
        amountMinor: amountMinor,
        vatRateBps: vatRateBps,
        reason: reason,
      );

  @override
  Future<List<Map<String, dynamic>>> notifications({int limit = 30}) async {
    final response = await client.notifications(limit: limit);
    final rawNotifications = response['notifications'];
    if (rawNotifications is! List) {
      throw const FormatException('Notifications response did not contain a list.');
    }
    return rawNotifications.map((item) {
      if (item is! Map<String, dynamic>) {
        throw const FormatException('Notifications response contains an invalid item.');
      }
      return Map<String, dynamic>.from(item);
    }).toList(growable: false);
  }

  @override
  Future<void> markNotificationRead(String notificationId) async {
    await client.markNotificationRead(notificationId);
  }

  @override
  Future<void> registerPushToken({required String platform, required String token}) =>
      client.registerPushToken(platform: platform, token: token);

  @override
  Future<void> revokePushToken(String token) => client.revokePushToken(token);

  @override
  Future<List<Map<String, dynamic>>> rideHistory({int limit = 30}) async {
    final response = await client.rideHistory(limit: limit);
    final rawRides = response['rides'];
    if (rawRides is! List) {
      throw const FormatException('Ride history response did not contain a rides list.');
    }
    return rawRides.map((item) {
      if (item is! Map<String, dynamic>) {
        throw const FormatException('Ride history response contains an invalid item.');
      }
      return Map<String, dynamic>.from(item);
    }).toList(growable: false);
  }

  @override
  Future<void> cancelRide(String rideId, {required String reason}) async {
    await client.cancelRide(rideId, reason: reason);
  }

  @override
  Future<void> setDriverPresence({required bool online, String? vehicleId}) async {
    await client.setDriverPresence(online: online, vehicleId: vehicleId);
  }

  @override
  Future<void> setLocationConsent(bool granted) async {
    await client.setLocationConsent(granted);
  }

  @override
  Future<void> publishDriverLocation({
    required double latitude,
    required double longitude,
    required double accuracyMeters,
  }) async {
    await client.publishDriverLocation(
      latitude: latitude,
      longitude: longitude,
      accuracyMeters: accuracyMeters,
    );
  }

  @override
  Future<void> clearSession() async {
    try {
      final pushToken = await PushNotificationService.currentToken();
      if (pushToken != null) await client.revokePushToken(pushToken);
    } catch (_) {
      // Session clearing must succeed even when push service is unavailable.
    } finally {
      await tokenStore.clear();
    }
  }
}

class AuthGate extends StatefulWidget {
  const AuthGate({
    required this.gateway,
    required this.onLocaleChanged,
    required this.authenticatedBuilder,
    super.key,
  });

  final AuthGateway gateway;
  final ValueChanged<Locale> onLocaleChanged;
  final WidgetBuilder authenticatedBuilder;

  @override
  State<AuthGate> createState() => _AuthGateState();
}

class _AuthGateState extends State<AuthGate> {
  final _phoneController = TextEditingController();
  final _codeController = TextEditingController();
  bool _checkingSession = true;
  bool _busy = false;
  bool _authenticated = false;
  String? _challengeId;
  String? _submittedPhone;
  String? _error;

  @override
  void initState() {
    super.initState();
    _restoreSession();
  }

  @override
  void dispose() {
    _phoneController.dispose();
    _codeController.dispose();
    super.dispose();
  }

  Future<void> _restoreSession() async {
    try {
      final access = await widget.gateway.readAccessToken();
      final refresh = await widget.gateway.readRefreshToken();
      if (access == null && refresh == null) {
        if (mounted) setState(() => _checkingSession = false);
        return;
      }

      try {
        if (access == null) await widget.gateway.refreshSession();
        await widget.gateway.currentUser();
        if (mounted) {
          setState(() {
            _authenticated = true;
            _checkingSession = false;
          });
        }
        return;
      } on ApiException catch (error) {
        if (error.statusCode != 401 || refresh == null) rethrow;
        await widget.gateway.refreshSession();
        await widget.gateway.currentUser();
        if (mounted) {
          setState(() {
            _authenticated = true;
            _checkingSession = false;
          });
        }
        return;
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _checkingSession = false;
          _error = AppLocalizations.of(context)!.authUnavailable;
        });
      }
    }
  }

  Future<void> _requestCode() async {
    final phone = _phoneController.text.trim();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final language = Localizations.localeOf(context).languageCode;
      final challenge = await widget.gateway.requestOtp(phone, language: language);
      if (!mounted) return;
      setState(() {
        _challengeId = challenge;
        _submittedPhone = phone;
        _codeController.clear();
      });
    } catch (_) {
      if (mounted) {
        setState(() {
          _error = AppLocalizations.of(context)!.authRequestFailed;
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verifyCode() async {
    final challenge = _challengeId;
    final phone = _submittedPhone;
    if (challenge == null || phone == null) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.gateway.verifyOtp(
        challengeId: challenge,
        phoneE164: phone,
        code: _codeController.text.trim(),
      );
      await widget.gateway.currentUser();
      if (mounted) setState(() => _authenticated = true);
    } catch (_) {
      if (mounted) {
        setState(() {
          _error = AppLocalizations.of(context)!.authVerifyFailed;
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _changePhone() {
    setState(() {
      _challengeId = null;
      _submittedPhone = null;
      _error = null;
      _codeController.clear();
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    if (_checkingSession) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    if (_authenticated) return widget.authenticatedBuilder(context);

    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.appTitle),
        actions: [
          PopupMenuButton<Locale>(
            tooltip: l10n.language,
            icon: const Icon(Icons.language),
            onSelected: widget.onLocaleChanged,
            itemBuilder: (context) => const [
              PopupMenuItem(value: Locale('tr'), child: Text('Türkçe')),
              PopupMenuItem(value: Locale('en'), child: Text('English')),
              PopupMenuItem(value: Locale('ar'), child: Text('العربية')),
            ],
          ),
        ],
      ),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: ListView(
              shrinkWrap: true,
              padding: const EdgeInsets.all(24),
              children: [
                const Icon(Icons.local_taxi_rounded, size: 64, color: Color(0xFFFFC928)),
                const SizedBox(height: 20),
                Text(
                  l10n.signInTitle,
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                        fontWeight: FontWeight.w800,
                        color: const Color(0xFF142B45),
                      ),
                ),
                const SizedBox(height: 8),
                Text(
                  _challengeId == null ? l10n.signInSubtitle : l10n.otpSent,
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 24),
                if (_challengeId == null) ...[
                  TextField(
                    controller: _phoneController,
                    keyboardType: TextInputType.phone,
                    autofillHints: const [AutofillHints.telephoneNumber],
                    decoration: InputDecoration(
                      labelText: l10n.phoneNumber,
                      hintText: '+905xxxxxxxxx',
                      border: const OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 16),
                  FilledButton(
                    onPressed: _busy ? null : _requestCode,
                    child: _busy
                        ? const SizedBox(
                            height: 18,
                            width: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : Text(l10n.sendOtp),
                  ),
                ] else ...[
                  TextField(
                    controller: _codeController,
                    keyboardType: TextInputType.number,
                    maxLength: 6,
                    autofillHints: const [AutofillHints.oneTimeCode],
                    decoration: InputDecoration(
                      labelText: l10n.verificationCode,
                      border: const OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  FilledButton(
                    onPressed: _busy ? null : _verifyCode,
                    child: _busy
                        ? const SizedBox(
                            height: 18,
                            width: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : Text(l10n.verifyAndContinue),
                  ),
                  TextButton(
                    onPressed: _busy ? null : _changePhone,
                    child: Text(l10n.changePhone),
                  ),
                ],
                if (_error != null) ...[
                  const SizedBox(height: 14),
                  Text(
                    _error!,
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: Colors.red),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class ApiConfigurationScreen extends StatelessWidget {
  const ApiConfigurationScreen({
    required this.onLocaleChanged,
    super.key,
  });

  final ValueChanged<Locale> onLocaleChanged;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.appTitle),
        actions: [
          PopupMenuButton<Locale>(
            tooltip: l10n.language,
            icon: const Icon(Icons.language),
            onSelected: onLocaleChanged,
            itemBuilder: (context) => const [
              PopupMenuItem(value: Locale('tr'), child: Text('Türkçe')),
              PopupMenuItem(value: Locale('en'), child: Text('English')),
              PopupMenuItem(value: Locale('ar'), child: Text('العربية')),
            ],
          ),
        ],
      ),
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(
            l10n.apiConfigurationRequired,
            textAlign: TextAlign.center,
          ),
        ),
      ),
    );
  }
}
