import 'package:flutter/material.dart';

import '../l10n/generated/app_localizations.dart';

typedef LoadPassengerFeeSettings = Future<Map<String, dynamic>> Function();
typedef SavePassengerFeeSettings = Future<Map<String, dynamic>> Function({
  required bool enabled,
  required int amountMinor,
  required int vatRateBps,
  required String reason,
});

class PassengerServiceFeeAdminSheet extends StatefulWidget {
  const PassengerServiceFeeAdminSheet({
    required this.loadSettings,
    required this.saveSettings,
    super.key,
  });

  final LoadPassengerFeeSettings loadSettings;
  final SavePassengerFeeSettings saveSettings;

  @override
  State<PassengerServiceFeeAdminSheet> createState() => _PassengerServiceFeeAdminSheetState();
}

class _PassengerServiceFeeAdminSheetState extends State<PassengerServiceFeeAdminSheet> {
  final TextEditingController _amountController = TextEditingController(text: '20,00');
  final TextEditingController _vatController = TextEditingController();
  final TextEditingController _reasonController = TextEditingController();

  bool _enabled = false;
  bool _loading = true;
  bool _saving = false;
  Map<String, dynamic> _preview = const {};
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _amountController.dispose();
    _vatController.dispose();
    _reasonController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final response = await widget.loadSettings();
      if (!mounted) return;
      final settings = response['settings'];
      final preview = response['preview'];
      if (settings is! Map<String, dynamic> || preview is! Map<String, dynamic>) {
        throw const FormatException('Invalid passenger fee settings response.');
      }
      final amount = _parseInteger(settings['amountMinor']);
      final vatRate = _parseInteger(settings['vatRateBps']);
      if (amount == null || vatRate == null) {
        throw const FormatException('Invalid passenger fee setting values.');
      }
      setState(() {
        _enabled = settings['enabled'] == true;
        _amountController.text = _formatTryMinor(amount);
        _vatController.text = _formatVatRate(vatRate);
        _preview = Map<String, dynamic>.from(preview);
        _loading = false;
      });
    } catch (_) {
      if (mounted) {
        setState(() {
          _loading = false;
          _error = AppLocalizations.of(context)!.adminFeeLoadFailed;
        });
      }
    }
  }

  Future<void> _save() async {
    final l10n = AppLocalizations.of(context)!;
    final amountMinor = _parseTryAmount(_amountController.text);
    final vatRateBps = _parseVatRate(_vatController.text);
    final reason = _reasonController.text.trim();

    if (amountMinor == null || amountMinor <= 0) {
      setState(() => _error = l10n.invalidAmount);
      return;
    }
    if (vatRateBps == null || vatRateBps < 0 || vatRateBps > 10000) {
      setState(() => _error = l10n.invalidVatRate);
      return;
    }
    if (_enabled && vatRateBps == 0) {
      setState(() => _error = l10n.serviceFeeVatRequired);
      return;
    }
    if (reason.isEmpty) {
      setState(() => _error = l10n.reasonRequired);
      return;
    }

    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final response = await widget.saveSettings(
        enabled: _enabled,
        amountMinor: amountMinor,
        vatRateBps: vatRateBps,
        reason: reason,
      );
      if (!mounted) return;
      final settings = response['settings'];
      final preview = response['preview'];
      if (settings is! Map<String, dynamic> || preview is! Map<String, dynamic>) {
        throw const FormatException('Invalid passenger fee update response.');
      }
      setState(() {
        _preview = Map<String, dynamic>.from(preview);
        _reasonController.clear();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.settingsSaved)),
      );
    } catch (_) {
      if (mounted) setState(() => _error = l10n.adminFeeSaveFailed);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  int? _parseInteger(Object? value) {
    if (value is int) return value;
    if (value is String) return int.tryParse(value);
    return null;
  }

  int? _parseTryAmount(String value) {
    final match = RegExp(r'^(\\d{1,9})(?:[,.](\\d{1,2}))?$').firstMatch(value.trim());
    if (match == null) return null;
    final lira = int.tryParse(match.group(1)!);
    final fraction = int.tryParse((match.group(2) ?? '').padRight(2, '0'));
    if (lira == null || fraction == null) return null;
    final amount = lira * 100 + fraction;
    return amount <= 9007199254740991 ? amount : null;
  }

  int? _parseVatRate(String value) {
    final match = RegExp(r'^(\\d{1,3})(?:[,.](\\d{1,2}))?$').firstMatch(value.trim());
    if (match == null) return null;
    final whole = int.tryParse(match.group(1)!);
    final fraction = int.tryParse((match.group(2) ?? '').padRight(2, '0'));
    if (whole == null || fraction == null) return null;
    return whole * 100 + fraction;
  }

  String _formatTryMinor(int amountMinor) {
    final lira = amountMinor ~/ 100;
    final kurus = (amountMinor % 100).toString().padLeft(2, '0');
    return '$lira,$kurus';
  }

  String _formatVatRate(int basisPoints) {
    final whole = basisPoints ~/ 100;
    final fraction = (basisPoints % 100).toString().padLeft(2, '0');
    return '$whole,$fraction';
  }

  String _previewAmount(Object? raw) {
    final amount = _parseInteger(raw);
    return amount == null ? '—' : '${_formatTryMinor(amount)} ₺';
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final bottomInset = MediaQuery.viewInsetsOf(context).bottom;
    final height = MediaQuery.sizeOf(context).height - bottomInset;
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.only(bottom: bottomInset),
        child: SizedBox(
          height: height * 0.88,
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : ListView(
                  padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            l10n.adminServiceFeeTitle,
                            style: Theme.of(context).textTheme.titleLarge?.copyWith(
                                  fontWeight: FontWeight.w800,
                                ),
                          ),
                        ),
                        IconButton(
                          tooltip: l10n.close,
                          onPressed: () => Navigator.of(context).pop(),
                          icon: const Icon(Icons.close),
                        ),
                      ],
                    ),
                    Text(l10n.adminServiceFeeDescription),
                    const SizedBox(height: 10),
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: Theme.of(context).colorScheme.secondaryContainer,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Text(l10n.feeCollectionNotConfigured),
                    ),
                    const SizedBox(height: 12),
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text(l10n.serviceFeeEnabled),
                      value: _enabled,
                      onChanged: _saving ? null : (value) => setState(() => _enabled = value),
                    ),
                    TextField(
                      controller: _amountController,
                      keyboardType: const TextInputType.numberWithOptions(decimal: true),
                      decoration: InputDecoration(
                        labelText: l10n.serviceFeeAmount,
                        suffixText: '₺',
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _vatController,
                      keyboardType: const TextInputType.numberWithOptions(decimal: true),
                      decoration: InputDecoration(
                        labelText: l10n.serviceFeeVatRate,
                        suffixText: '%',
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _reasonController,
                      maxLength: 200,
                      decoration: InputDecoration(labelText: l10n.changeReason),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      l10n.serviceFeePreview,
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 6),
                    Text('${l10n.serviceFeeBase}: ${_previewAmount(_preview['baseMinor'])}'),
                    Text('${l10n.serviceFeeVat}: ${_previewAmount(_preview['vatMinor'])}'),
                    Text(
                      '${l10n.serviceFeeTotal}: ${_previewAmount(_preview['totalMinor'])}',
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                    if (_error != null) ...[
                      const SizedBox(height: 8),
                      Text(
                        _error!,
                        style: TextStyle(color: Theme.of(context).colorScheme.error),
                      ),
                    ],
                    const SizedBox(height: 16),
                    FilledButton(
                      onPressed: _saving ? null : _save,
                      child: _saving
                          ? const SizedBox(
                              height: 18,
                              width: 18,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : Text(l10n.saveSettings),
                    ),
                  ],
                ),
        ),
      ),
    );
  }
}
