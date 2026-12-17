// ignore_for_file: deprecated_member_use
import 'dart:async';

import 'package:flutter/material.dart';
import 'notifications/push_notification_service.dart';
import 'package:latlong2/latlong.dart';
import 'auth/auth_gate.dart';
import 'data/tag_api_client.dart';
import 'location/location_service.dart';
import 'l10n/generated/app_localizations.dart';
import 'map/destination_picker.dart';
import 'messaging/ride_chat_sheet.dart';
import 'admin/passenger_service_fee_admin_sheet.dart';
import 'notifications/notification_center_sheet.dart';
import 'history/ride_history_sheet.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await PushNotificationService.initializeFromEnvironment();
  const apiBaseUrl = String.fromEnvironment('API_BASE_URL');
  AuthGateway? authGateway;
  if (apiBaseUrl.isNotEmpty) {
    try {
      final tokenStore = FlutterSecureSessionTokenStore();
      final client = TagApiClient(
        baseUrl: apiBaseUrl,
        tokenStore: tokenStore,
      );
      authGateway = TagApiAuthGateway(
        client: client,
        tokenStore: tokenStore,
      );
    } catch (_) {
      authGateway = null;
    }
  }
  runApp(TagTaksiApp(authGateway: authGateway));
}

enum AppMode { passenger, driver }

class TagTaksiApp extends StatefulWidget {
  const TagTaksiApp({this.authGateway, this.locationGateway, super.key});

  final AuthGateway? authGateway;
  final LocationGateway? locationGateway;

  @override
  State<TagTaksiApp> createState() => _TagTaksiAppState();
}

class _TagTaksiAppState extends State<TagTaksiApp> {
  Locale _locale = const Locale('tr');

  void _changeLocale(Locale locale) => setState(() => _locale = locale);

  @override
  Widget build(BuildContext context) {
    const navy = Color(0xFF142B45);
    const yellow = Color(0xFFFFC928);
    return MaterialApp(
      locale: _locale,
      onGenerateTitle: (context) => AppLocalizations.of(context)!.appTitle,
      debugShowCheckedModeBanner: false,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      supportedLocales: AppLocalizations.supportedLocales,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(
          seedColor: navy,
          primary: navy,
          secondary: yellow,
          surface: const Color(0xFFFFFEFA),
        ),
        scaffoldBackgroundColor: const Color(0xFFF7F8FA),
        appBarTheme: const AppBarTheme(
          backgroundColor: Color(0xFFF7F8FA),
          foregroundColor: navy,
          centerTitle: false,
        ),
        cardTheme: CardThemeData(
          color: Colors.white,
          elevation: 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(20),
            side: const BorderSide(color: Color(0xFFE8ECF1)),
          ),
        ),
      ),
      home: widget.authGateway == null
          ? ApiConfigurationScreen(onLocaleChanged: _changeLocale)
          : AuthGate(
              gateway: widget.authGateway!,
              onLocaleChanged: _changeLocale,
              authenticatedBuilder: (_) => ModeHomePage(
                gateway: widget.authGateway!,
                locationGateway: widget.locationGateway,
                onLocaleChanged: _changeLocale,
              ),
            ),
    );
  }
}

class ModeHomePage extends StatefulWidget {
  const ModeHomePage({
    required this.gateway,
    required this.onLocaleChanged,
    this.locationGateway,
    super.key,
  });

  final AuthGateway gateway;
  final LocationGateway? locationGateway;
  final ValueChanged<Locale> onLocaleChanged;

  @override
  State<ModeHomePage> createState() => _ModeHomePageState();
}

class _ModeHomePageState extends State<ModeHomePage> with WidgetsBindingObserver {
  late final LocationService _locationService;
  StreamSubscription<DevicePosition>? _locationSubscription;
  Timer? _offersTimer;
  bool _publishingLocation = false;
  bool _loadingOffers = false;
  bool _acceptingRide = false;
  List<Map<String, dynamic>> _driverOffers = [];
  String? _activeRideId;
  String? _activeRideStatus;
  String? _activePassengerRideId;
  String? _passengerRideStatus;
  int? _passengerMeterFareMinor;
  PassengerServiceFeeBreakdown? _passengerServiceFee;
  Timer? _passengerRideTimer;
  Timer? _notificationsTimer;
  bool _loadingNotifications = false;
  List<Map<String, dynamic>> _notifications = [];
  bool _changingPresence = false;
  AppMode _mode = AppMode.passenger;
  bool _driverOnline = false;
  DevicePosition? _driverCurrentPosition;
  bool _requestingTaxi = false;
  bool _loadingVehicles = false;
  List<Map<String, dynamic>> _driverVehicles = [];
  String? _selectedVehicleId;
  String? _currentUserId;
  bool _isSystemAdmin = false;
  PushNotificationService? _pushNotificationService;

  bool get _isDriver => _mode == AppMode.driver;

