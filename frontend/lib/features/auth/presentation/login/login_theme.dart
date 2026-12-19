import 'package:flutter/material.dart';

enum LoginPortalRole {
  business,
  residential,
  operations,
}

class LoginRoleConfig {
  final LoginPortalRole role;
  final String label;
  final IconData icon;
  final String sectionHeader;
  final String helperText;
  final String portalKey;
  final String categoryKey;
  final String secondaryPortalLabel;
  final IconData secondaryPortalIcon;
  final String googleHelperCaption;

  const LoginRoleConfig({
    required this.role,
    required this.label,
    required this.icon,
    required this.sectionHeader,
    required this.helperText,
    required this.portalKey,
    required this.categoryKey,
    required this.secondaryPortalLabel,
    required this.secondaryPortalIcon,
    required this.googleHelperCaption,
  });

  static const List<LoginRoleConfig> all = [
    LoginRoleConfig(
      role: LoginPortalRole.business,
      label: 'Business',
      icon: Icons.business_center_outlined,
      sectionHeader: 'BUSINESS PORTAL SIGN-IN',
      helperText:
          'Sign in as Platform Admin, Distributor, Organisation, or Builder, or apply for a new partner workspace.',
      portalKey: 'platform_admin',
      categoryKey: 'business',
      secondaryPortalLabel: 'Explore Distributor, Organisation & Builder Portals',
      secondaryPortalIcon: Icons.hub_outlined,
      googleHelperCaption:
          'Sign in with your mapped Business Google account or activate an invitation.',
    ),
    LoginRoleConfig(
      role: LoginPortalRole.residential,
      label: 'Residential',
      icon: Icons.home_work_outlined,
      sectionHeader: 'RESIDENT HOMEOWNER SIGN-IN',
      helperText:
          'Access your approved apartment dashboard, water analytics, notices, and society chat.',
      portalKey: 'residential',
      categoryKey: 'residential',
      secondaryPortalLabel: 'New Resident? Join Society & SAARK Living Portal',
      secondaryPortalIcon: Icons.person_add_alt_1_outlined,
      googleHelperCaption:
          'Sign in with Google to enter your flat or request society membership.',
    ),
    LoginRoleConfig(
      role: LoginPortalRole.operations,
      label: 'Operations',
      icon: Icons.engineering_outlined,
      sectionHeader: 'SOCIETY HEAD & OPERATIONS SIGN-IN',
      helperText:
          'Society Head, Facility Staff, and Technician access for approvals, equipment, and operations.',
      portalKey: 'society_head',
      categoryKey: 'operations',
      secondaryPortalLabel: 'Open Dedicated Society Head / Staff Portal',
      secondaryPortalIcon: Icons.badge_outlined,
      googleHelperCaption:
          'Use your assigned Society Head or Staff Google account.',
    ),
  ];

  static LoginRoleConfig of(LoginPortalRole role) =>
      all.firstWhere((c) => c.role == role);
}

abstract final class LoginPalette {
  static const Color navyDark = Color(0xFF071923);
  static const Color navyMid = Color(0xFF0B202D);
  static const Color navyLight = Color(0xFF0F2A38);
  static const Color tealPrimary = Color(0xFF0D9488);
  static const Color tealAccent = Color(0xFF14B8A6);
  static const Color tealBright = Color(0xFF5EEAD4);
  static const Color tealDeep = Color(0xFF0F766E);
  static const Color surfaceLight = Color(0xFFF8FAFC);
  static const Color surfaceMuted = Color(0xFFF1F5F9);
  static const Color borderLight = Color(0xFFE2E8F0);
  static const Color borderHover = Color(0xFFCBD5E1);
  static const Color textDark = Color(0xFF0F172A);
  static const Color textMuted = Color(0xFF64748B);
  static const Color slateLight = Color(0xFF94A3B8);
}

abstract final class LoginTypography {
  static const List<String> _displayFallback = [
    'Plus Jakarta Sans',
    'Inter',
    'Segoe UI',
    'Roboto',
    'sans-serif',
  ];

  static const List<String> _bodyFallback = [
    'Inter',
    'Plus Jakarta Sans',
    'Segoe UI',
    'Roboto',
    'sans-serif',
  ];

  static TextStyle display(
    double size, {
    FontWeight weight = FontWeight.w700,
    Color color = Colors.white,
    double? height,
    double? letterSpacing,
  }) {
    return TextStyle(
      fontFamily: 'Plus Jakarta Sans',
      fontFamilyFallback: _displayFallback,
      fontSize: size,
      fontWeight: weight,
      color: color,
      height: height,
      letterSpacing: letterSpacing,
    );
  }

  static TextStyle body(
    double size, {
    FontWeight weight = FontWeight.w400,
    Color color = LoginPalette.textMuted,
    double? height,
    double? letterSpacing,
  }) {
    return TextStyle(
      fontFamily: 'Inter',
      fontFamilyFallback: _bodyFallback,
      fontSize: size,
      fontWeight: weight,
      color: color,
      height: height,
      letterSpacing: letterSpacing,
    );
  }
}
