import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../l10n/generated/app_localizations.dart';

class NotificationCenterSheet extends StatefulWidget {
  const NotificationCenterSheet({
    required this.loadNotifications,
    required this.markRead,
    required this.onChanged,
    super.key,
  });

  final Future<List<Map<String, dynamic>>> Function() loadNotifications;
  final Future<void> Function(String notificationId) markRead;
  final VoidCallback onChanged;

  @override
  State<NotificationCenterSheet> createState() => _NotificationCenterSheetState();
}

class _NotificationCenterSheetState extends State<NotificationCenterSheet> {
  List<Map<String, dynamic>> _notifications = [];
  bool _loading = true;
  String? _error;
  final Set<String> _markingRead = {};

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final notifications = await widget.loadNotifications();
      if (!mounted) return;
      setState(() {
        _notifications = notifications;
        _error = null;
        _loading = false;
      });
      widget.onChanged();
    } catch (_) {
      if (mounted) {
        setState(() {
          _error = AppLocalizations.of(context)!.notificationsLoadFailed;
          _loading = false;
        });
      }
    }
  }

  Future<void> _markAsRead(String id) async {
    if (_markingRead.contains(id)) return;
    setState(() => _markingRead.add(id));
    try {
      await widget.markRead(id);
      if (!mounted) return;
      setState(() {
        final index = _notifications.indexWhere((item) => item['id'] == id);
        if (index >= 0) {
          _notifications[index] = {
            ..._notifications[index],
            'readAt': DateTime.now().toUtc().toIso8601String(),
          };
        }
      });
      widget.onChanged();
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(AppLocalizations.of(context)!.notificationReadFailed)),
        );
      }
    } finally {
      if (mounted) setState(() => _markingRead.remove(id));
    }
  }

  String _title(String templateKey, AppLocalizations l10n) {
    if (templateKey == 'ride.request.new') return l10n.newRideRequestNotification;
    return templateKey.replaceAll('.', ' ');
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final locale = Localizations.localeOf(context).toString();
    final height = MediaQuery.sizeOf(context).height * 0.78;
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
                      l10n.notificationCenter,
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
                  : _error != null && _notifications.isEmpty
                      ? Center(child: Text(_error!, textAlign: TextAlign.center))
                      : _notifications.isEmpty
                          ? Center(child: Text(l10n.noNotifications))
                          : RefreshIndicator(
                              onRefresh: _load,
                              child: ListView.separated(
                                padding: const EdgeInsets.symmetric(vertical: 8),
                                itemCount: _notifications.length,
                                separatorBuilder: (_, __) => const Divider(height: 1),
                                itemBuilder: (context, index) {
                                  final notification = _notifications[index];
                                  final id = notification['id']?.toString() ?? '';
                                  final templateKey = notification['templateKey']?.toString() ?? 'notification';
                                  final isUnread = notification['readAt'] == null;
                                  final createdAt = DateTime.tryParse(
                                    notification['createdAt']?.toString() ?? '',
                                  );
                                  return ListTile(
                                    leading: Icon(
                                      isUnread ? Icons.notifications_active_outlined : Icons.notifications_none,
                                      color: isUnread
                                          ? Theme.of(context).colorScheme.primary
                                          : Theme.of(context).disabledColor,
                                    ),
                                    title: Text(
                                      _title(templateKey, l10n),
                                      style: TextStyle(
                                        fontWeight: isUnread ? FontWeight.w800 : FontWeight.w500,
                                      ),
                                    ),
                                    subtitle: createdAt == null
                                        ? null
                                        : Text(DateFormat.yMd(locale).add_Hm().format(createdAt.toLocal())),
                                    trailing: isUnread
                                        ? _markingRead.contains(id)
                                            ? const SizedBox(
                                                width: 18,
                                                height: 18,
                                                child: CircularProgressIndicator(strokeWidth: 2),
                                              )
                                            : TextButton(
                                                onPressed: id.isEmpty ? null : () => _markAsRead(id),
                                                child: Text(l10n.markNotificationRead),
                                              )
                                        : Icon(Icons.check, color: Theme.of(context).disabledColor),
                                    onTap: isUnread && id.isNotEmpty ? () => _markAsRead(id) : null,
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
