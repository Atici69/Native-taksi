// The Flutter SDK currently deprecates this umbrella import while its
// replacement package is still evolving. Keep the stable SDK API for now.
// ignore_for_file: deprecated_member_use

import 'package:flutter/material.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const TagTaksiApp());
}

enum AppMode { passenger, driver }

class TagTaksiApp extends StatelessWidget {
  const TagTaksiApp({super.key});

  @override
  Widget build(BuildContext context) {
    const navy = Color(0xFF142B45);
    const yellow = Color(0xFFFFC928);
    return MaterialApp(
      title: 'TAG Taksi',
      debugShowCheckedModeBanner: false,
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
      home: const ModeHomePage(),
    );
  }
}

class ModeHomePage extends StatefulWidget {
  const ModeHomePage({super.key});

  @override
  State<ModeHomePage> createState() => _ModeHomePageState();
}

class _ModeHomePageState extends State<ModeHomePage> {
  AppMode _mode = AppMode.passenger;
  bool _driverOnline = false;

  bool get _isDriver => _mode == AppMode.driver;

  @override
  Widget build(BuildContext context) {
    final title = _isDriver ? 'Sürücü modu' : 'Yolcu modu';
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
            const Text(
              'TAG TAKSİ',
              style: TextStyle(fontWeight: FontWeight.w900, letterSpacing: 1),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Profil',
            onPressed: () => _showMessage('Profil ve hesap ayarları sonraki aşamada.'),
            icon: const Icon(Icons.account_circle_outlined),
          ),
          const SizedBox(width: 8),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 28),
          children: [
            Text(title, style: Theme.of(context).textTheme.headlineMedium?.copyWith(
              fontWeight: FontWeight.w800,
              color: const Color(0xFF142B45),
            )),
            const SizedBox(height: 6),
            Text(
              _isDriver
                  ? 'Sürüş durumunu yönet ve gelen yolculukları takip et.'
                  : 'Konumunu belirle, taksini çağır veya yolculuklarını görüntüle.',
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
                title: 'Gelen yolculuklar',
                subtitle: 'Uygun yolculuk talepleri burada listelenecek.',
                action: 'Talepleri görüntüle',
                onTap: () => _showMessage('Yolculuk eşleştirme servisi henüz bağlanmadı.'),
              )
            else
              _ActionCard(
                icon: Icons.local_taxi,
                title: 'Taksi çağır',
                subtitle: 'Yakınındaki uygun ve onaylı taksilerle eşleş.',
                action: 'Taksi çağır',
                onTap: () => _showMessage('Konum ve canlı eşleştirme entegrasyonu sonraki aşamada.'),
              ),
            const SizedBox(height: 12),
            _ActionCard(
              icon: Icons.history,
              title: 'Yolculuklarım',
              subtitle: 'Geçmiş ve devam eden yolculuk kayıtların.',
              action: 'Görüntüle',
              onTap: () => _showMessage('Yolculuk geçmişi backend bağlantısıyla açılacak.'),
            ),
            const SizedBox(height: 12),
            _ActionCard(
              icon: Icons.account_balance_wallet_outlined,
              title: _isDriver ? 'TAG Cüzdanım' : 'Ödemelerim',
              subtitle: _isDriver
                  ? 'Bayi yüklemeleri ve kullanılabilir bakiye.'
                  : 'Yolculuk ödeme geçmişi ve makbuzlar.',
              action: 'Aç',
              onTap: () => _showMessage('Cüzdan ve ödeme modülü sonraki aşamada.'),
            ),
          ],
        ),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: 0,
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_outlined), label: 'Ana Sayfa'),
          NavigationDestination(icon: Icon(Icons.history), label: 'Yolculuklar'),
          NavigationDestination(icon: Icon(Icons.menu), label: 'Menü'),
        ],
        onDestinationSelected: (index) {
          if (index != 0) _showMessage('Bu bölüm geliştirme sırasına alındı.');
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
    return SegmentedButton<AppMode>(
      segments: const [
        ButtonSegment(
          value: AppMode.passenger,
          icon: Icon(Icons.person_outline),
          label: Text('Yolcu'),
        ),
        ButtonSegment(
          value: AppMode.driver,
          icon: Icon(Icons.drive_eta_outlined),
          label: Text('Sürücü'),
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
                  Text(online ? 'Çevrim içi' : 'Çevrim dışı',
                      style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17)),
                  const SizedBox(height: 3),
                  const Text('Yolculuk talebi almaya hazır ol.'),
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
              child: const Row(
                children: [
                  Icon(Icons.location_searching, color: Color(0xFF142B45)),
                  SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Canlı harita ve GPS bağlantısı entegrasyon aşamasında',
                      style: TextStyle(fontWeight: FontWeight.w600),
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