  @override
  void initState() {
    super.initState();
    _locationService = LocationService(widget.locationGateway ?? GeolocatorGateway());
    WidgetsBinding.instance.addObserver(this);
    _loadCurrentUserId();
  }

  Future<void> _loadCurrentUserId() async {
    try {
      final user = await widget.gateway.currentUser();
      final userId = user['id']?.toString();
      final rawRoles = user['roles'];
      final isSystemAdmin = rawRoles is List &&
          rawRoles.map((role) => role.toString()).contains('system_admin');
      if (mounted) {
        setState(() {
          _currentUserId = userId;
          _isSystemAdmin = isSystemAdmin;
        });
        _loadNotifications();
        _startNotificationPolling();
        unawaited(_startPushNotifications());
      }
    } catch (_) {
      // The authenticated ride API still enforces participant identity.
    }
  }

  Future<void> _startPushNotifications() async {
    final platform = PushNotificationService.platformName;
    if (!PushNotificationService.isInitialized || platform == null) return;
    final service = PushNotificationService(
      onTokenRegistered: (token) => widget.gateway.registerPushToken(
        platform: platform,
        token: token,
      ),
      onTokenRevoked: widget.gateway.revokePushToken,
      onNotificationReceived: () => _loadNotifications(),
    );
    try {
      await service.start();
      if (!mounted) {
        await service.dispose();
        return;
      }
      _pushNotificationService = service;
    } catch (_) {
      await service.dispose();
    }
  }

