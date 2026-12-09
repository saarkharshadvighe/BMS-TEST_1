import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../providers/theme_provider.dart';
import '../screens/dashboard_screen.dart';
import '../screens/distributor_dashboard_screen.dart';
import '../screens/hierarchy_explorer_screen.dart';
import '../screens/devices_screen.dart';
import '../screens/towers_screen.dart';
import '../screens/residents_screen.dart';
import '../screens/audit_logs_screen.dart';
import '../screens/settings_screen.dart';
import 'super_admin_shell.dart';
import 'distributor_shell.dart';

class AppShell extends StatefulWidget {
  const AppShell({super.key});

  @override
  State<AppShell> createState() => _AppShellState();
}

class _AppShellState extends State<AppShell> {
  int _selectedIndex = 1; // Default to Hierarchy Explorer as primary workspace
  bool _collapsed = false;

  static const _navItems = [
    (Icons.dashboard_outlined, 'Dashboard'),
    (Icons.account_tree_outlined, 'Hierarchy Explorer'),
    (Icons.apartment_outlined, 'Towers & Flats'),
    (Icons.people_outline, 'Residents'),
    (Icons.sensors_outlined, 'Device Management'),
    (Icons.history_outlined, 'Activity Logs'),
    (Icons.settings_outlined, 'Settings'),
  ];

  Widget _buildBody() {
    switch (_selectedIndex) {
      case 0:
        return DashboardScreen(
            onNavigate: (i) => setState(() => _selectedIndex = i));
      case 1:
        return HierarchyExplorerScreen(
          onOpenSettings: () => setState(() => _selectedIndex = 6),
        );
      case 2:
        return const TowersScreen();
      case 3:
        return const ResidentsScreen();
      case 4:
        return const DevicesScreen();
      case 5:
        return const AuditLogsScreen();
      case 6:
        return const SettingsScreen();
      default:
        return DashboardScreen(onNavigate: (i) => setState(() => _selectedIndex = i));
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    if (auth.isSuperAdmin) {
      return const SuperAdminShell();
    }
    if (auth.assignments.any((a) => a['role'] == 'distributor_admin')) {
      return const DistributorShell();
    }
    final theme = context.watch<ThemeProvider>();
    final isDesktop = MediaQuery.of(context).size.width >= 900;

    return Scaffold(
      appBar: AppBar(
        backgroundColor: const Color(0xFF0F172A),
        foregroundColor: Colors.white,
        title: Row(
          children: [
            const Icon(Icons.apartment_rounded, color: Color(0xFF14B8A6), size: 22),
            const SizedBox(width: 10),
            Text(theme.brandName,
                style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 18)),
          ],
        ),
        actions: [
          Chip(
            label: Text(auth.primaryRole.replaceAll('_', ' ').toUpperCase(),
                style: const TextStyle(fontSize: 11, color: Colors.white)),
            backgroundColor: const Color(0xFF0D9488),
            side: BorderSide.none,
          ),
          const SizedBox(width: 8),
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
      drawer: isDesktop
          ? null
          : Drawer(
              child: ListView(
                children: [
                  const DrawerHeader(
                    decoration: BoxDecoration(color: Color(0xFF0F172A)),
                    child: Text('SAARK BMS',
                        style: TextStyle(color: Colors.white, fontSize: 22)),
                  ),
                  for (int i = 0; i < _navItems.length; i++)
                    ListTile(
                      leading: Icon(_navItems[i].$1),
                      title: Text(_navItems[i].$2),
                      selected: _selectedIndex == i,
                      onTap: () {
                        setState(() => _selectedIndex = i);
                        Navigator.pop(context);
                      },
                    ),
                ],
              ),
            ),
      body: Row(
        children: [
          if (isDesktop)
            Container(
              width: _collapsed ? 68 : 220,
              color: const Color(0xFF0F172A),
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
                      tooltip: _collapsed ? 'Expand sidebar' : 'Collapse sidebar',
                    ),
                  ),
                  Expanded(
                    child: ListView.builder(
                      itemCount: _navItems.length,
                      itemBuilder: (ctx, i) {
                        final selected = _selectedIndex == i;
                        return ListTile(
                          leading: Icon(
                            _navItems[i].$1,
                            color: selected
                                ? const Color(0xFF2DD4BF)
                                : Colors.white70,
                          ),
                          title: _collapsed
                              ? null
                              : Text(
                                  _navItems[i].$2,
                                  style: TextStyle(
                                    color: selected ? Colors.white : Colors.white70,
                                    fontWeight: selected
                                        ? FontWeight.w600
                                        : FontWeight.normal,
                                    fontSize: 13.5,
                                  ),
                                ),
                          selected: selected,
                          selectedTileColor: Colors.white.withValues(alpha: 0.08),
                          onTap: () => setState(() => _selectedIndex = i),
                        );
                      },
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
