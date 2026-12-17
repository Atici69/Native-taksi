import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';

class DestinationSelection {
  const DestinationSelection({this.destination});

  final LatLng? destination;
}

const _tileUrlTemplate = String.fromEnvironment('MAP_TILE_URL_TEMPLATE');
const _mapAttribution = String.fromEnvironment(
  'MAP_ATTRIBUTION',
  defaultValue: 'Map data © OpenStreetMap contributors',
);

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

  bool get _hasConfiguredTiles => _tileUrlTemplate.trim().isNotEmpty;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return AlertDialog(
      title: const Text('Choose destination'),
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
                            userAgentPackageName: 'com.tagtaksi.app',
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
                          RichAttributionWidget(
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
                      child: const Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(Icons.map_outlined, size: 42),
                          SizedBox(height: 12),
                          Text(
                            'Map provider is not configured. Set MAP_TILE_URL_TEMPLATE and MAP_ATTRIBUTION at build time.',
                            textAlign: TextAlign.center,
                          ),
                        ],
                      ),
                    ),
            ),
            const SizedBox(height: 12),
            Text(
              _destination == null
                  ? 'Tap the map to choose a destination, or continue without one.'
                  : 'Destination: ${_destination!.latitude.toStringAsFixed(5)}, ${_destination!.longitude.toStringAsFixed(5)}',
              textAlign: TextAlign.center,
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        TextButton(
          onPressed: () => Navigator.of(context).pop(
            const DestinationSelection(),
          ),
          child: const Text('Continue without destination'),
        ),
        FilledButton(
          onPressed: _destination == null
              ? null
              : () => Navigator.of(context).pop(
                    DestinationSelection(destination: _destination),
                  ),
          child: const Text('Confirm destination'),
        ),
      ],
    );
  }
}
