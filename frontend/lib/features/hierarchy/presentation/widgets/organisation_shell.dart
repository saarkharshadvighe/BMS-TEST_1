import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/features/platform/presentation/audit_logs_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/builders_screen.dart';
import 'package:saark_bms_frontend/features/equipment/presentation/devices_screen.dart';
import 'package:saark_bms_frontend/features/search/presentation/global_search_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/hierarchy_explorer_screen.dart';
import 'package:saark_bms_frontend/features/users/presentation/invitations_screen.dart';
import 'package:saark_bms_frontend/features/society/presentation/maintenance_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/organisation_dashboard_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/organisations_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/projects_screen.dart';
import 'package:saark_bms_frontend/features/reports/presentation/reports_screen.dart';
import 'package:saark_bms_frontend/features/residential/presentation/residents_screen.dart';
import 'package:saark_bms_frontend/features/settings/presentation/settings_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/societies_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/towers_screen.dart';
import 'package:saark_bms_frontend/shared/ui/business_dashboard_kit.dart';

class OrganisationShell extends StatefulWidget {
  final String? organisationId;
  final String? organisationName;
  final String? parentName;
  final bool isSubOrganisation;

  const OrganisationShell({
    super.key,
    this.organisationId,
    this.organisationName,
    this.parentName,
    this.isSubOrganisation = false,
  });

  @override
  State<OrganisationShell> createState() => _OrganisationShellState();
}

class _OrganisationShellState extends State<OrganisationShell> {
  String _tab = 'overview';
  String? _selectedOrganisationId;
  String? _selectedOrganisationName;

  static const _allNavItems = [
    BmsNavItem(key: 'overview', label: 'Overview', icon: Icons.dashboard_outlined),
    BmsNavItem(key: 'organisations', label: 'Sub-organisations', icon: Icons.account_tree_outlined),
    BmsNavItem(key: 'builders', label: 'Builders & Sub-builders', icon: Icons.engineering_outlined),
    BmsNavItem(key: 'projects', label: 'Projects', icon: Icons.work_outline),
    BmsNavItem(key: 'societies', label: 'Societies', icon: Icons.location_city_outlined),
    BmsNavItem(key: 'towers_flats', label: 'Towers & Flats', icon: Icons.domain_outlined),
    BmsNavItem(key: 'infrastructure', label: 'Water & Equipment', icon: Icons.water_drop_outlined),
    BmsNavItem(key: 'residential', label: 'Residents', icon: Icons.home_outlined),
    BmsNavItem(key: 'operations', label: 'Operations & Issues', icon: Icons.build_outlined),
    BmsNavItem(key: 'invitations', label: 'Invitations', icon: Icons.mail_outline),
    BmsNavItem(key: 'hierarchy', label: 'Network Hierarchy', icon: Icons.hub_outlined),
    BmsNavItem(key: 'activity', label: 'Activity & Audit', icon: Icons.history_outlined),
    BmsNavItem(key: 'reports', label: 'Reports', icon: Icons.assessment_outlined),
    BmsNavItem(key: 'settings', label: 'Settings', icon: Icons.settings_outlined),
  ];

  List<BmsNavItem> get _navItems => _allNavItems
      .where((item) => !widget.isSubOrganisation || item.key != 'organisations')
      .toList();

  Widget _body() {
    switch (_tab) {
      case 'overview':
        return OrganisationDashboardScreen(
          onNavigateTab: (v) => setState(() => _tab = v),
          organisationId: widget.organisationId,
          organisationName: widget.organisationName,
          onAddSubOrganisation: (id, name) => setState(() {
            _selectedOrganisationId = id;
            _selectedOrganisationName = name;
            _tab = 'organisations';
          }),
        );
      case 'organisations':
        return OrganisationsScreen(
          parentOrganisationId: _selectedOrganisationId ?? widget.organisationId,
          parentOrganisationName: _selectedOrganisationName ?? widget.organisationName,
          showSubOrganisations: !widget.isSubOrganisation,
        );
      case 'builders':
        return BuildersScreen(
          organisationId: widget.organisationId,
          organisationName: widget.organisationName,
        );
      case 'projects':
        return ProjectsScreen(organisationId: widget.organisationId);
      case 'societies':
        return SocietiesScreen(organisationId: widget.organisationId);
      case 'towers_flats':
        return TowersScreen(organisationId: widget.organisationId);
      case 'infrastructure':
        return DevicesScreen(organisationId: widget.organisationId);
      case 'residential':
        return const ResidentsScreen();
      case 'operations':
        return MaintenanceScreen(organisationId: widget.organisationId);
      case 'invitations':
        return InvitationsScreen(organisationId: widget.organisationId);
      case 'hierarchy':
        return HierarchyExplorerScreen(
          organisationId: widget.organisationId,
          onOpenSettings: () => setState(() => _tab = 'settings'),
        );
      case 'activity':
        return AuditLogsScreen(organisationId: widget.organisationId);
      case 'reports':
        return const ReportsScreen();
      case 'search':
        return const GlobalSearchScreen();
      case 'settings':
        return const SettingsScreen();
      default:
        return OrganisationDashboardScreen(
          onNavigateTab: (v) => setState(() => _tab = v),
          organisationId: widget.organisationId,
          organisationName: widget.organisationName,
          onAddSubOrganisation: (id, name) => setState(() {
            _selectedOrganisationId = id;
            _selectedOrganisationName = name;
            _tab = 'organisations';
          }),
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    final brand = context.watch<BrandingProvider>();
    final title = widget.organisationName ??
        (brand.companyName.isNotEmpty
            ? brand.companyName
            : 'Organisation Workspace');
    final parent = widget.parentName ??
        (brand.displayName.isNotEmpty ? brand.displayName : null);

    return BusinessWorkspaceShell(
      workspaceName: title,
      workspaceType: widget.isSubOrganisation ? 'Sub-organisation' : 'Organisation',
      parentName: parent,
      badgeBg: BmsColors.primaryBlue,
      badgeText: Colors.white,
      sidebarWidth: 232,
      showSubTitleInSidebar: true,
      navItems: _navItems,
      selectedKey: _tab,
      onSelectTab: (v) => setState(() => _tab = v),
      showBackButton: widget.organisationId != null,
      onSearchTap: (query) => setState(() => _tab = 'search'),
      body: _body(),
    );
  }
}
