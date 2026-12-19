import 'package:flutter/material.dart';
import 'business_dashboard_kit.dart';

/// The business workspaces that share the Distributor dashboard UI.
///
/// This file is the ONE place that decides, per role, which sidebar entries
/// and which Overview quick actions exist. Shells and the dashboard read it;
/// they never hard-code their own menus. The backend remains authoritative:
/// everything hidden here is also refused server-side
/// (see backend/test/business-role-authority.test.cjs).
enum BusinessRole { distributor, organisation, subOrganisation, builder, subBuilder }

extension BusinessRoleInfo on BusinessRole {
  String get label => switch (this) {
        BusinessRole.distributor => 'Distributor',
        BusinessRole.organisation => 'Organisation',
        BusinessRole.subOrganisation => 'Sub-organisation',
        BusinessRole.builder => 'Builder',
        BusinessRole.subBuilder => 'Sub-builder',
      };

  bool get isOrganisationBranch =>
      this == BusinessRole.organisation || this == BusinessRole.subOrganisation;
  bool get isBuilderBranch =>
      this == BusinessRole.builder || this == BusinessRole.subBuilder;
  bool get isSubEntity =>
      this == BusinessRole.subOrganisation || this == BusinessRole.subBuilder;
}

/// What a quick action does when pressed.
enum QuickActionKind {
  /// Opens BusinessOnboardingDialog to add a business and invite its admin.
  onboardBusiness,
  /// Opens BusinessOnboardingDialog in "invite admin to existing business" mode.
  inviteAdministrator,
  /// Navigates to a workspace tab (the tab's own screen owns the form).
  navigate,
}

class BusinessQuickAction {
  final String key;
  final String label;
  final IconData icon;
  final QuickActionKind kind;
  /// BusinessOnboardingDialog business type for [QuickActionKind.onboardBusiness].
  final String? businessType;
  /// Tab opened for [QuickActionKind.navigate], and the fallback tab used when
  /// a parent views this workspace (onboarding always acts as the signed-in role).
  final String tab;

  const BusinessQuickAction(this.key, this.label, this.icon, this.kind, this.tab, {this.businessType});
}

const _overview = BmsNavItem(key: 'overview', label: 'Overview', icon: Icons.grid_view_outlined);
const _hierarchy = BmsNavItem(key: 'hierarchy', label: 'Network Hierarchy', icon: Icons.account_tree_outlined);
const _settings = BmsNavItem(key: 'settings', label: 'Settings', icon: Icons.settings_outlined);

const _properties = BmsNavItem(
  key: 'properties',
  label: 'Properties',
  icon: Icons.domain_outlined,
  sectionBefore: 'Workspace',
  children: [
    BmsNavItem(key: 'projects', label: 'Projects', icon: Icons.work_outline),
    BmsNavItem(key: 'project_handover', label: 'Project Handover', icon: Icons.swap_horiz_outlined),
    BmsNavItem(key: 'societies', label: 'Societies', icon: Icons.apartment_outlined),
    BmsNavItem(key: 'towers_flats', label: 'Towers & Flats', icon: Icons.domain_outlined),
    BmsNavItem(key: 'residential', label: 'Residents', icon: Icons.home_outlined),
  ],
);

/// Organisation / Builder workspaces: no Projects or Project Handover.
const _childProperties = BmsNavItem(
  key: 'properties',
  label: 'Properties',
  icon: Icons.domain_outlined,
  sectionBefore: 'Workspace',
  children: [
    BmsNavItem(key: 'societies', label: 'Societies', icon: Icons.apartment_outlined),
    BmsNavItem(key: 'towers_flats', label: 'Towers & Flats', icon: Icons.domain_outlined),
    BmsNavItem(key: 'residential', label: 'Residents', icon: Icons.home_outlined),
  ],
);

const _equipment = BmsNavItem(
  key: 'infrastructure',
  label: 'Water & Equipment',
  icon: Icons.water_drop_outlined,
  children: [
    BmsNavItem(key: 'devices', label: 'Registered Equipment', icon: Icons.sensors_outlined),
    BmsNavItem(key: 'equipment_history', label: 'Lifecycle History', icon: Icons.history_toggle_off_outlined),
  ],
);

const _people = BmsNavItem(
  key: 'people_access',
  label: 'People & Access',
  icon: Icons.people_outline,
  children: [
    BmsNavItem(key: 'users', label: 'Administrators', icon: Icons.manage_accounts_outlined),
    BmsNavItem(key: 'invitations', label: 'Invitations', icon: Icons.mail_outline),
    BmsNavItem(key: 'staff', label: 'Staff & Technicians', icon: Icons.badge_outlined),
  ],
);

const _activity = BmsNavItem(
  key: 'activity_reports',
  label: 'Activity & Reports',
  icon: Icons.bar_chart_outlined,
  children: [
    BmsNavItem(key: 'reports', label: 'Reports', icon: Icons.bar_chart_outlined),
    BmsNavItem(key: 'activity', label: 'Activity & Audit', icon: Icons.history_outlined),
  ],
);

/// Organisation / Builder workspaces do not invite anyone: only the
/// Distributor sends administrator invitations, and Sub-organisations /
/// Sub-builders have no login. People & Access keeps Staff & Technicians only.
const _childPeople = BmsNavItem(
  key: 'people_access',
  label: 'People & Access',
  icon: Icons.people_outline,
  children: [
    BmsNavItem(key: 'staff', label: 'Staff & Technicians', icon: Icons.badge_outlined),
  ],
);