  @override
  void dispose() {
    final locationSubscription = _locationSubscription;
    if (locationSubscription != null) unawaited(locationSubscription.cancel());
    _offersTimer?.cancel();
    _passengerRideTimer?.cancel();
    _notificationsTimer?.cancel();
    final pushService = _pushNotificationService;
    if (pushService != null) unawaited(pushService.dispose());
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused) {
      _notificationsTimer?.cancel();
      _notificationsTimer = null;
    } else if (state == AppLifecycleState.resumed && _currentUserId != null) {
      _loadNotifications();
      _startNotificationPolling();
      unawaited(_pushNotificationService?.refreshTokenRegistration());
      if (_driverOnline) _loadDriverOffers(showError: false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final title = _isDriver ? l10n.driverMode : l10n.passengerMode;
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 20,
        title: Row(
          children: [
            Container(
              width: 38,
              height: 38,
              decoration: BoxDecoration(
                color: const Color(0xFFFFC928),
                borderRadius: BorderRadius.circular(12),
              ),
              alignment: Alignment.center,
              child: const Text(
                'T',
                style: TextStyle(
                  color: Color(0xFF142B45),
                  fontWeight: FontWeight.w900,
                  fontSize: 24,
                ),
              ),
            ),
            const SizedBox(width: 10),
            Text(
              l10n.appTitle.toUpperCase(),
              style: const TextStyle(fontWeight: FontWeight.w900, letterSpacing: 1),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: l10n.notificationCenter,
            onPressed: _openNotificationCenter,
            icon: Badge(
              isLabelVisible: _unreadNotificationCount > 0,
              label: Text(_unreadNotificationCount.toString()),
              child: const Icon(Icons.notifications_outlined),
            ),
          ),
          if (_isSystemAdmin)
            IconButton(
              tooltip: l10n.adminPanel,
              onPressed: _openPassengerServiceFeeAdmin,
              icon: const Icon(Icons.admin_panel_settings_outlined),
            ),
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
          IconButton(
            tooltip: l10n.profile,
            onPressed: () => _showMessage(l10n.profilePending),
            icon: const Icon(Icons.account_circle_outlined),
          ),
          const SizedBox(width: 8),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 28),
          children: [
            Text(
              title,
              style: Theme.of(context).textTheme.headlineMedium?.copyWith(
                    fontWeight: FontWeight.w800,
                    color: const Color(0xFF142B45),
                  ),
            ),
            const SizedBox(height: 6),
            Text(
              _isDriver ? l10n.driverIntro : l10n.passengerIntro,
              style: Theme.of(context).textTheme.bodyLarge?.copyWith(color: Colors.black54),
            ),
            const SizedBox(height: 20),
            _ModeSwitcher(
              mode: _mode,
              onChanged: (mode) {
                setState(() => _mode = mode);
                if (mode == AppMode.driver) _loadDriverVehicles();
              },
            ),
            const SizedBox(height: 18),
            if (_isDriver) ...[
              _DriverStatusCard(
                online: _driverOnline,
                loadingVehicles: _loadingVehicles || _changingPresence,
                vehicles: _driverVehicles
                    .where((vehicle) => vehicle['approvalStatus'] == 'approved')
                    .toList(growable: false),
                selectedVehicleId: _selectedVehicleId,
                onVehicleChanged: (value) => setState(() => _selectedVehicleId = value),
                onChanged: _changeDriverPresence,
              ),
              const SizedBox(height: 16),
              _DriverOffersSection(
                offers: _driverOffers,
                loading: _loadingOffers,
                accepting: _acceptingRide,
                online: _driverOnline,
                onRefresh: _loadDriverOffers,
                onAccept: _acceptRide,
              ),
              if (_activeRideId != null) ...[
                const SizedBox(height: 12),
                _DriverActiveRideCard(
                  status: _activeRideStatus ?? 'accepted',
                  onArrived: _markDriverArrived,
                  onStart: _startAcceptedRide,
                  onChat: () => _openRideChat(_activeRideId!),
                ),
              ],
              const SizedBox(height: 16),
            ],
            _MapPlaceholder(
              driverPosition: _isDriver ? _driverCurrentPosition : null,
            ),
            const SizedBox(height: 16),
            if (!_isDriver)
              _ActionCard(
                icon: Icons.local_taxi,
                title: l10n.callTaxi,
                subtitle: l10n.callTaxiSubtitle,
                action: l10n.callTaxi,
                onTap: () { _requestTaxi(); },
              ),
            if (!_isDriver && _activePassengerRideId != null)
              _PassengerRideStatusCard(
                status: _passengerRideStatus ?? 'requested',
                meterFareMinor: _passengerMeterFareMinor,
                serviceFee: _passengerServiceFee,
                onRefresh: _refreshPassengerRide,
                onCancel: _cancelPassengerRide,
                onChat: () => _openRideChat(_activePassengerRideId!),
              ),
            const SizedBox(height: 12),
            _ActionCard(
              icon: Icons.history,
              title: l10n.myTrips,
              subtitle: l10n.myTripsSubtitle,
              action: l10n.view,
              onTap: _openRideHistory,
            ),
            const SizedBox(height: 12),
            _ActionCard(
              icon: Icons.account_balance_wallet_outlined,
              title: _isDriver ? l10n.wallet : l10n.payments,
              subtitle: _isDriver ? l10n.walletSubtitle : l10n.paymentsSubtitle,
              action: l10n.open,
              onTap: () => _showMessage(l10n.walletPending),
            ),
          ],
        ),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: 0,
        destinations: [
          NavigationDestination(icon: const Icon(Icons.home_outlined), label: l10n.home),
          NavigationDestination(icon: const Icon(Icons.history), label: l10n.trips),
          NavigationDestination(icon: const Icon(Icons.menu), label: l10n.menu),
        ],
        onDestinationSelected: (index) {
          if (index == 1) {
            _openRideHistory();
          } else if (index == 2) {
            _showMessage(l10n.sectionPending);
          }
        },
      ),
    );
  }

  Future<void> _loadDriverVehicles() async {
    if (_loadingVehicles) return;
    setState(() => _loadingVehicles = true);
    try {
      final vehicles = await widget.gateway.listDriverVehicles();
      if (!mounted) return;
      final approved = vehicles.where((vehicle) => vehicle['approvalStatus'] == 'approved').toList();
      String? selected;
      for (final vehicle in approved) {
        if (vehicle['active'] == true) {
          selected = vehicle['vehicleId']?.toString();
          break;
        }
      }
      selected ??= approved.isNotEmpty ? approved.first['vehicleId']?.toString() : null;
      setState(() {
        _driverVehicles = vehicles;
        _selectedVehicleId = selected;
      });
    } on ApiException {
      if (mounted) _showMessage(AppLocalizations.of(context)!.driverVehiclesFailed);
    } catch (_) {
      if (mounted) _showMessage(AppLocalizations.of(context)!.driverVehiclesFailed);
    } finally {
      if (mounted) setState(() => _loadingVehicles = false);
    }
  }

  Future<void> _changeDriverPresence(bool online) async {
    final l10n = AppLocalizations.of(context)!;
    if (_changingPresence) return;
    if (online && _selectedVehicleId == null) {
      _showMessage(l10n.vehicleApprovalRequired);
      return;
    }

    setState(() => _changingPresence = true);
    try {
      if (online) {
        final accepted = await showDialog<bool>(
          context: context,
          builder: (dialogContext) => AlertDialog(
            title: Text(l10n.driverLocationConsentTitle),
            content: Text(l10n.driverLocationBackgroundDisclosure),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(dialogContext).pop(false),
                child: Text(l10n.cancel),
              ),
              FilledButton(
                onPressed: () => Navigator.of(dialogContext).pop(true),
                child: Text(l10n.continueAction),
              ),
            ],
          ),
        );
        if (accepted != true || !mounted) return;

        final position = await _locationService.getCurrentPosition(requireBackground: true);
        final locationStream = await _locationService.startPositionStream(background: true);
        await widget.gateway.setLocationConsent(true);
        await widget.gateway.publishDriverLocation(
          latitude: position.latitude,
          longitude: position.longitude,
          accuracyMeters: position.accuracyMeters,
        );
        await widget.gateway.setDriverPresence(
          online: true,
          vehicleId: _selectedVehicleId,
        );
        if (!mounted) return;
        setState(() {
          _driverOnline = true;
          _driverCurrentPosition = position;
        });
        await _locationSubscription?.cancel();
        _locationSubscription = locationStream.listen(
          _publishDriverPosition,
          onError: (_) => _goOfflineForLocationFailure(),
        );
        _loadDriverOffers();
        _offersTimer?.cancel();
        _offersTimer = Timer.periodic(
          const Duration(seconds: 5),
          (_) => _loadDriverOffers(showError: false),
        );
        _showMessage(l10n.driverOnline);
      } else {
        await _locationSubscription?.cancel();
        _locationSubscription = null;
        _offersTimer?.cancel();
        _offersTimer = null;
        await widget.gateway.setDriverPresence(online: false);
        if (!mounted) return;
        setState(() {
          _driverOnline = false;
          _driverOffers = [];
          _driverCurrentPosition = null;
        });
        _showMessage(l10n.driverOffline);
      }
    } on LocationServiceException catch (error) {
      if ((error.code == 'background_location_permission_required' ||
              error.code == 'location_permission_denied_forever') &&
          mounted) {
        await _showBackgroundLocationSettingsDialog();
      } else if (mounted) {
        _showMessage(error.code == 'location_service_disabled'
            ? l10n.locationServiceDisabled
            : l10n.locationPermissionDenied);
      }
    } on ApiException {
      if (mounted) _showMessage(l10n.driverAvailabilityFailed);
    } catch (_) {
      if (mounted) _showMessage(l10n.driverAvailabilityFailed);
    } finally {
      if (mounted) setState(() => _changingPresence = false);
    }
  }

  Future<void> _loadDriverOffers({bool showError = true}) async {
    if (!_driverOnline || _loadingOffers || _acceptingRide) return;
    setState(() => _loadingOffers = true);
    try {
      final offers = await widget.gateway.driverOffers();
      if (mounted && !_acceptingRide && _driverOnline) {
        setState(() => _driverOffers = offers);
      }
    } on ApiException {
      if (mounted && showError) _showMessage(AppLocalizations.of(context)!.driverOffersFailed);
    } catch (_) {
      if (mounted && showError) _showMessage(AppLocalizations.of(context)!.driverOffersFailed);
    } finally {
      if (mounted) setState(() => _loadingOffers = false);
    }
  }

  Future<void> _acceptRide(String rideId) async {
    if (_acceptingRide) return;
    final l10n = AppLocalizations.of(context)!;
    setState(() => _acceptingRide = true);
    try {
      await widget.gateway.acceptRide(rideId);
      if (!mounted) return;
      setState(() {
        _driverOffers = [];
        _acceptingRide = false;
        _activeRideId = rideId;
        _activeRideStatus = 'accepted';
      });
      _offersTimer?.cancel();
      _offersTimer = null;
      _showMessage(l10n.rideAccepted);
    } on ApiException {
      if (mounted) _showMessage(l10n.rideAcceptFailed);
    } catch (_) {
      if (mounted) _showMessage(l10n.rideAcceptFailed);
    } finally {
      if (mounted) setState(() => _acceptingRide = false);
    }
  }

  Future<void> _markDriverArrived() async {
    final rideId = _activeRideId;
    if (rideId == null) return;
    final l10n = AppLocalizations.of(context)!;
    try {
      await widget.gateway.markDriverArrived(rideId);
      if (!mounted) return;
      setState(() => _activeRideStatus = 'driver_arrived');
      _showMessage(l10n.driverArrived);
    } on ApiException {
      if (mounted) _showMessage(l10n.rideStatusUpdateFailed);
    } catch (_) {
      if (mounted) _showMessage(l10n.rideStatusUpdateFailed);
    }
  }

  Future<void> _startAcceptedRide() async {
    final rideId = _activeRideId;
    if (rideId == null) return;
    final l10n = AppLocalizations.of(context)!;
    try {
      await widget.gateway.startRide(rideId);
      if (!mounted) return;
      setState(() => _activeRideStatus = 'in_progress');
      _showMessage(l10n.rideStarted);
    } on ApiException {
      if (mounted) _showMessage(l10n.rideStatusUpdateFailed);
    } catch (_) {
      if (mounted) _showMessage(l10n.rideStatusUpdateFailed);
    }
  }

  Future<void> _publishDriverPosition(DevicePosition position) async {
    if (!_driverOnline || _publishingLocation) return;
    _publishingLocation = true;
    try {
      await widget.gateway.publishDriverLocation(
        latitude: position.latitude,
        longitude: position.longitude,
        accuracyMeters: position.accuracyMeters,
      );
      if (mounted) setState(() => _driverCurrentPosition = position);
    } catch (_) {
      await _goOfflineForLocationFailure();
    } finally {
      _publishingLocation = false;
    }
  }

  Future<void> _showBackgroundLocationSettingsDialog() async {
    final l10n = AppLocalizations.of(context)!;
    final openSettings = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(l10n.backgroundLocationPermissionTitle),
        content: Text(l10n.backgroundLocationPermissionBody),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: Text(l10n.cancel),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: Text(l10n.openSettings),
          ),
        ],
      ),
    );
    if (openSettings == true) await _locationService.openAppSettings();
  }

  Future<void> _goOfflineForLocationFailure() async {
    await _locationSubscription?.cancel();
    _locationSubscription = null;
    _offersTimer?.cancel();
    _offersTimer = null;
    try {
      await widget.gateway.setDriverPresence(online: false);
    } catch (_) {
      // The server-side location lease expires independently if offline cannot be sent.
    }
    if (mounted) {
      setState(() {
        _driverOnline = false;
        _driverCurrentPosition = null;
        _driverOffers = [];
      });
      _showMessage(AppLocalizations.of(context)!.driverLocationLost);
    }
  }


  int get _unreadNotificationCount =>
      _notifications.where((item) => item['readAt'] == null).length;

  void _startNotificationPolling() {
    _notificationsTimer?.cancel();
    _notificationsTimer = Timer.periodic(
      const Duration(seconds: 30),
      (_) => _loadNotifications(),
    );
  }

  Future<void> _loadNotifications() async {
    if (_loadingNotifications || _currentUserId == null) return;
    _loadingNotifications = true;
    try {
      final notifications = await widget.gateway.notifications();
      if (mounted) setState(() => _notifications = notifications);
    } catch (_) {
      // The inbox is supplementary; ride requests remain independent of it.
    } finally {
      _loadingNotifications = false;
    }
  }

  Future<void> _openRideHistory() async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => RideHistorySheet(
        loadRides: widget.gateway.rideHistory,
      ),
    );
  }

  Future<void> _openNotificationCenter() async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => NotificationCenterSheet(
        loadNotifications: widget.gateway.notifications,
        markRead: widget.gateway.markNotificationRead,
        onChanged: _loadNotifications,
      ),
    );
  }

  Future<void> _openPassengerServiceFeeAdmin() async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => PassengerServiceFeeAdminSheet(
        loadSettings: widget.gateway.passengerServiceFeeSettings,
        saveSettings: ({
          required bool enabled,
          required int amountMinor,
          required int vatRateBps,
          required String reason,
        }) =>
            widget.gateway.updatePassengerServiceFeeSettings(
          enabled: enabled,
          amountMinor: amountMinor,
          vatRateBps: vatRateBps,
          reason: reason,
        ),
      ),
    );
  }

  Future<void> _openRideChat(String rideId) async {
    var currentUserId = _currentUserId;
    if (currentUserId == null) {
      try {
        final user = await widget.gateway.currentUser();
        currentUserId = user['id']?.toString();
      } catch (_) {
        currentUserId = null;
      }
    }
    if (!mounted || currentUserId == null || currentUserId.isEmpty) {
      if (mounted) _showMessage(AppLocalizations.of(context)!.messagesLoadFailed);
      return;
    }
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => RideChatSheet(
        rideId: rideId,
        currentUserId: currentUserId!,
        loadMessages: () async => widget.gateway.rideMessages(rideId),
        sendMessage: (body) => widget.gateway.sendRideMessage(rideId, body),
      ),
    );
  }

  Future<void> _refreshPassengerRide({bool showErrors = true}) async {
    final rideId = _activePassengerRideId;
    if (rideId == null || _isDriver) return;
    try {
      final response = await widget.gateway.getRide(rideId);
      final ride = response['ride'];
      final status = ride is Map<String, dynamic> ? ride['status']?.toString() : null;
      final meterFareRaw = ride is Map<String, dynamic> ? ride['meterFareMinor'] : null;
      final meterFare = _safeMinorAmount(meterFareRaw);
      final serviceFee = ride is Map<String, dynamic>
          ? PassengerServiceFeeBreakdown.fromJson(ride['passengerServiceFee'])
          : null;
      if (status != null && mounted) {
        setState(() {
          _passengerRideStatus = status;
          _passengerMeterFareMinor = meterFare;
          _passengerServiceFee = serviceFee;
        });
        if (status == 'completed' || status == 'cancelled') {
          _passengerRideTimer?.cancel();
          _passengerRideTimer = null;
        }
      }
    } catch (_) {
      if (mounted && showErrors) {
        _showMessage(AppLocalizations.of(context)!.rideStatusRefreshFailed);
      }
    }
  }

  Future<void> _cancelPassengerRide() async {
    final rideId = _activePassengerRideId;
    if (rideId == null) return;
    final l10n = AppLocalizations.of(context)!;
    try {
      await widget.gateway.cancelRide(rideId, reason: 'passenger_cancelled');
      if (!mounted) return;
      setState(() {
        _passengerRideStatus = 'cancelled';
        _passengerMeterFareMinor = null;
        _passengerServiceFee = null;
      });
      _passengerRideTimer?.cancel();
      _passengerRideTimer = null;
      _showMessage(l10n.rideCancelled);
    } on ApiException {
      if (mounted) _showMessage(l10n.rideCancelFailed);
    } catch (_) {
      if (mounted) _showMessage(l10n.rideCancelFailed);
    }
  }

  Future<void> _requestTaxi() async {
    if (_requestingTaxi) return;
    final l10n = AppLocalizations.of(context)!;
    if (_activePassengerRideId != null &&
        _passengerRideStatus != 'completed' &&
        _passengerRideStatus != 'cancelled') {
      _showMessage(l10n.activeRideExists);
      return;
    }
    final accepted = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(l10n.callTaxi),
        content: Text(l10n.locationDisclosure),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: Text(l10n.cancel),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: Text(l10n.continueAction),
          ),
        ],
      ),
    );
    if (accepted != true || !mounted) return;

    setState(() => _requestingTaxi = true);
    try {
      final position = await _locationService.getCurrentPosition();
      if (!mounted) return;
      final destination = await showDestinationPicker(
        context: context,
        pickupLatitude: position.latitude,
        pickupLongitude: position.longitude,
      );
      if (destination == null || !mounted) return;
      final result = await widget.gateway.requestRide(
        pickupLatitude: position.latitude,
        pickupLongitude: position.longitude,
        destinationLatitude: destination.destination?.latitude,
        destinationLongitude: destination.destination?.longitude,
      );
      if (!mounted) return;
      final rideId = result['rideId']?.toString();
      if (rideId == null || rideId.isEmpty) {
        _showMessage(l10n.rideRequestFailed);
        return;
      }
      setState(() {
        _activePassengerRideId = rideId;
        _passengerRideStatus = 'requested';
        _passengerMeterFareMinor = null;
        _passengerServiceFee = null;
      });
      _passengerRideTimer?.cancel();
      _passengerRideTimer = Timer.periodic(
        const Duration(seconds: 5),
        (_) => _refreshPassengerRide(showErrors: false),
      );
      _showMessage(l10n.rideRequestCreated);
      _refreshPassengerRide(showErrors: false);
    } on LocationServiceException catch (error) {
      if (!mounted) return;
      _showMessage(error.message.contains('disabled')
          ? l10n.locationServiceDisabled
          : l10n.locationPermissionDenied);
    } on ApiException {
      if (!mounted) return;
      _showMessage(l10n.rideRequestFailed);
    } catch (_) {
      if (!mounted) return;
      _showMessage(l10n.rideRequestFailed);
    } finally {
      if (mounted) setState(() => _requestingTaxi = false);
    }
  }

  void _showMessage(String message) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  }
}

