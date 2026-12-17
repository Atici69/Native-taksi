import 'package:flutter/material.dart';
import 'l10n/generated/app_localizations.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const TagTaksiApp());
}

enum AppMode { passenger, driver }

class TagTaksiApp extends StatefulWidget {
  const TagTaksiApp({super.key});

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
      home: ModeHomePage(onLocaleChanged: _changeLocale),
    );
  }
}

class ModeHomePage extends StatefulWidget {
  const ModeHomePage({required this.onLocaleChanged, super.key});

  final ValueChanged<Locale> onLocaleChanged;

  @override
  State<ModeHomePage> createState() => _ModeHomePageState();
}

class _ModeHomePageState extends State<ModeHomePage> {
  AppMode _mode = AppMode.passenger;
  bool _driverOnline = false;

  bool get _isDriver => _mode == AppMode.driver;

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
              onChanged: (mode) => setState(() => _mode = mode),
            ),
            const SizedBox(height: 18),
            if (_isDriver) ...[
              _DriverStatusCard(
                online: _driverOnline,
                onChanged: (value) => setState(() => _driverOnline = value),
              ),
              const SizedBox(height: 16),
            ],
            const _MapPlaceholder(),
            const SizedBox(height: 16),
            if (_isDriver)
              _ActionCard(
                icon: Icons.local_taxi_outlined,
                title: l10n.incomingTrips,
                subtitle: l10n.incomingTripsSubtitle,
                action: l10n.viewRequests,
                onTap: () => _showMessage(l10n.dispatchPending),
              )
            else
              _ActionCard(
                icon: Icons.local_taxi,
                title: l10n.callTaxi,
                subtitle: l10n.callTaxiSubtitle,
                action: l10n.callTaxi,
                onTap: () => _showMessage(l10n.locationPending),
              ),
            const SizedBox(height: 12),
            _ActionCard(
              icon: Icons.history,
              title: l10n.myTrips,
              subtitle: l10n.myTripsSubtitle,
              action: l10n.view,
              onTap: () => _showMessage(l10n.historyPending),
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
          if (index != 0) _showMessage(l10n.sectionPending);
        },
      ),
    );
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
  const _DriverStatusCard({required this.online, required this.onChanged});

  final bool online;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Row(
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
            Switch(value: online, onChanged: onChanged),
          ],
        ),
      ),
    );
  }
}

class _MapPlaceholder extends StatelessWidget {
  const _MapPlaceholder();

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return Container(
      height: 230,
      decoration: BoxDecoration(
        color: const Color(0xFFE9EEF2),
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: const Color(0xFFDCE3E9)),
      ),
      child: Stack(
        children: [
          const Center(
            child: Icon(Icons.map_outlined, size: 58, color: Color(0xFF8293A2)),
          ),
          Positioned(
            left: 14,
            right: 14,
            bottom: 14,
            child: Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: Colors.white.withValues(alpha: 0.94),
                borderRadius: BorderRadius.circular(14),
              ),
              child: Row(
                children: [
                  const Icon(Icons.location_searching, color: Color(0xFF142B45)),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      l10n.mapPending,
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                  ),
                ],
              ),
            ),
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