BmsNavItem _network(List<BmsNavItem> children) => BmsNavItem(
      key: 'business_network',
      label: 'Business Network',
      icon: Icons.hub_outlined,
      children: children,
    );

/// Sidebar for [role]. Every role uses the same groups; only the Business
/// Network children differ (own directories, never network-wide ones).
List<BmsNavItem> businessNavFor(BusinessRole role) => [
      _overview,
      _network(switch (role) {
        BusinessRole.distributor => const [
            BmsNavItem(key: 'organisations', label: 'Organisations', icon: Icons.corporate_fare_outlined),
            BmsNavItem(key: 'builders', label: 'Builders', icon: Icons.engineering_outlined),
            // Distributor only: businesses asking to join this network.
            BmsNavItem(key: 'join_requests', label: 'Join requests', icon: Icons.person_add_alt_1_outlined),
            _hierarchy,
          ],
        BusinessRole.organisation => const [
            BmsNavItem(key: 'sub_organisations', label: 'Sub-organisations', icon: Icons.corporate_fare_outlined),
            BmsNavItem(key: 'builders', label: 'Builders', icon: Icons.engineering_outlined),
            _hierarchy,
          ],
        BusinessRole.subOrganisation => const [
            BmsNavItem(key: 'builders', label: 'Builders', icon: Icons.engineering_outlined),
            _hierarchy,
          ],
        BusinessRole.builder => const [
            BmsNavItem(key: 'sub_builders', label: 'Sub-builders', icon: Icons.layers_outlined),
            _hierarchy,
          ],
        BusinessRole.subBuilder => const [_hierarchy],
      }),
      role == BusinessRole.distributor ? _properties : _childProperties,
      _equipment,
      role == BusinessRole.distributor ? _people : _childPeople,
      _activity,
      _settings,
    ];

/// Every tab key [role] may open (sidebar entries, their groups, and search).
Set<String> businessTabsFor(BusinessRole role) {
  final keys = <String>{'search'};
  void walk(List<BmsNavItem> items) {
    for (final item in items) {
      keys.add(item.key);
      walk(item.children);
    }
  }

  walk(businessNavFor(role));
  return keys;
}

/// Overview quick actions for [role], in display order.
List<BusinessQuickAction> businessQuickActionsFor(BusinessRole role) {
  const addSociety = BusinessQuickAction('add_society', 'Add Society', Icons.apartment_outlined, QuickActionKind.navigate, 'societies');
  const report = BusinessQuickAction('report_issue', 'Report Equipment Issue', Icons.report_problem_outlined, QuickActionKind.navigate, 'devices');
  const addBuilder = BusinessQuickAction('add_builder', 'Add Builder', Icons.engineering_outlined, QuickActionKind.onboardBusiness, 'builders', businessType: 'BUILDER');
  // Organisation / Builder workspaces have no project, handover or invite
  // actions: only the Distributor invites administrators.
  return switch (role) {
    BusinessRole.distributor => const [
        BusinessQuickAction('add_organisation', 'Add Organisation', Icons.corporate_fare_outlined, QuickActionKind.onboardBusiness, 'organisations', businessType: 'ORGANISATION'),
        BusinessQuickAction('add_builder', 'Add Builder', Icons.engineering_outlined, QuickActionKind.onboardBusiness, 'builders', businessType: 'BUILDER'),
        BusinessQuickAction('view_equipment', 'View Equipment', Icons.sensors_outlined, QuickActionKind.navigate, 'devices'),
        report,
        BusinessQuickAction('invite_admin', 'Invite Admin', Icons.mail_outline, QuickActionKind.inviteAdministrator, 'invitations'),
      ],
    BusinessRole.organisation => [
        const BusinessQuickAction('add_sub_organisation', 'Add Sub-organisation', Icons.corporate_fare_outlined, QuickActionKind.onboardBusiness, 'sub_organisations', businessType: 'SUB_ORGANISATION'),
        addBuilder,
        addSociety,
        report,
      ],
    BusinessRole.subOrganisation => [addBuilder, addSociety, report],
    BusinessRole.builder => [
        const BusinessQuickAction('add_sub_builder', 'Add Sub-builder', Icons.layers_outlined, QuickActionKind.onboardBusiness, 'sub_builders', businessType: 'SUB_BUILDER'),
        addSociety,
        report,
      ],
    BusinessRole.subBuilder => [addSociety, report],
  };
}

/// Dialog title for an onboarding action with a fixed business type.
String businessTypeTitle(String type) => switch (type) {
      'ORGANISATION' => 'Add Organisation',
      'SUB_ORGANISATION' => 'Add Sub-organisation',
      'BUILDER' => 'Add Builder',
      'SUB_BUILDER' => 'Add Sub-builder',
      _ => 'Add business',
    };

/// Plural noun used in "0 of 5 sub-organisations used".
String businessTypePlural(String type) => switch (type) {
      'ORGANISATION' => 'organisations',
      'SUB_ORGANISATION' => 'sub-organisations',
      'BUILDER' => 'builders',
      'SUB_BUILDER' => 'sub-builders',
      _ => 'businesses',
    };

/// Readable label for a role key (never show raw keys such as "organisation_admin").
String businessRoleLabel(String? roleKey) => switch (roleKey) {
      'super_admin' => 'Super admin',
      'distributor_admin' => 'Distributor admin',
      'organisation_admin' => 'Organisation admin',
      'builder_admin' => 'Builder admin',
      'subbuilder_admin' => 'Sub-builder admin',
      'society_admin' => 'Society head',
      'staff' => 'Staff',
      'technician' => 'Technician',
      'viewer' => 'Resident',
      _ => 'Administrator',
    };
