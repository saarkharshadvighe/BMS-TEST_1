import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import 'super_admin_shell.dart';
import 'society_head_shell.dart';
import 'distributor_shell.dart';
import '../screens/residential_dashboard_screen.dart';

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
    'society_head' when role == 'society_admin' &&
        matchingAssignment.first['societyId'] != null => const SocietyHeadShell(),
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
