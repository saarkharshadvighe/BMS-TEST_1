import 'package:flutter/widgets.dart';
import 'package:provider/provider.dart';

import 'water_data_source.dart';

/// THE ONE PLACE the resident app chooses its water data source.
///
/// Today: demo readings (the device/IoT integration is not ready).
/// Device team: replace the body with your `ApiWaterDataSource(...)`.
WaterDataSource selectWaterDataSource() => _sessionSource ??= DemoWaterDataSource();

/// One source instance for the whole app session, so every resident screen
/// (Home, Water, Report) shows the same snapshot even if the shell is rebuilt.
WaterDataSource? _sessionSource;

/// Provides the selected [WaterDataSource] to the resident screens unless an
/// ancestor (e.g. a widget test) already provides one.
class WaterSourceScope extends StatelessWidget {
  const WaterSourceScope({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final existing = Provider.of<WaterDataSource?>(context, listen: false);
    if (existing != null) return child;
    return Provider<WaterDataSource?>(
      create: (_) => selectWaterDataSource(),
      child: child,
    );
  }
}