class _ModeSwitcher extends StatelessWidget {
  const _ModeSwitcher({required this.mode, required this.onChanged});

  final AppMode mode;
  final ValueChanged<AppMode> onChanged;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return SegmentedButton<AppMode>(
      segments: [
        ButtonSegment(
          value: AppMode.passenger,
          icon: const Icon(Icons.person_outline),
          label: Text(l10n.passenger),
        ),
        ButtonSegment(
          value: AppMode.driver,
          icon: const Icon(Icons.drive_eta_outlined),
          label: Text(l10n.driver),
        ),
      ],
      selected: {mode},
      onSelectionChanged: (selection) => onChanged(selection.first),
      showSelectedIcon: false,
    );
  }
}

class _DriverStatusCard extends StatelessWidget {
  const _DriverStatusCard({
    required this.online,
    required this.loadingVehicles,
    required this.vehicles,
    required this.selectedVehicleId,
    required this.onVehicleChanged,
    required this.onChanged,
  });

  final bool online;
  final bool loadingVehicles;
  final List<Map<String, dynamic>> vehicles;
  final String? selectedVehicleId;
  final ValueChanged<String?> onVehicleChanged;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(
                  online ? Icons.radio_button_checked : Icons.radio_button_unchecked,
                  color: online ? Colors.green : Colors.grey,
                  size: 30,
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        online ? l10n.online : l10n.offline,
                        style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17),
                      ),
                      const SizedBox(height: 3),
                      Text(l10n.readyForTrips),
                    ],
                  ),
                ),
                Switch(value: online, onChanged: loadingVehicles ? null : onChanged),
              ],
            ),
            if (loadingVehicles) ...[
              const SizedBox(height: 12),
              const LinearProgressIndicator(),
            ],
            if (vehicles.isNotEmpty) ...[
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: selectedVehicleId,
                isExpanded: true,
                decoration: InputDecoration(
                  labelText: l10n.vehicleSelection,
                  border: const OutlineInputBorder(),
                ),
                items: vehicles.map((vehicle) {
                  final id = vehicle['vehicleId']?.toString() ?? '';
                  final plate = vehicle['plateNumber']?.toString() ?? '';
                  final make = vehicle['make']?.toString() ?? '';
                  final model = vehicle['model']?.toString() ?? '';
                  return DropdownMenuItem<String>(
                    value: id,
                    child: Text('$plate • $make $model'),
                  );
                }).toList(growable: false),
                onChanged: online || loadingVehicles ? null : onVehicleChanged,
              ),
            ] else if (!loadingVehicles) ...[
              const SizedBox(height: 12),
              Text(l10n.vehicleApprovalRequired),
            ],
          ],
        ),
      ),
    );
  }
}

