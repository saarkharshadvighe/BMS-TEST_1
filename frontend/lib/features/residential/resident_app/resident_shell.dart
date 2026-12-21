import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'resident_api.dart';
import 'resident_theme.dart';
import 'pages/resident_coming_soon_page.dart';
import 'pages/resident_dashboard_page.dart';
import 'pages/resident_issues_page.dart';
import 'pages/resident_water_page.dart';

/// Resident app brand: the distributor's name inside a distributor network,
/// otherwise "SAARK Living".
String residentBrandName(BrandingProvider branding) {
  final company = branding.companyName.trim();
  return branding.distributorId != null && company.isNotEmpty ? company : 'SAARK Living';
}

enum ResidentSection { dashboard, water, parking, fire, homeAutomation, issues }

class _NavItem {
  const _NavItem(this.section, this.label, this.icon);
  final ResidentSection section;
  final String label;
  final IconData icon;
}

const _navItems = <_NavItem>[
  _NavItem(ResidentSection.dashboard, 'Dashboard', Icons.dashboard_outlined),
  _NavItem(ResidentSection.water, 'Water Levels', Icons.water_drop_outlined),
  _NavItem(ResidentSection.parking, 'Parking System', Icons.local_parking_outlined),
  _NavItem(ResidentSection.fire, 'Fire System', Icons.local_fire_department_outlined),
  _NavItem(ResidentSection.homeAutomation, 'Home Automation', Icons.home_outlined),
  _NavItem(ResidentSection.issues, 'Report Issues', Icons.report_problem_outlined),
];

/// The signed-in resident's app. Reachable only through the residential portal,
/// which the backend opens only for approved, email-verified memberships.
class ResidentShell extends StatefulWidget {
  const ResidentShell({super.key, this.initialSection = ResidentSection.dashboard});
  final ResidentSection initialSection;

  @override
  State<ResidentShell> createState() => _ResidentShellState();
}

class _ResidentShellState extends State<ResidentShell> {
  late ResidentSection _section = widget.initialSection;
  ResidentMembership? _membership;
  bool _loading = true;
  String? _error;

  ResidentApi get _api => ResidentApi(context.read<AuthProvider>().api);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final m = await _api.membership();
      if (!mounted) return;
      setState(() {
        _membership = m;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Could not load your home details.';
        _loading = false;
      });
    }
  }

  void _go(ResidentSection s, {bool closeDrawer = false}) {
    if (closeDrawer) Navigator.of(context).maybePop();
    setState(() => _section = s);
  }

  Future<void> _confirmLogout({bool closeDrawer = false}) async {
    if (closeDrawer) Navigator.of(context).maybePop();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Log out?'),
        content: const Text('You will need your email and password to sign in again.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Log out')),
        ],
      ),
    );
    if (ok == true && mounted) await context.read<AuthProvider>().logout();
  }

  Widget _page() {
    final m = _membership;
    switch (_section) {
      case ResidentSection.dashboard:
        return ResidentDashboardPage(
          membership: m,
          api: _api,
          onOpenWater: () => _go(ResidentSection.water),
          onOpenIssues: () => _go(ResidentSection.issues),
        );
      case ResidentSection.water:
        return ResidentWaterPage(api: _api);
      case ResidentSection.parking:
        return const ResidentComingSoonPage(
          icon: Icons.local_parking_outlined,
          title: 'Parking System – Coming Soon',
          description:
              'Parking management will be available in a future update. You will be able to see your allotted parking and visitor parking for your society here.',
        );
      case ResidentSection.fire:
        return const ResidentComingSoonPage(
          icon: Icons.local_fire_department_outlined,
          title: 'Fire System – Coming Soon',
          description:
              'Fire safety monitoring for your building is on its way. Alerts and the status of your tower\'s fire safety equipment will appear here once it is connected.',
        );
      case ResidentSection.homeAutomation:
        return const ResidentComingSoonPage(
          icon: Icons.home_outlined,
          title: 'Home Automation – Coming Soon',
          description:
              'Home automation features will be added in a future update, so you can monitor and control supported devices in your home from this app.',
        );
      case ResidentSection.issues:
        return ResidentIssuesPage(api: _api);
    }
  }

  @override
  Widget build(BuildContext context) {
    final branding = context.watch<BrandingProvider>();
    final brand = residentBrandName(branding);
    final accent = residentAccent(branding.distributorId != null ? branding.primaryColor : null);
    final wide = MediaQuery.sizeOf(context).width >= 900;
    final title = _navItems.firstWhere((i) => i.section == _section).label;

    final body = _loading
        ? const Center(child: CircularProgressIndicator())
        : _error != null
            ? _ErrorState(message: _error!, onRetry: _load)
            : _page();

    if (wide) {
      return Scaffold(
        backgroundColor: RColors.pageBg,
        body: Row(
          children: [
            _Sidebar(
              brand: brand,
              accent: accent,
              membership: _membership,
              section: _section,
              onSelect: _go,
              onLogout: _confirmLogout,
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _TopBar(title: title, membership: _membership),
                  Expanded(child: body),
                ],
              ),
            ),
          ],
        ),
      );
    }
    return Scaffold(
      backgroundColor: RColors.pageBg,
      appBar: AppBar(
        backgroundColor: RColors.iotDark,
        foregroundColor: Colors.white,
        title: Text(title, style: const TextStyle(fontWeight: FontWeight.w700)),
      ),
      drawer: Drawer(
        backgroundColor: RColors.iotDark,
        child: _Sidebar(
          brand: brand,
          accent: accent,
          membership: _membership,
          section: _section,
          onSelect: (s) => _go(s, closeDrawer: true),
          onLogout: () => _confirmLogout(closeDrawer: true),
        ),
      ),
      body: body,
    );
  }
}

