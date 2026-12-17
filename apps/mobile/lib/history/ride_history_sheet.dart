import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../l10n/generated/app_localizations.dart';

class RideHistorySheet extends StatefulWidget {
  const RideHistorySheet({required this.loadRides, super.key});

  final Future<List<Map<String, dynamic>>> Function() loadRides;

  @override
  State<RideHistorySheet> createState() => _RideHistorySheetState();
}

class _RideHistorySheetState extends State<RideHistorySheet> {
  List<Map<String, dynamic>> _rides = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final rides = await widget.loadRides();
      if (!mounted) return;
      setState(() {
        _rides = rides;
        _loading = false;
        _error = null;
      });
    } catch (_) {
      if (mounted) {
        setState(() {
          _loading = false;
          _error = AppLocalizations.of(context)!.rideHistoryLoadFailed;
        });
      }
    }
  }

  int? _minor(Object? raw) {
    final value = raw is int ? raw : raw is String ? int.tryParse(raw) : null;
    return value != null && value >= 0 && value <= 9007199254740991 ? value : null;
  }

  String _money(int minor, String locale) {
    final lira = minor ~/ 100;
    final kurus = (minor % 100).toString().padLeft(2, '0');
    final format = NumberFormat.decimalPattern(locale);
    return '${format.format(lira)}${format.symbols.DECIMAL_SEP}$kurus ₺';
  }

  String _statusTitle(String status, AppLocalizations l10n) => switch (status) {
    'requested' => l10n.rideRequestedStatus,
    'accepted' => l10n.rideAcceptedStatus,
    'driver_arrived' => l10n.driverArrivedStatus,
    'in_progress' => l10n.rideInProgressStatus,
    'completed' => l10n.rideCompletedStatus,
    'cancelled' => l10n.rideCancelledStatus,
    _ => status.replaceAll('_', ' '),
  };

  String _coordinates(Object? raw) {
    if (raw is! Map<String, dynamic>) return '—';
    final latitude = raw['latitude'];
    final longitude = raw['longitude'];
    if (latitude is! num || longitude is! num ||
        !latitude.isFinite || !longitude.isFinite) {
      return '—';
    }
    return '${latitude.toStringAsFixed(5)}, ${longitude.toStringAsFixed(5)}';
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final locale = Localizations.localeOf(context).toString();
    final height = MediaQuery.sizeOf(context).height * 0.82;
    return SafeArea(
      child: SizedBox(
        height: height,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 10, 10, 8),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      l10n.myTrips,
                      style: Theme.of(context).textTheme.titleLarge?.copyWith(
                            fontWeight: FontWeight.w800,
                          ),
                    ),
                  ),
                  IconButton(
                    tooltip: l10n.refreshOffers,
                    onPressed: _loading ? null : _load,
                    icon: const Icon(Icons.refresh),
                  ),
                  IconButton(
                    tooltip: l10n.close,
                    onPressed: () => Navigator.of(context).pop(),
                    icon: const Icon(Icons.close),
                  ),
                ],
              ),
            ),
            const Divider(height: 1),
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : _error != null && _rides.isEmpty
                      ? Center(child: Text(_error!, textAlign: TextAlign.center))
                      : _rides.isEmpty
                          ? Center(child: Text(l10n.noRideHistory))
                          : RefreshIndicator(
                              onRefresh: _load,
                              child: ListView.builder(
                                padding: const EdgeInsets.all(12),
                                itemCount: _rides.length,
                                itemBuilder: (context, index) {
                                  final ride = _rides[index];
                                  final status = ride['status']?.toString() ?? 'unknown';
                                  final requestedAt = DateTime.tryParse(
                                    ride['requestedAt']?.toString() ?? '',
                                  );
                                  final meterFare = _minor(ride['meterFareMinor']);
                                  final fee = ride['passengerServiceFee'];
                                  final feeMap = fee is Map<String, dynamic> ? fee : null;
                                  final feeBase = feeMap == null ? null : _minor(feeMap['baseMinor']);
                                  final feeVat = feeMap == null ? null : _minor(feeMap['vatMinor']);
                                  final feeTotal = feeMap == null ? null : _minor(feeMap['totalMinor']);
                                  return Card(
                                    margin: const EdgeInsets.only(bottom: 10),
                                    child: ExpansionTile(
                                      title: Text(
                                        _statusTitle(status, l10n),
                                        style: const TextStyle(fontWeight: FontWeight.w700),
                                      ),
                                      subtitle: requestedAt == null
                                          ? Text(ride['rideId']?.toString() ?? '')
                                          : Text(DateFormat.yMd(locale).add_Hm().format(requestedAt.toLocal())),
                                      childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                                      children: [
                                        _HistoryLine(label: l10n.pickupLocation, value: _coordinates(ride['pickup'])),
                                        _HistoryLine(label: l10n.destination, value: _coordinates(ride['destination'])),
                                        if (meterFare != null)
                                          _HistoryLine(label: l10n.meterFare, value: _money(meterFare, locale)),
                                        if (feeBase != null && feeVat != null && feeTotal != null) ...[
                                          _HistoryLine(label: l10n.passengerServiceFee, value: _money(feeBase, locale)),
                                          _HistoryLine(label: l10n.serviceFeeVat, value: _money(feeVat, locale)),
                                          _HistoryLine(label: l10n.serviceFeeTotal, value: _money(feeTotal, locale)),
                                        ],
                                      ],
                                    ),
                                  );
                                },
                              ),
                            ),
            ),
          ],
        ),
      ),
    );
  }
}

class _HistoryLine extends StatelessWidget {
  const _HistoryLine({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(child: Text(label)),
          const SizedBox(width: 12),
          Flexible(
            child: Text(value, textAlign: TextAlign.end),
          ),
        ],
      ),
    );
  }
}