class _DriverOffersSection extends StatelessWidget {
  const _DriverOffersSection({
    required this.offers,
    required this.loading,
    required this.accepting,
    required this.online,
    required this.onRefresh,
    required this.onAccept,
  });

  final List<Map<String, dynamic>> offers;
  final bool loading;
  final bool accepting;
  final bool online;
  final VoidCallback onRefresh;
  final ValueChanged<String> onAccept;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    l10n.incomingTrips,
                    style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17),
                  ),
                ),
                IconButton(
                  tooltip: l10n.refreshOffers,
                  onPressed: loading || !online ? null : onRefresh,
                  icon: const Icon(Icons.refresh),
                ),
              ],
            ),
            if (!online)
              Text(l10n.goOnlineForOffers)
            else if (loading && offers.isEmpty)
              const Center(child: CircularProgressIndicator())
            else if (offers.isEmpty)
              Text(l10n.noRideOffers)
            else
              ...offers.map((offer) {
                final rideId = offer['rideId']?.toString() ?? '';
                final distance = (offer['distanceMeters'] as num?)?.round();
                return Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF7F8FA),
                      borderRadius: BorderRadius.circular(14),
                    ),
                    child: Row(
                      children: [
                        const Icon(Icons.local_taxi_outlined, color: Color(0xFF142B45)),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                l10n.rideOfferTitle,
                                style: const TextStyle(fontWeight: FontWeight.w700),
                              ),
                              const SizedBox(height: 3),
                              Text('${l10n.pickupDistance}: ${distance ?? '—'} m'),
                            ],
                          ),
                        ),
                        FilledButton(
                          onPressed: accepting || rideId.isEmpty ? null : () => onAccept(rideId),
                          child: Text(l10n.acceptRide),
                        ),
                      ],
                    ),
                  ),
                );
              }),
          ],
        ),
      ),
    );
  }
}

