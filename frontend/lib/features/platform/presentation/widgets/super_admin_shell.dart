import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/features/platform/presentation/platform_overview_screen.dart';
import 'package:saark_bms_frontend/features/platform/presentation/approvals_screen.dart';
import 'package:saark_bms_frontend/features/platform/presentation/distributors_directory_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/organisations_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/societies_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/towers_screen.dart';
import 'package:saark_bms_frontend/features/equipment/presentation/devices_screen.dart';
import 'package:saark_bms_frontend/features/equipment/presentation/broker_settings_screen.dart';
import 'package:saark_bms_frontend/features/residential/presentation/residents_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/hierarchy_explorer_screen.dart';
import 'package:saark_bms_frontend/features/platform/presentation/audit_logs_screen.dart';
import 'package:saark_bms_frontend/features/settings/presentation/settings_screen.dart';

class SuperAdminShell extends StatefulWidget {
  const SuperAdminShell({super.key});

  @override
  State<SuperAdminShell> createState() => _SuperAdminShellState();
}

class _SuperAdminShellState extends State<SuperAdminShell> {
  String _route = 'overview';
  bool _collapsed = false;

  Widget _buildBody() {
    switch (_route) {
      case 'overview':
        return PlatformOverviewScreen(
            onNavigate: (k) => setState(() => _route = k));
      case 'approvals':
        return const ApprovalsScreen();
      case 'distributors':
        return const DistributorsDirectoryScreen();
      case 'organisations':
        return const OrganisationsScreen();
      case 'builders':
        return const Center(
            child: Text('Builders Directory — Coming in next phase'));
      case 'societies':
        return const SocietiesScreen();
      case 'towers':
      case 'properties':
        return const TowersScreen();
      case 'devices':
        return const DevicesScreen();
      case 'broker':
        return const BrokerSettingsScreen();
      case 'people':
        return const ResidentsScreen();
      case 'hierarchy':
        return HierarchyExplorerScreen(
            onOpenSettings: () => setState(() => _route = 'settings'));
      case 'activity':
        return const AuditLogsScreen();
      case 'settings':
        return const SettingsScreen();
      default:
        return PlatformOverviewScreen(
            onNavigate: (k) => setState(() => _route = k));
    }
  }

  Widget _navItem(String key, IconData icon, String label) {
    final selected = _route == key;
    return InkWell(
      onTap: () => setState(() => _route = key),
      child: Container(
        margin: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          color: selected ? const Color(0xFF21515B) : Colors.transparent,
          borderRadius: BorderRadius.circular(8),
        ),
        child: Row(
          children: [
            Icon(icon,
                size: 18,
                color: selected ? const Color(0xFF5EEAD4) : Colors.white70),
            if (!_collapsed) ...[
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  label,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: selected ? FontWeight.w600 : FontWeight.normal,
                    color: selected ? Colors.white : Colors.white70,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _sectionLabel(String text) {
    if (_collapsed) return const SizedBox(height: 8);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 4),
      child: Text(
        text,
        style: const TextStyle(
            fontSize: 10,
            fontWeight: FontWeight.bold,
            letterSpacing: 1.1,
            color: Color(0xFF64748B)),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final theme = context.watch<ThemeProvider>();
    const navy = Color(0xFF0D2432);

    return Scaffold(
      backgroundColor: const Color(0xFFF4F6F8),
      appBar: AppBar(
        backgroundColor: navy,
        foregroundColor: Colors.white,
        title: const Row(
          children: [
            Icon(Icons.apartment_rounded, color: Color(0xFF5EEAD4)),
            SizedBox(width: 10),
            Text('SAARK BMS', style: TextStyle(fontWeight: FontWeight.bold)),
            SizedBox(width: 10),
            Text('• Platform Admin',
                style: TextStyle(fontSize: 13, color: Color(0xFFBDE1DE))),
          ],
        ),
        actions: [
          IconButton(
            icon: Icon(theme.isDark ? Icons.light_mode : Icons.dark_mode),
            onPressed: theme.toggleTheme,
            tooltip: 'Toggle Theme',
          ),
          IconButton(
            icon: const Icon(Icons.logout),
            onPressed: auth.logout,
            tooltip: 'Logout',
          ),
        ],
      ),
      body: Row(
        children: [
          Container(
            width: _collapsed ? 64 : 230,
            color: navy,
            child: Column(
              children: [
                Align(
                  alignment: Alignment.centerRight,
                  child: IconButton(
                    icon: Icon(
                      _collapsed ? Icons.chevron_right : Icons.chevron_left,
                      color: Colors.white70,
                    ),
                    onPressed: () => setState(() => _collapsed = !_collapsed),
                  ),
                ),
                Expanded(
                  child: ListView(
                    children: [
                      _sectionLabel('WORKSPACE'),
                      _navItem('overview', Icons.dashboard_outlined, 'Overview'),
                      _navItem(
                          'approvals', Icons.fact_check_outlined, 'Approvals'),
                      _sectionLabel('MANAGEMENT'),
                      _navItem(
                          'distributors', Icons.hub_outlined, 'Distributors'),
                      _navItem('organisations', Icons.corporate_fare,
                          'Organisations'),
                      _navItem(
                          'builders', Icons.engineering_outlined, 'Builders'),
                      _navItem('societies', Icons.location_city, 'Societies'),
                      _navItem('towers', Icons.apartment, 'Towers / Wings'),
                      _navItem('devices', Icons.sensors, 'Devices'),
                      _navItem('broker', Icons.router, 'Device & Broker'),
                      _navItem('people', Icons.people_outline, 'People'),
                      _navItem(
                          'hierarchy', Icons.account_tree_outlined, 'Hierarchy'),
                      _navItem('activity', Icons.history, 'Activity & Audit'),
                      _sectionLabel('ADMINISTRATION'),
                      _navItem('settings', Icons.settings_outlined, 'Settings'),
                    ],
                  ),
                ),
              ],
            ),
          ),
          Expanded(child: _buildBody()),
        ],
      ),
    );
  }
}
