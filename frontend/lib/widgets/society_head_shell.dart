import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../providers/theme_provider.dart';
import '../screens/society_head_dashboard_screen.dart';
import '../screens/towers_screen.dart';
import '../screens/residents_screen.dart';
import '../screens/devices_screen.dart';
import '../screens/operations_dashboard_screen.dart';
import '../screens/audit_logs_screen.dart';

class SocietyHeadShell extends StatefulWidget {
  const SocietyHeadShell({super.key});

  @override
  State<SocietyHeadShell> createState() => _SocietyHeadShellState();
}

class _SocietyHeadShellState extends State<SocietyHeadShell> {
  String _tab = 'overview';

  Widget _buildBody() {
    switch (_tab) {
      case 'overview':
        return SocietyHeadDashboardScreen(
            onNavigateTab: (t) => setState(() => _tab = t));
      case 'towers':
        return const TowersScreen();
      case 'residents':
        return const ResidentsScreen();
      case 'equipment':
        return const DevicesScreen();
      case 'issues':
        return const OperationsDashboardScreen();
      case 'activity':
        return const AuditLogsScreen();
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
    const navy = Color(0xFF0D2432);

    return Scaffold(
      backgroundColor: const Color(0xFFEFF3F7),
      appBar: AppBar(
        backgroundColor: navy,
        foregroundColor: Colors.white,
        title: const Row(
          children: [
            Icon(Icons.apartment_rounded, color: Color(0xFF5EEAD4)),
            SizedBox(width: 10),
            Text('SAARK BMS', style: TextStyle(fontWeight: FontWeight.bold)),
            SizedBox(width: 10),
            Text('• Society Head',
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
                  _navBtn('issues', 'Issues'),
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
