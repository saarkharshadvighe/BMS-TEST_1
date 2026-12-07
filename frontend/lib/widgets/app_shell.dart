import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../providers/theme_provider.dart';
import '../screens/dashboard_screen.dart';
import '../screens/hierarchy_explorer_screen.dart';
import '../screens/devices_screen.dart';
import '../screens/towers_screen.dart';
import '../screens/residents_screen.dart';
import '../screens/audit_logs_screen.dart';
import '../screens/broker_settings_screen.dart';
import '../screens/settings_screen.dart';
import '../screens/tower_tank_viewer_screen.dart';
import '../screens/society_live_dashboard_screen.dart';
import '../screens/society_staff_screen.dart';
import '../screens/society_problems_screen.dart';
import '../screens/society_group_chat_screen.dart';
import '../screens/resident_verifications_screen.dart';

class AppShell extends StatefulWidget {
  const AppShell({super.key});

  @override
  State<AppShell> createState() => _AppShellState();
}

class _AppShellState extends State<AppShell> {
  int _selectedIndex = 0;
  bool _collapsed = false;

  static const _adminNavItems = [
    (Icons.dashboard_outlined, 'Dashboard'),
    (Icons.account_tree_outlined, 'Hierarchy Explorer'),
    (Icons.apartment_outlined, 'Towers & Flats'),
    (Icons.people_outline, 'Residents'),
    (Icons.badge_outlined, 'Staff & Contacts'),
    (Icons.report_problem_outlined, 'Society Problems'),
    (Icons.forum_outlined, 'Group Chat'),
    (Icons.sensors_outlined, 'Device Management'),
    (Icons.router_outlined, 'Device & Broker'),
    (Icons.history_outlined, 'Activity Logs'),
    (Icons.settings_outlined, 'Settings'),
  ];

  static const _societyHeadNavItems = [
    (Icons.dashboard_outlined, 'Live Dashboard'),
    (Icons.apartment_outlined, 'Towers & Flats'),
    (Icons.verified_user_outlined, 'Resident Verifications'),
    (Icons.badge_outlined, 'Staff & Contacts'),
    (Icons.report_problem_outlined, 'Society Problems'),
    (Icons.forum_outlined, 'Group Chat'),
    (Icons.people_outline, 'Residents'),
    (Icons.sensors_outlined, 'Device Management'),
    (Icons.settings_outlined, 'Settings'),
  ];

  static const _endUserNavItems = [
    (Icons.dashboard_outlined, 'Live Dashboard'),
    (Icons.forum_outlined, 'Group Chat'),
    (Icons.report_problem_outlined, 'Raise Issue'),
    (Icons.badge_outlined, 'Staff Contacts'),
  ];

  List<(IconData, String)> _getNavItems(AuthProvider auth) {
    if (auth.isTowerViewer) {
      return _endUserNavItems;
    }
    if (!auth.isSuperAdmin && auth.isSocietyManager) {
      return _societyHeadNavItems;
    }
    return _adminNavItems;
  }

