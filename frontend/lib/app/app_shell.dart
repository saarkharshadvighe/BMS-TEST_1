import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/features/platform/presentation/widgets/super_admin_shell.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_workspace_shell.dart';
import 'package:saark_bms_frontend/features/distribution/presentation/widgets/distributor_shell.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/builder_shell.dart';
import 'package:saark_bms_frontend/features/residential/presentation/residential_dashboard_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/organisation_shell.dart';
import 'package:saark_bms_frontend/features/auth/presentation/force_password_change_screen.dart';

Widget? buildAuthorizedWorkspaceShell({
  required String? portal,
  required Object? assignmentId,
  required List<dynamic> assignments,
}) {
  if (assignmentId == null) return null;
  final matchingAssignment = assignments.whereType<Map>().where(
    (assignment) => assignment['id'] == assignmentId,
  );
  final role = matchingAssignment.isEmpty
      ? null
      : matchingAssignment.first['role']?.toString();

  return switch (portal) {
    'platform_admin' when role == 'super_admin' => const SuperAdminShell(),
    'distributor' when role == 'distributor_admin' => const DistributorShell(),
    'builder' when (role == 'builder_admin' || role == 'subbuilder_admin') &&
        matchingAssignment.first['builderId']?.toString().isNotEmpty == true =>
      BuilderShell(
        builderId: matchingAssignment.first['builderId'].toString(),
        isSubBuilder: role == 'subbuilder_admin',
        standalone: true,
      ),
    'organisation' when role == 'organisation_admin' && matchingAssignment.first['organisationId'] != null => const OrganisationShell(),
    'society_head' when role == 'society_admin' &&
        matchingAssignment.first['societyId']?.toString().isNotEmpty == true =>
      SocietyWorkspaceShell(societyId: matchingAssignment.first['societyId'].toString(), standalone: true),
    'residential' when role == 'viewer' &&
        matchingAssignment.first['societyId'] != null &&
        matchingAssignment.first['flatId'] != null =>
      const ResidentialDashboardScreen(),
    _ => null,
  };
}

class AppShell extends StatefulWidget {
  const AppShell({super.key});

  @override
  State<AppShell> createState() => _AppShellState();
}

class _AppShellState extends State<AppShell> {
  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final branding = context.watch<BrandingProvider>();
    // A temporary password must be replaced before any workspace loads.
    if (auth.isAuthenticated && auth.mustChangePassword) {
      return const ForcePasswordChangeScreen();
    }
    if (auth.isAuthenticated && !branding.ready) {
      if (!branding.hasError) return const Scaffold(body: Center(child: CircularProgressIndicator()));
      return Scaffold(body: Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Text('Workspace branding is unavailable.'),
        TextButton(onPressed: branding.refresh, child: const Text('Retry')),
        TextButton(onPressed: auth.logout, child: const Text('Sign out')),
      ])));
    }
    final workspace = auth.workspace;
    final portal = auth.activePortal;
    final workspaceShell = buildAuthorizedWorkspaceShell(
      portal: portal,
      assignmentId: workspace?['assignmentId'],
      assignments: auth.assignments,
    );
    if (workspaceShell != null) return workspaceShell;

    if (!auth.isAuthenticated) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    // Never infer a dashboard from role order when the verified workspace is
    // absent or stale. The caller can sign out and select an authorised portal.
    return Scaffold(
      body: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text('Your selected workspace is no longer available.'),
            const SizedBox(height: 12),
            FilledButton(onPressed: auth.logout, child: const Text('Sign out')),
          ],
        ),
      ),
    );
  }
}
