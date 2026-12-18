import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import '../l10n/generated/app_localizations.dart';

class ConfiguredMapPreview extends StatelessWidget {
  const ConfiguredMapPreview({
    required this.center,
    this.height = 190,
    super.key,
  });

  final LatLng center;
  final double height;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    if (!_tileUrlTemplate.trim().startsWith('https://') ||
        _mapUserAgentPackage.trim().isEmpty ||
        _mapAttribution.trim().isEmpty) {
      return Container(
        height: height,
        width: double.infinity,
        alignment: Alignment.center,
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: Theme.of(context).colorScheme.surfaceContainerHighest,
          borderRadius: BorderRadius.circular(16),
        ),
        child: Text(l10n.mapProviderNotConfigured, textAlign: TextAlign.center),
      );
    }
    return SizedBox(
      height: height,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(16),
        child: FlutterMap(
          options: MapOptions(initialCenter: center, initialZoom: 15),
          children: [
            TileLayer(
              urlTemplate: _tileUrlTemplate,
              userAgentPackageName: _mapUserAgentPackage,
            ),
            MarkerLayer(
              markers: [
                Marker(
                  point: center,
                  width: 42,
                  height: 42,
                  child: const Icon(Icons.my_location, color: Colors.blue, size: 34),
                ),
              ],
            ),
            const RichAttributionWidget(
              attributions: [TextSourceAttribution(_mapAttribution)],
            ),
          ],
        ),
      ),
    );
  }
}

class DestinationSelection {
  const DestinationSelection({this.destination});

  final LatLng? destination;
}

const _tileUrlTemplate = String.fromEnvironment('MAP_TILE_URL_TEMPLATE');
const _mapUserAgentPackage = String.fromEnvironment('MAP_USER_AGENT_PACKAGE');
const _mapAttribution = String.fromEnvironment('MAP_ATTRIBUTION');

Future<DestinationSelection?> showDestinationPicker({
  required BuildContext context,
  required double pickupLatitude,
  required double pickupLongitude,
}) {
  return showDialog<DestinationSelection>(
    context: context,
    builder: (_) => DestinationPickerDialog(
      pickup: LatLng(pickupLatitude, pickupLongitude),
    ),
  );
}

class DestinationPickerDialog extends StatefulWidget {
  const DestinationPickerDialog({required this.pickup, super.key});

  final LatLng pickup;

  @override
  State<DestinationPickerDialog> createState() => _DestinationPickerDialogState();
}

class _DestinationPickerDialogState extends State<DestinationPickerDialog> {
  LatLng? _destination;

  bool get _hasConfiguredTiles => _tileUrlTemplate.trim().startsWith('https://') &&
      _mapUserAgentPackage.trim().isNotEmpty &&
      _mapAttribution.trim().isNotEmpty;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final l10n = AppLocalizations.of(context)!;
    return AlertDialog(
      title: Text(l10n.chooseDestination),
      content: SizedBox(
        width: 560,
        height: 360,
        child: Column(
          children: [
            Expanded(
              child: _hasConfiguredTiles
                  ? ClipRRect(
                      borderRadius: BorderRadius.circular(14),
                      child: FlutterMap(
                        options: MapOptions(
                          initialCenter: widget.pickup,
                          initialZoom: 14,
                          onTap: (_, point) => setState(() => _destination = point),
                        ),
                        children: [
                          TileLayer(
                            urlTemplate: _tileUrlTemplate,
                            userAgentPackageName: _mapUserAgentPackage,
                          ),
                          MarkerLayer(
                            markers: [
                              Marker(
                                point: widget.pickup,
                                width: 42,
                                height: 42,
                                child: const Icon(
                                  Icons.my_location,
                                  color: Colors.blue,
                                  size: 34,
                                ),
                              ),
                              if (_destination != null)
                                Marker(
                                  point: _destination!,
                                  width: 48,
                                  height: 48,
                                  child: Icon(
                                    Icons.location_pin,
                                    color: colors.error,
                                    size: 44,
                                  ),
                                ),
                            ],
                          ),
                          const RichAttributionWidget(
                            attributions: [
                              TextSourceAttribution(_mapAttribution),
                            ],
                          ),
                        ],
                      ),
                    )
                  : Container(
                      width: double.infinity,
                      decoration: BoxDecoration(
                        color: colors.surfaceContainerHighest,
                        borderRadius: BorderRadius.circular(14),
                      ),
                      padding: const EdgeInsets.all(18),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          const Icon(Icons.map_outlined, size: 42),
                          const SizedBox(height: 12),
                          Text(
                            l10n.mapProviderNotConfigured,
                            textAlign: TextAlign.center,
                          ),
                        ],
                      ),
                    ),
            ),
            const SizedBox(height: 12),
            Text(
              _destination == null
                  ? l10n.tapMapToChooseDestination
                  : '${l10n.destination}: ${_destination!.latitude.toStringAsFixed(5)}, ${_destination!.longitude.toStringAsFixed(5)}',
              textAlign: TextAlign.center,
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: Text(l10n.cancel),
        ),
        TextButton(
          onPressed: () => Navigator.of(context).pop(
            const DestinationSelection(),
          ),
          child: Text(l10n.continueWithoutDestination),
        ),
        FilledButton(
          onPressed: _destination == null
              ? null
              : () => Navigator.of(context).pop(
                    DestinationSelection(destination: _destination),
                  ),
          child: Text(l10n.confirmDestination),
        ),
      ],
    );
  }
}
