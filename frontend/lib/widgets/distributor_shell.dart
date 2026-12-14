import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../providers/theme_provider.dart';
import '../screens/distributor_dashboard_screen.dart';
import '../screens/organisations_screen.dart';
import '../screens/societies_screen.dart';
import '../screens/devices_screen.dart';
import '../screens/audit_logs_screen.dart';
import '../screens/hierarchy_explorer_screen.dart';
import '../screens/settings_screen.dart';

class DistributorShell extends StatefulWidget {
  const DistributorShell({super.key});

  @override
  State<DistributorShell> createState() => _DistributorShellState();
}

class _DistributorShellState extends State<DistributorShell> {
  String _tab = 'overview';

  Widget _buildBody() {
    switch (_tab) {
      case 'overview':
        return DistributorDashboardScreen(
          onNavigateTab: (t) => setState(() => _tab = t),
        );
      case 'organisations':
        return const OrganisationsScreen();
      case 'builders':
        return const Center(
          child: Text('Builders Directory — Ready for Builder Phase'),
        );
      case 'properties':
        return const SocietiesScreen();
      case 'infrastructure':
        return const DevicesScreen();
      case 'activity':
        return const AuditLogsScreen();
      case 'hierarchy':
        return HierarchyExplorerScreen(
          onOpenSettings: () => setState(() => _tab = 'settings'),
        );
      case 'settings':
        return const SettingsScreen();
      default:
        return DistributorDashboardScreen(
          onNavigateTab: (t) => setState(() => _tab = t),
        );
    }
  }

  Widget _navBtn(String key, String label, IconData icon) {
    final selected = _tab == key;
    const teal = Color(0xFF0D9488);
    return InkWell(
      onTap: () => setState(() => _tab = key),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          border: Border(
            bottom: BorderSide(
              color: selected ? teal : Colors.transparent,
              width: 2.5,
            ),
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon,
                size: 16,
                color: selected ? teal : const Color(0xFF64748B)),
            const SizedBox(width: 6),
            Text(
              label,
              style: TextStyle(
                fontSize: 13,
                fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                color: selected ? teal : const Color(0xFF1E293B),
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
    const navy = Color(0xFF0D2432);
    final companyName =
        auth.user?['fullName'] ?? auth.user?['username'] ?? 'Distributor';

    return Scaffold(
      backgroundColor: const Color(0xFFF4F6F8),
      appBar: AppBar(
        backgroundColor: navy,
        foregroundColor: Colors.white,
        title: Row(
          children: [
            const Icon(Icons.apartment_rounded, color: Color(0xFF5EEAD4)),
            const SizedBox(width: 10),
            const Text('SAARK BMS',
                style: TextStyle(fontWeight: FontWeight.bold)),
            const SizedBox(width: 12),
            Text('• $companyName',
                style: const TextStyle(fontSize: 13, color: Color(0xFFBDE1DE))),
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
                  _navBtn('overview', 'Overview', Icons.dashboard_outlined),
                  _navBtn('organisations', 'Organisations', Icons.corporate_fare),
                  _navBtn('builders', 'Builders', Icons.engineering_outlined),
                  _navBtn('properties', 'Properties', Icons.location_city),
                  _navBtn('infrastructure', 'Infrastructure', Icons.sensors),
                  _navBtn('activity', 'Activity', Icons.history),
                  PopupMenuButton<String>(
                    onSelected: (v) => setState(() => _tab = v),
                    child: const Padding(
                      padding:
                          EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                      child: Row(
                        children: [
                          Text('More',
                              style: TextStyle(
                                  fontSize: 13, fontWeight: FontWeight.w500)),
                          Icon(Icons.arrow_drop_down, size: 18),
                        ],
                      ),
                    ),
                    itemBuilder: (_) => const [
                      PopupMenuItem(
                          value: 'hierarchy', child: Text('Hierarchy Explorer')),
                      PopupMenuItem(
                          value: 'settings', child: Text('Settings')),
                    ],
                  ),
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