class _DriverActiveRideCard extends StatelessWidget {
  const _DriverActiveRideCard({
    required this.status,
    required this.onArrived,
    required this.onStart,
    required this.onChat,
  });

  final String status;
  final VoidCallback onArrived;
  final VoidCallback onStart;
  final VoidCallback onChat;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final title = switch (status) {
      'accepted' => l10n.rideAcceptedStatus,
      'driver_arrived' => l10n.driverArrivedStatus,
      'in_progress' => l10n.rideInProgressStatus,
      _ => l10n.activeRideTitle,
    };
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17)),
            const SizedBox(height: 12),
            if (status == 'accepted')
              FilledButton(onPressed: onArrived, child: Text(l10n.markDriverArrived))
            else if (status == 'driver_arrived')
              FilledButton(onPressed: onStart, child: Text(l10n.startRide))
            else if (status == 'in_progress')
              Text(l10n.meterCompletionPending),
            const SizedBox(height: 10),
            OutlinedButton.icon(
              onPressed: onChat,
              icon: const Icon(Icons.chat_bubble_outline),
              label: Text(l10n.rideChat),
            ),
          ],
        ),
      ),
    );
  }
}

int? _safeMinorAmount(Object? raw) {
  final amount = raw is int ? raw : raw is String ? int.tryParse(raw) : null;
  return amount != null && amount >= 0 && amount <= 9007199254740991 ? amount : null;
}

