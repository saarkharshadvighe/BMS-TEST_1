import 'package:flutter_test/flutter_test.dart';
import 'package:saark_bms_frontend/app/app_shell.dart';
import 'package:saark_bms_frontend/features/platform/presentation/widgets/super_admin_shell.dart';
import 'package:saark_bms_frontend/features/distribution/presentation/widgets/distributor_shell.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_workspace_shell.dart';
import 'package:saark_bms_frontend/features/residential/presentation/residential_dashboard_screen.dart';

void main() {
  final assignments = [
    {'id': 'platform', 'role': 'super_admin'},
    {
      'id': 'distributor',
      'role': 'distributor_admin',
      'distributorId': 'dist-1',
    },
    {
      'id': 'society',
      'role': 'society_admin',
      'societyId': 'society-1',
    },
    {
      'id': 'residential',
      'role': 'viewer',
      'societyId': 'society-1',
      'flatId': 'flat-1',
    },
  ];

  test('selected authorised workspace determines the dashboard for a multi-role user', () {
    expect(
      buildAuthorizedWorkspaceShell(
        portal: 'platform_admin',
        assignmentId: 'platform',
        assignments: assignments,
      ),
      isA<SuperAdminShell>(),
    );
    expect(
      buildAuthorizedWorkspaceShell(
        portal: 'distributor',
        assignmentId: 'distributor',
        assignments: assignments,
      ),
      isA<DistributorShell>(),
    );
    expect(
      buildAuthorizedWorkspaceShell(
        portal: 'society_head',
        assignmentId: 'society',
        assignments: assignments,
      ),
      isA<SocietyWorkspaceShell>(),
    );
    expect(
      buildAuthorizedWorkspaceShell(
        portal: 'residential',
        assignmentId: 'residential',
        assignments: assignments,
      ),
      isA<ResidentialDashboardScreen>(),
    );
  });

  test('missing or mismatched assignment never falls back to another dashboard', () {
    expect(
      buildAuthorizedWorkspaceShell(
        portal: 'distributor',
        assignmentId: 'platform',
        assignments: assignments,
      ),
      isNull,
    );
    expect(
      buildAuthorizedWorkspaceShell(
        portal: 'residential',
        assignmentId: null,
        assignments: assignments,
      ),
      isNull,
    );
    expect(
      buildAuthorizedWorkspaceShell(
        portal: 'residential',
        assignmentId: 'residential',
        assignments: [
          {'id': 'residential', 'role': 'viewer', 'societyId': 'society-1'},
        ],
      ),
      isNull,
    );
  });
}
