import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/features/platform/presentation/audit_logs_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/builder_dashboard_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/builders_screen.dart';
import 'package:saark_bms_frontend/features/equipment/presentation/devices_screen.dart';
import 'package:saark_bms_frontend/features/search/presentation/global_search_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/hierarchy_explorer_screen.dart';
import 'package:saark_bms_frontend/features/users/presentation/invitations_screen.dart';
import 'package:saark_bms_frontend/features/society/presentation/maintenance_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/project_handover_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/projects_screen.dart';
import 'package:saark_bms_frontend/features/reports/presentation/reports_screen.dart';
import 'package:saark_bms_frontend/features/residential/presentation/residents_screen.dart';
import 'package:saark_bms_frontend/features/settings/presentation/settings_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/societies_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/towers_screen.dart';
import 'package:saark_bms_frontend/shared/ui/business_dashboard_kit.dart';

class BuilderShell extends StatefulWidget {
  final String? builderId;
  final String? builderName;
  final String? organisationId;
  final String? organisationName;
  final String? parentName;
  final bool isSubBuilder;
  final bool standalone;

  const BuilderShell({
    super.key,
    this.builderId,
    this.builderName,
    this.organisationId,
    this.organisationName,
    this.parentName,
    this.isSubBuilder = false,
    this.standalone = false,
  });

  @override
  State<BuilderShell> createState() => _BuilderShellState();
}

class _BuilderShellState extends State<BuilderShell> {
  String _tab = 'overview';

  static const _allNavItems = [
    BmsNavItem(key: 'overview', label: 'Overview', icon: Icons.dashboard_outlined),
    BmsNavItem(key: 'sub_builders', label: 'Sub-builders', icon: Icons.layers_outlined),
    BmsNavItem(key: 'projects', label: 'Projects', icon: Icons.work_outline),
    BmsNavItem(key: 'societies', label: 'Societies', icon: Icons.location_city_outlined),
    BmsNavItem(key: 'towers_flats', label: 'Towers & Flats', icon: Icons.domain_outlined),
    BmsNavItem(key: 'infrastructure', label: 'Water & Equipment', icon: Icons.water_drop_outlined),
    BmsNavItem(key: 'residential', label: 'Residents', icon: Icons.home_outlined),
    BmsNavItem(key: 'operations', label: 'Operations', icon: Icons.build_outlined),
    BmsNavItem(key: 'invitations', label: 'Invitations', icon: Icons.mail_outline),
    BmsNavItem(key: 'handover', label: 'Project Handover', icon: Icons.assignment_turned_in_outlined),
    BmsNavItem(key: 'hierarchy', label: 'Network Hierarchy', icon: Icons.hub_outlined),
    BmsNavItem(key: 'activity', label: 'Activity & Audit', icon: Icons.history_outlined),
    BmsNavItem(key: 'reports', label: 'Reports', icon: Icons.assessment_outlined),
    BmsNavItem(key: 'settings', label: 'Settings', icon: Icons.settings_outlined),
  ];

  List<BmsNavItem> get _navItems => _allNavItems
      .where((item) => !widget.isSubBuilder || item.key != 'sub_builders')
      .toList();

  Widget _body() {
    switch (_tab) {
      case 'overview':
        return BuilderDashboardScreen(
          onNavigateTab: (v) => setState(() => _tab = v),
          builderId: widget.builderId,
        );
      case 'sub_builders':
        return BuildersScreen(
          organisationId: widget.organisationId,
          organisationName: widget.organisationName,
          parentBuilderId: widget.builderId,
          parentBuilderName: widget.builderName,
          showSubBuilders: !widget.isSubBuilder,
        );
      case 'projects':
        return ProjectsScreen(builderId: widget.builderId);
      case 'societies':
        return SocietiesScreen(builderId: widget.builderId);
      case 'towers_flats':
        return TowersScreen(builderId: widget.builderId);
      case 'infrastructure':
        return DevicesScreen(builderId: widget.builderId);
      case 'residential':
        return const ResidentsScreen();
      case 'operations':
        return MaintenanceScreen(builderId: widget.builderId);
      case 'invitations':
        return InvitationsScreen(builderId: widget.builderId);
      case 'handover':
        return const ProjectHandoverScreen();
      case 'hierarchy':
        return HierarchyExplorerScreen(
          builderId: widget.builderId,
          onOpenSettings: () => setState(() => _tab = 'settings'),
        );
      case 'activity':
        return const AuditLogsScreen();
      case 'reports':
        return const ReportsScreen();
      case 'search':
        return const GlobalSearchScreen();
      case 'settings':
        return const SettingsScreen();
      default:
        return BuilderDashboardScreen(
          onNavigateTab: (v) => setState(() => _tab = v),
          builderId: widget.builderId,
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    final brand = context.watch<BrandingProvider>();
    final title = widget.builderName ??
        (brand.companyName.isNotEmpty
            ? brand.companyName
            : 'Builder Workspace');
    final parent = widget.parentName ??
        (brand.displayName.isNotEmpty ? brand.displayName : null);

    return BusinessWorkspaceShell(
      workspaceName: title,
      workspaceType: widget.isSubBuilder ? 'Sub-builder' : 'Builder',
      parentName: parent,
      badgeBg: BmsColors.warningBg,
      badgeText: BmsColors.warningText,
      sidebarWidth: 196,
      navItems: _navItems,
      selectedKey: _tab,
      onSelectTab: (v) => setState(() => _tab = v),
      showBackButton: !widget.standalone && widget.builderId != null,
      onSearchTap: (query) => setState(() => _tab = 'search'),
      body: _body(),
    );
  }
}