String formatTryMinor(int amountMinor) {
  final lira = amountMinor ~/ 100;
  final kurus = (amountMinor % 100).toString().padLeft(2, '0');
  return '$lira,$kurus ₺';
}

class PassengerServiceFeeBreakdown {
  const PassengerServiceFeeBreakdown({
    required this.baseMinor,
    required this.vatMinor,
    required this.totalMinor,
  });

  final int baseMinor;
  final int vatMinor;
  final int totalMinor;

  static PassengerServiceFeeBreakdown? fromJson(Object? raw) {
    if (raw is! Map<String, dynamic> || raw['currency'] != 'TRY') return null;
    final base = _safeMinorAmount(raw['baseMinor']);
    final vat = _safeMinorAmount(raw['vatMinor']);
    final total = _safeMinorAmount(raw['totalMinor']);
    if (base == null || vat == null || total == null || base + vat != total || total == 0) {
      return null;
    }
    return PassengerServiceFeeBreakdown(
      baseMinor: base,
      vatMinor: vat,
      totalMinor: total,
    );
  }
}

class _PassengerRideStatusCard extends StatelessWidget {
  const _PassengerRideStatusCard({
    required this.status,
    required this.onRefresh,
    required this.onCancel,
    required this.onChat,
    this.meterFareMinor,
    this.serviceFee,
  });