class _Sidebar extends StatelessWidget {
  const _Sidebar({
    required this.brand,
    required this.accent,
    required this.membership,
    required this.section,
    required this.onSelect,
    required this.onLogout,
  });

  final String brand;
  final Color accent;
  final ResidentMembership? membership;
  final ResidentSection section;
  final ValueChanged<ResidentSection> onSelect;
  final VoidCallback onLogout;

  @override
  Widget build(BuildContext context) {
    final place = [membership?.societyName, membership?.towerName].whereType<String>().join(' · ');
    return Container(
      width: 260,
      color: RColors.iotDark,
      child: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 24, 20, 8),
              child: Row(
                children: [
                  const Icon(Icons.home_rounded, color: RColors.flow),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(brand,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w800)),
                  ),
                ],
              ),
            ),
            if (place.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
                child: Text(place, style: const TextStyle(color: RColors.darkMuted, fontSize: 12)),
              ),
            const Divider(color: RColors.darkBorder, height: 1),
            const SizedBox(height: 8),
            Expanded(
              child: ListView(
                children: [
                  for (final item in _navItems)
                    _SideTile(
                      icon: item.icon,
                      label: item.label,
                      selected: item.section == section,
                      accent: accent,
                      onTap: () => onSelect(item.section),
                    ),
                ],
              ),
            ),
            const Divider(color: RColors.darkBorder, height: 1),
            _SideTile(icon: Icons.logout, label: 'Logout', selected: false, accent: accent, onTap: onLogout),
            const SizedBox(height: 12),
          ],
        ),
      ),
    );
  }
}

class _SideTile extends StatelessWidget {
  const _SideTile({required this.icon, required this.label, required this.selected, required this.accent, required this.onTap});
  final IconData icon;
  final String label;
  final bool selected;
  final Color accent;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
      child: Material(
        color: selected ? accent.withValues(alpha: 0.28) : Colors.transparent,
        borderRadius: BorderRadius.circular(10),
        child: InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: RSpace.touch),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              child: Row(
                children: [
                  Icon(icon, size: 20, color: selected ? Colors.white : RColors.darkMuted),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(label,
                        style: TextStyle(
                          color: selected ? Colors.white : RColors.darkMuted,
                          fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                        )),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _TopBar extends StatelessWidget {
  const _TopBar({required this.title, required this.membership});
  final String title;
  final ResidentMembership? membership;

  @override
  Widget build(BuildContext context) {
    final email = context.watch<AuthProvider>().user?['email']?.toString();
    return Container(
      color: Colors.white,
      padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 16),
      child: Row(
        children: [
          Expanded(
            child: Text(title, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: RColors.ink)),
          ),
          if (email != null && email.isNotEmpty) ...[
            const Icon(Icons.person_outline, size: 18, color: RColors.muted),
            const SizedBox(width: 6),
            Text(email, style: const TextStyle(color: RColors.muted)),
          ],
        ],
      ),
    );
  }
}

class _ErrorState extends StatelessWidget {
  const _ErrorState({required this.message, required this.onRetry});
  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.cloud_off_outlined, size: 40, color: RColors.muted),
          const SizedBox(height: 10),
          Text(message, style: const TextStyle(color: RColors.ink)),
          const SizedBox(height: 10),
          OutlinedButton(onPressed: onRetry, child: const Text('Try again')),
        ],
      ),
    );
  }
}
