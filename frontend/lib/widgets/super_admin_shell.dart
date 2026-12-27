import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../providers/theme_provider.dart';
import '../screens/admin/platform_overview_screen.dart';
import '../screens/admin/approvals_screen.dart';
import '../screens/admin/distributors_directory_screen.dart';
import '../screens/organisations_screen.dart';
import '../screens/societies_screen.dart';
import '../screens/towers_screen.dart';
import '../screens/devices_screen.dart';
import '../screens/broker_settings_screen.dart';
import '../screens/polling_queue_screen.dart';
import '../screens/tank_analytics_screen.dart';
import '../screens/admin/admin_history_screen.dart' deferred as admin_history_mod;
import '../screens/residents_screen.dart';
import '../screens/hierarchy_explorer_screen.dart';
import '../screens/audit_logs_screen.dart';
import '../screens/settings_screen.dart';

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
      case 'polling_queue':
        return const PollingQueueScreen();
      case 'tank_analytics':
        return const TankAnalyticsScreen();
      case 'admin_history':
        return FutureBuilder<void>(
          future: admin_history_mod.loadLibrary(),
          builder: (ctx, snap) {
            if (snap.connectionState != ConnectionState.done) {
              return const Center(child: CircularProgressIndicator());
            }
            return admin_history_mod.AdminHistoryScreen();
          },
        );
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

  Widget _navItem(String key, IconData icon, String label, {bool closeDrawer = false}) {
    final selected = _route == key;
    return InkWell(
      onTap: () {
        setState(() => _route = key);
        if (closeDrawer && Navigator.of(context).canPop()) {
          Navigator.of(context).pop();
        }
      },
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

  Widget _buildSidebarContent(Color navy, {bool isDrawer = false}) {
    return Container(
      width: isDrawer ? null : (_collapsed ? 64 : 230),
      color: navy,
      child: SafeArea(
        child: Column(
          children: [
            if (!isDrawer)
              Align(
                alignment: Alignment.centerRight,
                child: IconButton(
                  icon: Icon(
                    _collapsed ? Icons.chevron_right : Icons.chevron_left,
                    color: Colors.white70,
                  ),
                  onPressed: () => setState(() => _collapsed = !_collapsed),
                ),
              )
            else
              const Padding(
                padding: EdgeInsets.fromLTRB(16, 16, 16, 8),
                child: Row(
                  children: [
                    Icon(Icons.apartment_rounded, color: Color(0xFF5EEAD4)),
                    SizedBox(width: 10),
                    Text('SAARK BMS',
                        style: TextStyle(
                            color: Colors.white,
                            fontSize: 18,
                            fontWeight: FontWeight.bold)),
                  ],
                ),
              ),
            Expanded(
              child: ListView(
                children: [
                  _sectionLabel('WORKSPACE'),
                  _navItem('overview', Icons.dashboard_outlined, 'Overview',
                      closeDrawer: isDrawer),
                  _navItem('approvals', Icons.fact_check_outlined, 'Approvals',
                      closeDrawer: isDrawer),
                  _sectionLabel('MANAGEMENT'),
                  _navItem('distributors', Icons.hub_outlined, 'Distributors',
                      closeDrawer: isDrawer),
                  _navItem('organisations', Icons.corporate_fare,
                      'Organisations',
                      closeDrawer: isDrawer),
                  _navItem('builders', Icons.engineering_outlined, 'Builders',
                      closeDrawer: isDrawer),
                  _navItem('societies', Icons.location_city, 'Societies',
                      closeDrawer: isDrawer),
                  _navItem('towers', Icons.apartment, 'Towers / Wings',
                      closeDrawer: isDrawer),
                  _navItem('devices', Icons.sensors, 'Devices',
                      closeDrawer: isDrawer),
                  _navItem('broker', Icons.router, 'Device & Broker',
                      closeDrawer: isDrawer),
                  _navItem('polling_queue', Icons.queue_outlined,
                      'Polling & Queue',
                      closeDrawer: isDrawer),
                  _navItem('tank_analytics', Icons.analytics_outlined,
                      'Tank Graphs',
                      closeDrawer: isDrawer),
                  _navItem('admin_history', Icons.table_chart_outlined,
                      'History',
                      closeDrawer: isDrawer),
                  _navItem('people', Icons.people_outline, 'People',
                      closeDrawer: isDrawer),
                  _navItem(
                      'hierarchy', Icons.account_tree_outlined, 'Hierarchy',
                      closeDrawer: isDrawer),
                  _navItem('activity', Icons.history, 'Activity & Audit',
                      closeDrawer: isDrawer),
                  _sectionLabel('ADMINISTRATION'),
                  _navItem('settings', Icons.settings_outlined, 'Settings',
                      closeDrawer: isDrawer),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final theme = context.watch<ThemeProvider>();
    final isMobile = MediaQuery.of(context).size.width < 768;
    const navy = Color(0xFF0D2432);

    return Scaffold(
      backgroundColor: theme.isDark
          ? const Color(0xFF0B1120)
          : const Color(0xFFF4F6F8),
      drawer: isMobile
          ? Drawer(
              backgroundColor: navy,
              child: _buildSidebarContent(navy, isDrawer: true),
            )
          : null,
      appBar: AppBar(
        backgroundColor: navy,
        foregroundColor: Colors.white,
        title: const Row(
          children: [
            Icon(Icons.apartment_rounded, color: Color(0xFF5EEAD4)),
            SizedBox(width: 8),
            Text('SAARK BMS', style: TextStyle(fontWeight: FontWeight.bold)),
            SizedBox(width: 8),
            Flexible(
              child: Text(
                '• Platform Admin',
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 13, color: Color(0xFFBDE1DE)),
              ),
            ),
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
      body: isMobile
          ? _buildBody()
          : Row(
              children: [
                _buildSidebarContent(navy),
                Expanded(child: _buildBody()),
              ],
            ),
    );
  }
}