  final String status;
  final int? meterFareMinor;
  final PassengerServiceFeeBreakdown? serviceFee;
  final VoidCallback onRefresh;
  final VoidCallback onCancel;
  final VoidCallback onChat;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final title = switch (status) {
      'requested' => l10n.rideRequestedStatus,
      'accepted' => l10n.rideAcceptedStatus,
      'driver_arrived' => l10n.driverArrivedStatus,
      'in_progress' => l10n.rideInProgressStatus,
      'completed' => l10n.rideCompletedStatus,
      'cancelled' => l10n.rideCancelledStatus,
      _ => l10n.activeRideTitle,
    };
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17)),
            const SizedBox(height: 8),
            Text(l10n.rideStatusFromServer),
            if (status == 'completed' && meterFareMinor != null) ...[
              const SizedBox(height: 12),
              Text('${l10n.meterFare}: ${formatTryMinor(meterFareMinor!)}'),
            ],
            if (status == 'completed' && serviceFee != null) ...[
              const SizedBox(height: 8),
              Text('${l10n.passengerServiceFee}: ${formatTryMinor(serviceFee!.baseMinor)}'),
              Text('${l10n.serviceFeeVat}: ${formatTryMinor(serviceFee!.vatMinor)}'),
              Text(
                '${l10n.serviceFeeTotal}: ${formatTryMinor(serviceFee!.totalMinor)}',
                style: const TextStyle(fontWeight: FontWeight.w800),
              ),
            ],
            const SizedBox(height: 12),
            Row(
              children: [
                TextButton.icon(
                  onPressed: onRefresh,
                  icon: const Icon(Icons.refresh),
                  label: Text(l10n.refreshOffers),
                ),
                const Spacer(),
                if (status == 'requested')
                  TextButton(
                    onPressed: onCancel,
                    child: Text(l10n.cancelRideRequest),
                  ),
                if (status == 'accepted' || status == 'driver_arrived' || status == 'in_progress')
                  TextButton.icon(
                    onPressed: onChat,
                    icon: const Icon(Icons.chat_bubble_outline),
                    label: Text(l10n.rideChat),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _MapPlaceholder extends StatefulWidget {
  const _MapPlaceholder({this.driverPosition});

  final DevicePosition? driverPosition;

  @override
  State<_MapPlaceholder> createState() => _MapPlaceholderState();
}

class _MapPlaceholderState extends State<_MapPlaceholder> {
  final LocationService _locationService = LocationService(GeolocatorGateway());
  DevicePosition? _position;
  bool _loading = false;
  String? _error;

  @override
  void didUpdateWidget(covariant _MapPlaceholder oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.driverPosition != widget.driverPosition) {
      _position = widget.driverPosition;
    }
  }

  Future<void> _locate() async {
    final l10n = AppLocalizations.of(context)!;
    final accepted = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(l10n.findMyLocation),
        content: Text(l10n.locationDisclosure),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: Text(l10n.cancel),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: Text(l10n.continueAction),
          ),
        ],
      ),
    );
    if (accepted != true || !mounted) return;

    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final position = await _locationService.getCurrentPosition();
      if (!mounted) return;
      setState(() => _position = position);
    } on LocationServiceException catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error.message.contains('disabled')
            ? l10n.locationServiceDisabled
            : l10n.locationPermissionDenied;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _error = l10n.locationError);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return Container(
      constraints: const BoxConstraints(minHeight: 230),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: const Color(0xFFE9EEF2),
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: const Color(0xFFDCE3E9)),
      ),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          const Icon(Icons.map_outlined, size: 52, color: Color(0xFF8293A2)),
          if (_position != null) ...[
            const SizedBox(height: 12),
            ConfiguredMapPreview(
              center: LatLng(_position!.latitude, _position!.longitude),
            ),
          ],
          const SizedBox(height: 10),
          Text(
            l10n.mapPending,
            textAlign: TextAlign.center,
            style: const TextStyle(fontWeight: FontWeight.w600),
          ),
          if (_position != null) ...[
            const SizedBox(height: 8),
            Text(
              '${l10n.currentLocation}: ${_position!.latitude.toStringAsFixed(5)}, ${_position!.longitude.toStringAsFixed(5)}',
              textAlign: TextAlign.center,
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
          ],
          if (_error != null) ...[
            const SizedBox(height: 8),
            Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.red)),
          ],
          const SizedBox(height: 12),
          FilledButton.icon(
            onPressed: _loading ? null : _locate,
            icon: _loading
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.my_location),
            label: Text(l10n.findMyLocation),
          ),
        ],
      ),
    );
  }
}

class _ActionCard extends StatelessWidget {
  const _ActionCard({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.action,
    required this.onTap,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final String action;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(17),
        child: Row(
          children: [
            Container(
              width: 46,
              height: 46,
              decoration: BoxDecoration(
                color: const Color(0xFFFFF4CC),
                borderRadius: BorderRadius.circular(14),
              ),
              child: Icon(icon, color: const Color(0xFF142B45)),
            ),
            const SizedBox(width: 13),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                  const SizedBox(height: 4),
                  Text(subtitle, style: const TextStyle(color: Colors.black54)),
                  const SizedBox(height: 9),
                  TextButton(onPressed: onTap, child: Text(action)),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
