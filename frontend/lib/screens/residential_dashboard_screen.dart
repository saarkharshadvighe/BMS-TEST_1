import 'package:flutter/material.dart';

import '../resident/resident_shell.dart';
import '../resident/water/water_source_provider.dart';

export '../resident/resident_shell.dart' show residentBrandName;

/// Entry point of the resident (SAARK Living) app, opened by AppShell for the
/// `residential` workspace. The water data source is chosen in
/// `resident/water/water_source_provider.dart`.
class ResidentialDashboardScreen extends StatelessWidget {
  const ResidentialDashboardScreen({super.key});

  @override
  Widget build(BuildContext context) => const WaterSourceScope(child: ResidentShell());
}