  Widget _buildBody(AuthProvider auth) {
    if (auth.isTowerViewer) {
      switch (_selectedIndex) {
        case 0:
          return TowerTankViewerScreen(towerId: auth.assignedTowerId!);
        case 1:
          return SocietyGroupChatScreen(societyId: auth.assignedSocietyId);
        case 2:
          return SocietyProblemsScreen(societyId: auth.assignedSocietyId);
        case 3:
          return SocietyStaffScreen(
            societyId: auth.assignedSocietyId,
            towerId: auth.assignedTowerId,
          );
        default:
          return TowerTankViewerScreen(towerId: auth.assignedTowerId!);
      }
    }

    if (!auth.isSuperAdmin && auth.isSocietyManager) {
      switch (_selectedIndex) {
        case 0:
          return SocietyLiveDashboardScreen(
            societyId: auth.assignedSocietyId,
            onNavigate: (i) => setState(() => _selectedIndex = i),
          );
        case 1:
          return const TowersScreen();
        case 2:
          return ResidentVerificationsScreen(societyId: auth.assignedSocietyId);
        case 3:
          return SocietyStaffScreen(societyId: auth.assignedSocietyId);
        case 4:
          return SocietyProblemsScreen(societyId: auth.assignedSocietyId);
        case 5:
          return SocietyGroupChatScreen(societyId: auth.assignedSocietyId);
        case 6:
          return const ResidentsScreen();
        case 7:
          return const DevicesScreen();
        case 8:
          return const SettingsScreen();
        default:
          return SocietyLiveDashboardScreen(societyId: auth.assignedSocietyId);
      }
    }

    switch (_selectedIndex) {
      case 0:
        return DashboardScreen(onNavigate: (i) => setState(() => _selectedIndex = i));
      case 1:
        return HierarchyExplorerScreen(
          onOpenSettings: () => setState(() => _selectedIndex = 10),
        );
      case 2:
        return const TowersScreen();
      case 3:
        return const ResidentsScreen();
      case 4:
        return const SocietyStaffScreen();
      case 5:
        return const SocietyProblemsScreen();
      case 6:
        return const SocietyGroupChatScreen();
      case 7:
        return const DevicesScreen();
      case 8:
        return const BrokerSettingsScreen();
      case 9:
        return const AuditLogsScreen();
      case 10:
        return const SettingsScreen();
      default:
        return DashboardScreen(onNavigate: (i) => setState(() => _selectedIndex = i));
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final theme = context.watch<ThemeProvider>();
    final isDesktop = MediaQuery.of(context).size.width >= 900;
    final isTowerOnly = auth.isTowerViewer;
    final navItems = _getNavItems(auth);
    if (_selectedIndex >= navItems.length) {
      _selectedIndex = 0;
    }

    return Scaffold(
      appBar: AppBar(
        backgroundColor: const Color(0xFF0F172A),
        foregroundColor: Colors.white,
        titleSpacing: isDesktop ? 16 : 4,
        title: Row(
          children: [
            const Icon(Icons.apartment_rounded, color: Color(0xFF14B8A6), size: 22),
            const SizedBox(width: 8),
            Flexible(
              child: Text(
                theme.brandName,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontWeight: FontWeight.bold,
                  fontSize: isDesktop ? 18 : 15,
                ),
              ),
            ),
          ],
        ),
        actions: [
          if (isDesktop) ...[
            Chip(
              label: Text(
                  isTowerOnly
                      ? 'TOWER VIEWER'
                      : auth.primaryRole.replaceAll('_', ' ').toUpperCase(),
                  style: const TextStyle(fontSize: 11, color: Colors.white)),
              backgroundColor: const Color(0xFF0D9488),
              side: BorderSide.none,
            ),
            const SizedBox(width: 8),
          ] else
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                color: const Color(0xFF0D9488),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                isTowerOnly
                    ? 'TOWER'
                    : auth.primaryRole
                        .replaceAll('_', ' ')
                        .split(' ')
                        .map((w) => w.isNotEmpty ? w[0].toUpperCase() : '')
                        .join(),
                style: const TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.bold,
                    color: Colors.white),
              ),
            ),
          IconButton(
            icon: Icon(theme.isDark ? Icons.light_mode : Icons.dark_mode,
                size: isDesktop ? 22 : 20),
            onPressed: theme.toggleTheme,
            tooltip: 'Toggle Theme',
          ),
          IconButton(
            icon: Icon(Icons.logout, size: isDesktop ? 22 : 20),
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
                  for (int i = 0; i < navItems.length; i++)
                    ListTile(
                      leading: Icon(navItems[i].$1),
                      title: Text(navItems[i].$2),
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
                      itemCount: navItems.length,
                      itemBuilder: (ctx, i) {
                        final selected = _selectedIndex == i;
                        return ListTile(
                          leading: Icon(
                            navItems[i].$1,
                            color: selected
                                ? const Color(0xFF2DD4BF)
                                : Colors.white70,
                          ),
                          title: _collapsed
                              ? null
                              : Text(
                                  navItems[i].$2,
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
          Expanded(child: _buildBody(auth)),
        ],
      ),
    );
  }
}
