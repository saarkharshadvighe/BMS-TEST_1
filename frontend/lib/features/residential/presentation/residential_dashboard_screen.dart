import 'package:flutter/material.dart';
import 'package:saark_bms_frontend/features/residential/resident_app/resident_shell.dart';
export 'package:saark_bms_frontend/features/residential/resident_app/resident_shell.dart' show residentBrandName;

/// Entry point of the resident app, opened by AppShell for the `residential`
/// workspace (approved residents only). Water levels come from the backend's
/// resident-only GET /residential/my-tanks; nothing is simulated.
class ResidentialDashboardScreen extends StatelessWidget {
  const ResidentialDashboardScreen({super.key});

  @override
  Widget build(BuildContext context) => const ResidentShell();
}
