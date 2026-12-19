import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/branding/workspace_brand.dart';
import 'package:saark_bms_frontend/features/society/presentation/society_head_dashboard_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/towers_screen.dart';
import 'package:saark_bms_frontend/features/residential/presentation/residents_screen.dart';
import 'package:saark_bms_frontend/features/equipment/presentation/devices_screen.dart';
import 'package:saark_bms_frontend/features/operations/presentation/operations_dashboard_screen.dart';
import 'package:saark_bms_frontend/features/platform/presentation/audit_logs_screen.dart';
import 'package:saark_bms_frontend/features/users/presentation/staff_screen.dart';
import 'package:saark_bms_frontend/features/society/presentation/maintenance_screen.dart';
import 'package:saark_bms_frontend/features/society/presentation/notices_screen.dart';
import 'package:saark_bms_frontend/features/equipment/presentation/equipment_history_screen.dart';

class SocietyHeadShell extends StatefulWidget {
  final String? societyId;
  final bool parentAdministrator;
  const SocietyHeadShell({super.key, this.societyId, this.parentAdministrator = false});

  @override
  State<SocietyHeadShell> createState() => _SocietyHeadShellState();
}

class _SocietyHeadShellState extends State<SocietyHeadShell> {
  String _tab = 'overview';

  Widget _buildBody() {
    switch (_tab) {
      case 'overview':
        return SocietyHeadDashboardScreen(
            societyId: widget.societyId,
            onNavigateTab: (t) => setState(() => _tab = t));
      case 'towers':
        return TowersScreen(societyId: widget.societyId);
      case 'residents':
        return ResidentsScreen(societyId: widget.societyId);
      case 'equipment':
        return DevicesScreen(societyId: widget.societyId);
      case 'equipment-history':
        return EquipmentHistoryScreen(societyId: widget.societyId);
      case 'issues':
        return OperationsDashboardScreen(societyId: widget.societyId);
      case 'staff':
        return StaffScreen(societyId: widget.societyId);
      case 'maintenance':
        return MaintenanceScreen(societyId: widget.societyId);
      case 'notices':
        return NoticesScreen(societyId: widget.societyId);
      case 'activity':
        return AuditLogsScreen(societyId: widget.societyId);
      default:
        return SocietyHeadDashboardScreen(
            onNavigateTab: (t) => setState(() => _tab = t));
    }
  }

  Widget _navBtn(String key, String label) {
    final sel = _tab == key;
    const teal = Color(0xFF0D9488);
    return InkWell(
      onTap: () => setState(() => _tab = key),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          border: Border(
            bottom: BorderSide(
                color: sel ? teal : Colors.transparent, width: 2.5),
          ),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 13,
            fontWeight: sel ? FontWeight.w600 : FontWeight.w500,
            color: sel ? teal : const Color(0xFF1E293B),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final theme = context.watch<ThemeProvider>();
    final navy = context.watch<BrandingProvider>().primaryColor ?? const Color(0xFF0D2432);

    return Scaffold(
      backgroundColor: const Color(0xFFEFF3F7),
      appBar: AppBar(
        backgroundColor: navy,
        foregroundColor: Colors.white,
        title: Row(
          children: [
            const Flexible(child: WorkspaceBrand()),
            const SizedBox(width: 10),
            Text(widget.parentAdministrator ? '• Society Workspace' : '• Society Head',
                style: TextStyle(fontSize: 13, color: Color(0xFFBDE1DE))),
          ],
        ),
        actions: [
          IconButton(
            icon: Icon(theme.isDark ? Icons.light_mode : Icons.dark_mode),
            onPressed: theme.toggleTheme,
          ),
          IconButton(icon: const Icon(Icons.logout), onPressed: auth.logout),
        ],
      ),
      body: Column(
        children: [
          Container(
            width: double.infinity,
            color: Colors.white,
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _navBtn('overview', 'Overview'),
                  _navBtn('towers', 'Towers & Flats'),
                  _navBtn('residents', 'Residents'),
                  _navBtn('equipment', 'Equipment'),
                  _navBtn('equipment-history', 'Equipment History'),
                  _navBtn('issues', 'Issues'),
                  _navBtn('staff', 'Staff'),
                  _navBtn('maintenance', 'Maintenance'),
                  _navBtn('notices', 'Notices'),
                  _navBtn('activity', 'More (Activity)'),
                ],
              ),
            ),
          ),
          const Divider(height: 1),
          Expanded(child: _buildBody()),
        ],
      ),
    );
  }
}
