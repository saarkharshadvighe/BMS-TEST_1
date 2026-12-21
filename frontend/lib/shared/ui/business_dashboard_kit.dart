import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_role_config.dart';

class BmsColors {
  static const sidebarNavy = Color(0xFF0D1C31);
  static const sidebarDark = Color(0xFF0D1C31);
  static const activeSidebarSurface = Color(0xFF1B2B44);
  static const activeTeal = Color(0xFF0D9488);
  static const primaryTeal = Color(0xFF005C55);
  static const pageBg = Color(0xFFF0F3FF);
  static const cardBg = Color(0xFFFFFFFF);
  static const primaryText = Color(0xFF0D1C31);
  static const secondaryText = Color(0xFF3E4947);
  static const border = Color(0xFFCBD5E1);
  static const tableHeaderBg = Color(0xFFF8FAFC);
  static const primaryBlue = Color(0xFF1761C5);
  static const purpleAccent = Color(0xFF6941A5);
  static const purpleBg = Color(0xFFEDE9FE);
  static const successBg = Color(0xFFD9F1E7);
  static const successText = Color(0xFF15803D);
  static const warningBg = Color(0xFFFEF3C7);
  static const warningText = Color(0xFFA66A10);
  static const errorBg = Color(0xFFFCE5E5);
  static const errorText = Color(0xFFBA1A1A);
}

class BmsNavItem {
  final String key;
  final String label;
  final IconData icon;
  final List<BmsNavItem> children;
  /// Optional small caps section label rendered above this item (refined shell).
  final String? sectionBefore;

  const BmsNavItem({
    required this.key,
    required this.label,
    required this.icon,
    this.children = const [],
    this.sectionBefore,
  });
}

class BusinessWorkspaceShell extends StatefulWidget {
  final String workspaceName;
  final String workspaceType;
  final String? breadcrumbPrefix;
  final String? parentName;
  final List<BmsNavItem> navItems;
  final String selectedKey;
  final ValueChanged<String> onSelectTab;
  final Widget body;
  final bool showBackButton;
  /// The viewer may only look (Distributor "Open workspace"): the banner says
  /// "View only".
  final bool viewOnly;
  final VoidCallback? onBack;
  final ValueChanged<String>? onSearchTap;
  final VoidCallback? onNotificationsTap;
  final VoidCallback? onSettingsTap;
  final int notificationCount;
  final double sidebarWidth;
  final Color badgeBg;
  final Color badgeText;
  final bool showSubTitleInSidebar;
  /// Opt-in shell matching the approved Distributor redesign PDF (pages 12-13).
  /// Other workspaces keep the original shell until their designs are approved.
  final bool refined;
  /// Nav keys rendered in the refined sidebar footer instead of the main list.
  final List<String> footerKeys;
  /// Real counts shown as a pill next to a nav item (refined sidebar), e.g.
  /// pending join requests. Only keys present here get a badge.
  final Map<String, int> navBadges;
  /// Optional white-label sidebar header (refined shell). When [sidebarTitle]
  /// is set, the header shows it with [sidebarSubtitle], [sidebarLogoUrl] and
  /// [sidebarAccent] instead of the workspace name and the workspace logo.
  /// The Distributor's own shell does not set these, so it is unchanged.
  final String? sidebarTitle;
  final String? sidebarSubtitle;
  final String? sidebarLogoUrl;
  final Color? sidebarAccent;
  /// Optional actions shown in the top bar after the workspace title, e.g.
  /// the Disable / Remove menu when a parent views a child business.
  final List<Widget> headerActions;

  const BusinessWorkspaceShell({
    super.key,
    required this.workspaceName,
    required this.workspaceType,
    required this.navItems,
    required this.selectedKey,
    required this.onSelectTab,
    required this.body,
    this.breadcrumbPrefix,
    this.parentName,
    this.showBackButton = false,
    this.viewOnly = false,
    this.onBack,
    this.onSearchTap,
    this.onNotificationsTap,
    this.onSettingsTap,
    this.notificationCount = 0,
    this.sidebarWidth = 216,
    this.badgeBg = const Color(0xFF008B8B),
    this.badgeText = Colors.white,
    this.showSubTitleInSidebar = false,
    this.refined = false,
    this.footerKeys = const [],
    this.navBadges = const {},
    this.sidebarTitle,
    this.sidebarSubtitle,
    this.sidebarLogoUrl,
    this.sidebarAccent,
    this.headerActions = const [],
  });

  @override
  State<BusinessWorkspaceShell> createState() => _BusinessWorkspaceShellState();
}

class _BusinessWorkspaceShellState extends State<BusinessWorkspaceShell> {
  final _searchCtrl = TextEditingController();
  final Set<String> _expandedGroups = {};
  bool _collapsed = false;

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Widget _buildSidebar(BuildContext context, {bool inDrawer = false}) {
    final auth = context.watch<AuthProvider>();
    final brand = context.watch<BrandingProvider>();
    final platformTitle = brand.displayName.isNotEmpty
        ? brand.displayName
        : (brand.companyName.isNotEmpty ? '${brand.companyName} BMS' : 'BMS');
    final logoUrl = brand.logoUrl;
    final effectiveWidth =
        inDrawer ? 236.0 : (_collapsed ? 68.0 : widget.sidebarWidth);

    return AnimatedContainer(
      duration: const Duration(milliseconds: 180),
      width: effectiveWidth,
      color: BmsColors.sidebarNavy,
      child: SafeArea(
        child: Column(
          children: [
            Container(
              height: 60,
              padding: EdgeInsets.symmetric(
                  horizontal: _collapsed && !inDrawer ? 12 : 14),
              decoration: const BoxDecoration(
                color: BmsColors.sidebarDark,
                border: Border(
                  bottom: BorderSide(color: Color(0xFF173649), width: 1),
                ),
              ),
              child: Row(
                children: [
                  if (logoUrl == null || logoUrl.isEmpty)
                    Container(
                      width: 30,
                      height: 30,
                      decoration: BoxDecoration(
                        color: BmsColors.activeTeal.withValues(alpha: 0.22),
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: const Icon(Icons.apartment_rounded,
                          color: Color(0xFF5EEAD4), size: 18),
                    )
                  else
                    ClipRRect(
                      borderRadius: BorderRadius.circular(6),
                      child: Image.network(
                        logoUrl,
                        width: 30,
                        height: 30,
                        fit: BoxFit.contain,
                        errorBuilder: (_, __, ___) => const Icon(
                          Icons.apartment_rounded,
                          color: Color(0xFF5EEAD4),
                          size: 20,
                        ),
                      ),
                    ),
                  if (!_collapsed || inDrawer) ...[
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            platformTitle,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 13.5,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          if (widget.showSubTitleInSidebar)
                            const Text(
                              'Business Management Centre',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: Color(0xFF94A3B8),
                                fontSize: 10,
                              ),
                            ),
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 8),
                children: [
                  for (final item in widget.navItems) ...[
                    _SidebarTile(
                      item: item,
                      selectedKey: widget.selectedKey,
                      collapsed: _collapsed && !inDrawer,
                      expanded: _expandedGroups.contains(item.key) ||
                          item.children.any((c) => c.key == widget.selectedKey),
                      onTap: () {
                        if (item.children.isNotEmpty) {
                          setState(() {
                            if (_expandedGroups.contains(item.key)) {
                              _expandedGroups.remove(item.key);
                            } else {
                              _expandedGroups.add(item.key);
                            }
                          });
                        }
                        widget.onSelectTab(item.key);
                        if (inDrawer) Navigator.of(context).pop();
                      },
                    ),
                    if ((!_collapsed || inDrawer) &&
                        item.children.isNotEmpty &&
                        (_expandedGroups.contains(item.key) ||
                            item.children
                                .any((c) => c.key == widget.selectedKey)))
                      for (final child in item.children)
                        Padding(
                          padding: const EdgeInsets.only(left: 14),
                          child: _SidebarTile(
                            item: child,
                            selectedKey: widget.selectedKey,
                            collapsed: false,
                            isChild: true,
                            onTap: () {
                              widget.onSelectTab(child.key);
                              if (inDrawer) Navigator.of(context).pop();
                            },
                          ),
                        ),
                  ],
                ],
              ),
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
              decoration: const BoxDecoration(
                border: Border(
                  top: BorderSide(color: Color(0xFF173649), width: 1),
                ),
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (!inDrawer)
                    Material(
                      color: Colors.transparent,
                      child: ListTile(
                        dense: true,
                        visualDensity: const VisualDensity(vertical: -3),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(6),
                        ),
                        leading: Icon(
                          _collapsed ? Icons.chevron_right : Icons.chevron_left,
                          color: const Color(0xFF94A3B8),
                          size: 18,
                        ),
                        title: _collapsed
                            ? null
                            : const Text(
                                'Collapse',
                                style: TextStyle(
                                    color: Color(0xFFCBD5E1), fontSize: 12.5),
                              ),
                        onTap: () => setState(() => _collapsed = !_collapsed),
                      ),
                    ),
                  Material(
                    color: Colors.transparent,
                    child: ListTile(
                      dense: true,
                      visualDensity: const VisualDensity(vertical: -3),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(6),
                      ),
                      leading: const Icon(Icons.logout,
                          color: Color(0xFF94A3B8), size: 17),
                      title: (_collapsed && !inDrawer)
                          ? null
                          : const Text(
                              'Logout',
                              style: TextStyle(
                                  color: Color(0xFFCBD5E1), fontSize: 12.5),
                            ),
                      onTap: () {
                        if (inDrawer) Navigator.of(context).pop();
                        auth.logout();
                      },
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // Refined shell (approved Distributor redesign, PDF pages 12 and 13).
  // ---------------------------------------------------------------------------

  static const _rsBg = Color(0xFF0B1220);
  static const _rsText = Color(0xFFE2E8F0);
  static const _rsChild = Color(0xFFB8C2D0);
  static const _rsMuted = Color(0xFF64748B);
  static const _rsGuide = Color(0xFF1E293B);
  static const _rsActiveBg = Color(0xFF10302F);
  static const _rsActiveText = Color(0xFF5EEAD4);

  bool _groupOpen(BmsNavItem item) =>
      !_collapsedGroups.contains(item.key) &&
      (_expandedGroups.contains(item.key) ||
          item.children.any((c) => c.key == widget.selectedKey) ||
          item.sectionBefore != null ||
          _defaultOpen(item));

  // Workspace groups start expanded as in the reference; Business Network
  // starts collapsed unless one of its pages is selected.
  bool _defaultOpen(BmsNavItem item) =>
      item.children.isNotEmpty && widget.navItems.indexOf(item) > widget.navItems.indexWhere((n) => n.sectionBefore != null) &&
      widget.navItems.indexWhere((n) => n.sectionBefore != null) >= 0;

  final Set<String> _collapsedGroups = {};

  Widget? _navBadge(String key) {
    final count = widget.navBadges[key];
    if (count == null || count <= 0) return null;
    return Container(
      key: ValueKey('nav-badge-$key'),
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
      decoration: BoxDecoration(color: const Color(0xFFF59E0B), borderRadius: BorderRadius.circular(10)),
      child: Text('$count', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(0xFF0B1220))),
    );
  }

  Widget _refinedSidebar(BuildContext context, {bool inDrawer = false}) {
    final auth = context.watch<AuthProvider>();
    final brand = context.watch<BrandingProvider>();
    final whiteLabel = widget.sidebarTitle != null;
    final logoUrl = whiteLabel ? widget.sidebarLogoUrl : brand.logoUrl;
    final main = widget.navItems.where((i) => !widget.footerKeys.contains(i.key)).toList();
    final footer = widget.navItems.where((i) => widget.footerKeys.contains(i.key)).toList();

    void select(String key) {
      widget.onSelectTab(key);
      if (inDrawer) Navigator.of(context).pop();
    }

    Widget row({required IconData icon, required String label, required bool selected, required VoidCallback onTap, bool child = false, Widget? trailing, Key? key, bool bold = false}) {
      return Padding(
        key: key,
        padding: EdgeInsets.only(bottom: child ? 1 : 2),
        child: Material(
          color: selected ? _rsActiveBg : Colors.transparent,
          borderRadius: BorderRadius.circular(8),
          child: InkWell(
            borderRadius: BorderRadius.circular(8),
            hoverColor: Colors.white.withValues(alpha: 0.04),
            onTap: onTap,
            child: SizedBox(
              height: child ? 32 : 40,
              child: Row(children: [
                SizedBox(width: child ? 12 : 10),
                if (!child) ...[
                  Icon(icon, size: 18, color: selected ? _rsActiveText : const Color(0xFF94A3B8)),
                  const SizedBox(width: 12),
                ],
                Expanded(
                  child: Text(label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: child ? 13 : 14,
                        fontWeight: selected ? FontWeight.w700 : (bold ? FontWeight.w600 : FontWeight.w500),
                        color: selected ? _rsActiveText : (child ? _rsChild : _rsText),
                      )),
                ),
                if (trailing != null) trailing,
                const SizedBox(width: 10),
              ]),
            ),
          ),
        ),
      );
    }

    final children = <Widget>[];
    for (final item in main) {
      if (item.sectionBefore != null) {
        children.add(Padding(
          padding: const EdgeInsets.fromLTRB(10, 16, 10, 8),
          child: Text(item.sectionBefore!.toUpperCase(), style: const TextStyle(fontSize: 10.5, letterSpacing: 1.3, fontWeight: FontWeight.w600, color: _rsMuted)),
        ));
      }
      if (item.children.isEmpty) {
        children.add(row(icon: item.icon, label: item.label, selected: item.key == widget.selectedKey, onTap: () => select(item.key), key: ValueKey('nav-${item.key}')));
        continue;
      }
      final open = _groupOpen(item);
      children.add(row(
        key: ValueKey('nav-${item.key}'),
        icon: item.icon,
        label: item.label,
        bold: true,
        selected: false,
        trailing: Icon(open ? Icons.keyboard_arrow_down : Icons.keyboard_arrow_right, size: 18, color: const Color(0xFF94A3B8)),
        onTap: () => setState(() {
          if (open) {
            _collapsedGroups.add(item.key);
            _expandedGroups.remove(item.key);
          } else {
            _collapsedGroups.remove(item.key);
            _expandedGroups.add(item.key);
          }
        }),
      ));
      if (open) {
        children.add(Container(
          margin: const EdgeInsets.only(left: 18, bottom: 6),
          padding: const EdgeInsets.only(left: 10),
          decoration: const BoxDecoration(border: Border(left: BorderSide(color: _rsGuide))),
          child: Column(children: [
            for (final c in item.children)
              row(key: ValueKey('nav-${c.key}'), icon: c.icon, label: c.label, child: true, selected: c.key == widget.selectedKey, onTap: () => select(c.key),
                  trailing: _navBadge(c.key)),
          ]),
        ));
      }
    }

    return Container(
      width: inDrawer ? 260 : widget.sidebarWidth,
      color: _rsBg,
      child: SafeArea(
        child: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 18, 14, 14),
            child: Row(children: [
              Container(
                width: 34,
                height: 34,
                key: const ValueKey('sidebar-brand-logo'),
                decoration: BoxDecoration(color: widget.sidebarAccent ?? const Color(0xFF2DD4BF), borderRadius: BorderRadius.circular(9)),
                clipBehavior: Clip.antiAlias,
                child: logoUrl == null || logoUrl.isEmpty
                    ? const Icon(Icons.apartment_rounded, size: 19, color: Color(0xFF0B1220))
                    : Image.network(logoUrl, fit: BoxFit.cover, errorBuilder: (_, __, ___) => const Icon(Icons.apartment_rounded, size: 19, color: Color(0xFF0B1220))),
              ),
              const SizedBox(width: 11),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(widget.sidebarTitle ?? widget.workspaceName, key: const ValueKey('sidebar-brand-title'), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontSize: 14.5, fontWeight: FontWeight.w700)),
                  Text(widget.sidebarSubtitle ?? 'BMS · ${widget.workspaceType}', key: const ValueKey('sidebar-brand-subtitle'), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5)),
                ]),
              ),
            ]),
          ),
          Expanded(child: ListView(padding: const EdgeInsets.fromLTRB(12, 6, 12, 8), children: children)),
          Container(
            margin: const EdgeInsets.symmetric(horizontal: 12),
            padding: const EdgeInsets.only(top: 8, bottom: 10),
            decoration: const BoxDecoration(border: Border(top: BorderSide(color: _rsGuide))),
            child: Column(children: [
              for (final item in footer)
                row(key: ValueKey('nav-${item.key}'), icon: item.icon, label: item.label, selected: item.key == widget.selectedKey, onTap: () => select(item.key)),
              row(
                key: const ValueKey('nav-logout'),
                icon: Icons.logout,
                label: 'Logout',
                selected: false,
                onTap: () {
                  if (inDrawer) Navigator.of(context).pop();
                  auth.logout();
                },
              ),
            ]),
          ),
        ]),
      ),
    );
  }

  Widget _refinedHeader(BuildContext context, bool isDesktop, double width) {
    final auth = context.watch<AuthProvider>();
    final theme = context.watch<ThemeProvider>();
    final userName = (auth.user?['fullName'] ?? auth.user?['username'] ?? 'Administrator').toString();
    final roleLabel = businessRoleLabel(auth.workspace?['role']?.toString());
    final initials = userName.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).take(2).map((p) => p[0].toUpperCase()).join();
    return Container(
      height: 64,
      padding: const EdgeInsets.symmetric(horizontal: 24),
      decoration: const BoxDecoration(color: Colors.white, border: Border(bottom: BorderSide(color: Color(0xFFE5E7EB)))),
      child: Row(children: [
        if (!isDesktop)
          Builder(builder: (ctx) => IconButton(icon: const Icon(Icons.menu, size: 20), onPressed: () => Scaffold.of(ctx).openDrawer())),
        if (widget.showBackButton)
          IconButton(icon: const Icon(Icons.arrow_back, size: 19), tooltip: 'Back to parent workspace', onPressed: widget.onBack ?? () => Navigator.of(context).pop()),
        Expanded(
          child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.start, children: [
            if (widget.showBackButton && widget.parentName != null)
              // A parent opened this child workspace: same banner as the classic shell.
              Container(
                key: const ValueKey('viewing-as-banner'),
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                decoration: BoxDecoration(color: const Color(0xFFFEF3C7), borderRadius: BorderRadius.circular(4)),
                child: Text('Viewing ${widget.workspaceName} as ${widget.parentName}${widget.viewOnly ? ' · View only' : ''} · Back to ${widget.parentName}',
                    maxLines: 1, overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: Color(0xFF92400E))),
              )
            else if (widget.parentName != null)
              Text('${widget.workspaceName} · Partner of ${widget.parentName}',
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11.5, color: Color(0xFF6B7280)))
            else if (widget.breadcrumbPrefix != null)
              Text(widget.breadcrumbPrefix!,
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11.5, color: Color(0xFF6B7280))),
            const SizedBox(height: 2),
            Row(children: [
              Flexible(child: Text(widget.workspaceName, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: Color(0xFF111827)))),
              const SizedBox(width: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                decoration: BoxDecoration(color: const Color(0xFF0B1220), borderRadius: BorderRadius.circular(5)),
                child: Text(widget.workspaceType.toUpperCase(), style: const TextStyle(fontSize: 10, letterSpacing: 0.9, fontWeight: FontWeight.w700, color: Color(0xFF5EEAD4))),
              ),
            ]),
          ]),
        ),
        ...widget.headerActions,
        if (width >= 1080)
          SizedBox(
            width: 200,
            height: 38,
            child: TextField(
              key: const ValueKey('workspace-search'),
              controller: _searchCtrl,
              onSubmitted: (value) => widget.onSearchTap?.call(value.trim()),
              style: const TextStyle(fontSize: 13),
              decoration: InputDecoration(
                hintText: 'Search workspace',
                hintStyle: const TextStyle(fontSize: 13, color: Color(0xFF9CA3AF)),
                prefixIcon: const Icon(Icons.search, size: 17, color: Color(0xFF6B7280)),
                filled: true,
                fillColor: const Color(0xFFF3F4F6),
                contentPadding: EdgeInsets.zero,
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
              ),
            ),
          ),
        const SizedBox(width: 10),
        IconButton(
          // No unread counter is invented: the badge only shows a real count.
          icon: Badge(isLabelVisible: widget.notificationCount > 0, label: Text('${widget.notificationCount}'), child: const Icon(Icons.notifications_none_rounded, size: 21, color: Color(0xFF374151))),
          tooltip: 'Notifications',
          onPressed: widget.onNotificationsTap ?? () => widget.onSelectTab('activity'),
        ),
        IconButton(
          icon: Icon(theme.isDark ? Icons.light_mode_outlined : Icons.dark_mode_outlined, size: 20, color: const Color(0xFF374151)),
          tooltip: 'Toggle Theme',
          onPressed: theme.toggleTheme,
        ),
        if (width >= 760) ...[
          const SizedBox(width: 10),
          PopupMenuButton<String>(
            tooltip: 'Account menu',
            position: PopupMenuPosition.under,
            onSelected: (value) {
              if (value == 'logout') {
                auth.logout();
              } else if (value == 'settings') {
                widget.onSettingsTap != null ? widget.onSettingsTap!() : widget.onSelectTab('settings');
              }
            },
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'settings', child: Text('Settings')),
              PopupMenuItem(value: 'logout', child: Text('Logout')),
            ],
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Container(
                width: 34,
                height: 34,
                alignment: Alignment.center,
                decoration: BoxDecoration(color: const Color(0xFF0B1220), borderRadius: BorderRadius.circular(9)),
                child: Text(initials.isEmpty ? '?' : initials, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(0xFF5EEAD4))),
              ),
              const SizedBox(width: 10),
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 220),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                  Text(userName, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: Color(0xFF111827))),
                  Text(roleLabel, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11.5, color: Color(0xFF6B7280))),
                ]),
              ),
              const SizedBox(width: 6),
              const Icon(Icons.keyboard_arrow_down, size: 18, color: Color(0xFF6B7280)),
            ]),
          ),
        ],
      ]),
    );
  }

  Widget _buildRefined(BuildContext context) {
    final width = MediaQuery.of(context).size.width;
    final isDesktop = width >= 960;
    return Scaffold(
      backgroundColor: const Color(0xFFF3F4F6),
      drawer: isDesktop ? null : Drawer(child: _refinedSidebar(context, inDrawer: true)),
      body: Row(children: [
        if (isDesktop) _refinedSidebar(context),
        Expanded(child: Column(children: [_refinedHeader(context, isDesktop, width), Expanded(child: widget.body)])),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (widget.refined) return _buildRefined(context);
    final auth = context.watch<AuthProvider>();
    final theme = context.watch<ThemeProvider>();
    final width = MediaQuery.of(context).size.width;
    final isDesktop = width >= 960;
    final userName =
        auth.user?['fullName'] ?? auth.user?['username'] ?? 'Administrator';
    final roleLabel =
        auth.workspace?['role']?.toString().replaceAll('_', ' ') ?? 'Admin';

    return Scaffold(
      backgroundColor: BmsColors.pageBg,
      drawer: isDesktop
          ? null
          : Drawer(child: _buildSidebar(context, inDrawer: true)),
      body: Row(
        children: [
          if (isDesktop) _buildSidebar(context),
          Expanded(
            child: Column(
              children: [
                Container(
                  height: 60,
                  padding: const EdgeInsets.symmetric(horizontal: 18),
                  decoration: const BoxDecoration(
                    color: BmsColors.cardBg,
                    border: Border(
                      bottom: BorderSide(color: BmsColors.border, width: 1),
                    ),
                  ),
                  child: Row(
                    children: [
                      if (!isDesktop)
                        Builder(
                          builder: (ctx) => IconButton(
                            icon: const Icon(Icons.menu, size: 20),
                            onPressed: () => Scaffold.of(ctx).openDrawer(),
                          ),
                        ),
                      if (widget.showBackButton)
                        IconButton(
                          icon: const Icon(Icons.arrow_back, size: 19),
                          tooltip: 'Back to parent workspace',
                          onPressed: widget.onBack ??
                              () => Navigator.of(context).pop(),
                        ),
                      Expanded(
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            if (widget.showBackButton && widget.parentName != null)
                              Container(
                                margin: const EdgeInsets.only(bottom: 2),
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFFEF3C7),
                                  borderRadius: BorderRadius.circular(4),
                                ),
                                child: Text(
                                  'Viewing ${widget.workspaceName} as ${widget.parentName}${widget.viewOnly ? ' · View only' : ''} · Back to ${widget.parentName}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.w600,
                                    color: Color(0xFF92400E),
                                  ),
                                ),
                              )
                            else if (!widget.showBackButton && widget.parentName != null)
                              Text(
                                '${widget.workspaceName} · Partner of ${widget.parentName}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 11.5,
                                  color: BmsColors.secondaryText,
                                ),
                              )
                            else if (widget.breadcrumbPrefix != null)
                              Text(
                                widget.breadcrumbPrefix!,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 11.5,
                                  color: BmsColors.secondaryText,
                                ),
                              ),
                            Row(
                              children: [
                                Flexible(
                                  child: Text(
                                    widget.workspaceName,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      fontSize: 17,
                                      fontWeight: FontWeight.w700,
                                      color: BmsColors.primaryText,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                      horizontal: 8, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: widget.badgeBg,
                                    borderRadius: BorderRadius.circular(4),
                                  ),
                                  child: Text(
                                    widget.workspaceType,
                                    style: TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w600,
                                      color: widget.badgeText,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                      ...widget.headerActions,
                      if (width >= 1080)
                        SizedBox(
                          width: 210,
                          height: 34,
                          child: TextField(
                            controller: _searchCtrl,
                            onSubmitted: (value) => widget.onSearchTap?.call(value.trim()),
                            decoration: InputDecoration(
                              hintText: 'Search...',
                              hintStyle: const TextStyle(
                                  fontSize: 12, color: BmsColors.secondaryText),
                              prefixIcon: const Icon(Icons.search,
                                  size: 16, color: BmsColors.secondaryText),
                              contentPadding: const EdgeInsets.symmetric(
                                  vertical: 0, horizontal: 10),
                              filled: true,
                              fillColor: const Color(0xFFF8FAFC),
                              border: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(6),
                                borderSide:
                                    const BorderSide(color: BmsColors.border),
                              ),
                              enabledBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(6),
                                borderSide:
                                    const BorderSide(color: BmsColors.border),
                              ),
                            ),
                          ),
                        ),
                      const SizedBox(width: 6),
                      IconButton(
                        icon: Badge(
                          isLabelVisible: widget.notificationCount > 0,
                          label: Text('${widget.notificationCount}'),
                          child: const Icon(Icons.notifications_outlined,
                              size: 19, color: BmsColors.secondaryText),
                        ),
                        tooltip: 'Notifications',
                        onPressed: widget.onNotificationsTap ??
                            () => widget.onSelectTab('activity'),
                      ),
                      IconButton(
                        icon: Icon(
                          theme.isDark
                              ? Icons.light_mode_outlined
                              : Icons.dark_mode_outlined,
                          size: 19,
                          color: BmsColors.secondaryText,
                        ),
                        tooltip: 'Toggle Theme',
                        onPressed: theme.toggleTheme,
                      ),
                      IconButton(
                        icon: const Icon(Icons.settings_outlined,
                            size: 19, color: BmsColors.secondaryText),
                        tooltip: 'Settings',
                        onPressed: widget.onSettingsTap ??
                            () => widget.onSelectTab('settings'),
                      ),
                      if (width >= 760) ...[
                        const SizedBox(width: 4),
                        PopupMenuButton<String>(
                          tooltip: 'Account menu',
                          onSelected: (value) {
                            if (value == 'logout') {
                              auth.logout();
                            } else if (value == 'settings') {
                              if (widget.onSettingsTap != null) {
                                widget.onSettingsTap!();
                              } else {
                                widget.onSelectTab('settings');
                              }
                            }
                          },
                          itemBuilder: (_) => const [
                            PopupMenuItem(
                                value: 'settings', child: Text('Settings')),
                            PopupMenuItem(
                                value: 'logout', child: Text('Logout')),
                          ],
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const CircleAvatar(
                                radius: 13,
                                backgroundColor: BmsColors.sidebarNavy,
                                child: Icon(Icons.person,
                                    size: 14, color: Colors.white),
                              ),
                              const SizedBox(width: 8),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(userName.toString(),
                                      style: const TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.w600,
                                          color: BmsColors.primaryText)),
                                  Text(roleLabel,
                                      style: const TextStyle(
                                          fontSize: 10.5,
                                          color: BmsColors.secondaryText)),
                                ],
                              ),
                              const Icon(Icons.arrow_drop_down,
                                  color: BmsColors.secondaryText),
                            ],
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                Expanded(child: widget.body),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _SidebarTile extends StatelessWidget {
  final BmsNavItem item;
  final String selectedKey;
  final bool collapsed;
  final bool expanded;
  final bool isChild;
  final VoidCallback onTap;

  const _SidebarTile({
    required this.item,
    required this.selectedKey,
    required this.collapsed,
    required this.onTap,
    this.expanded = false,
    this.isChild = false,
  });

  @override
  Widget build(BuildContext context) {
    final selected = item.key == selectedKey;
    return Container(
      margin: const EdgeInsets.only(bottom: 2),
      child: Material(
        color: selected ? BmsColors.activeTeal : Colors.transparent,
        borderRadius: BorderRadius.circular(6),
        child: ListTile(
          dense: true,
          visualDensity: const VisualDensity(vertical: -3),
          contentPadding: EdgeInsets.symmetric(
            horizontal: collapsed ? 10 : 10,
            vertical: 0,
          ),
          horizontalTitleGap: 8,
          leading: Icon(
            item.icon,
            size: isChild ? 15 : 17,
            color: selected ? Colors.white : const Color(0xFFB6C4D1),
          ),
          title: collapsed
              ? null
              : Text(
                  item.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: isChild ? 12.5 : 13,
                    fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
                    color: selected ? Colors.white : const Color(0xFFD5E0EA),
                  ),
                ),
          trailing: (!collapsed && item.children.isNotEmpty)
              ? Icon(
                  expanded ? Icons.expand_less : Icons.expand_more,
                  size: 16,
                  color: selected ? Colors.white : const Color(0xFF94A3B8),
                )
              : null,
          onTap: onTap,
        ),
      ),
    );
  }
}

class BmsStatCard extends StatelessWidget {
  final String label;
  final String value;
  final String? subtitle;
  final VoidCallback? onTap;

  const BmsStatCard({
    super.key,
    required this.label,
    required this.value,
    this.subtitle,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Material(
      color: BmsColors.cardBg,
      borderRadius: BorderRadius.circular(8),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(8),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(8),
            border: Border.all(color: BmsColors.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.center,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                  color: BmsColors.secondaryText,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                value,
                style: const TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.w700,
                  color: BmsColors.primaryText,
                ),
              ),
              if (subtitle != null) ...[
                const SizedBox(height: 2),
                Text(
                  subtitle!,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 10.5,
                    color: BmsColors.secondaryText,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class BmsSectionCard extends StatelessWidget {
  final String title;
  final Widget child;
  final Widget? trailing;
  final EdgeInsetsGeometry padding;

  const BmsSectionCard({
    super.key,
    required this.title,
    required this.child,
    this.trailing,
    this.padding = const EdgeInsets.all(14),
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: padding,
      decoration: BoxDecoration(
        color: BmsColors.cardBg,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: BmsColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  title,
                  style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: BmsColors.primaryText,
                  ),
                ),
              ),
              if (trailing != null) trailing!,
            ],
          ),
          const SizedBox(height: 10),
          child,
        ],
      ),
    );
  }
}

class BmsQuickActionButton extends StatelessWidget {
  final String label;
  final IconData icon;
  final VoidCallback? onTap;
  final String? disabledReason;

  const BmsQuickActionButton({
    super.key,
    required this.label,
    required this.icon,
    this.onTap,
    this.disabledReason,
  });

  @override
  Widget build(BuildContext context) {
    final enabled = onTap != null;
    return Tooltip(
      message: enabled ? label : (disabledReason ?? 'Unavailable'),
      child: OutlinedButton.icon(
        onPressed: onTap,
        icon: Icon(icon, size: 15),
        label: Text(label, style: const TextStyle(fontSize: 12)),
        style: OutlinedButton.styleFrom(
          foregroundColor: enabled ? BmsColors.primaryText : Colors.grey,
          side: BorderSide(
            color: enabled ? BmsColors.border : const Color(0xFFE2E8F0),
          ),
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
        ),
      ),
    );
  }
}

class BmsStatusBadge extends StatelessWidget {
  final String label;
  final Color bg;
  final Color fg;

  const BmsStatusBadge({
    super.key,
    required this.label,
    required this.bg,
    required this.fg,
  });

  factory BmsStatusBadge.fromStatus(String status) {
    final s = status.toLowerCase();
    if (s.contains('accept') ||
        s.contains('approv') ||
        s.contains('active') ||
        s.contains('complet') ||
        s.contains('connect')) {
      return BmsStatusBadge(
        label: status,
        bg: BmsColors.successBg,
        fg: BmsColors.successText,
      );
    }
    if (s.contains('pend') || s.contains('wait') || s.contains('progress')) {
      return BmsStatusBadge(
        label: status,
        bg: BmsColors.warningBg,
        fg: BmsColors.warningText,
      );
    }
    if (s.contains('expir') ||
        s.contains('revok') ||
        s.contains('fault') ||
        s.contains('reject')) {
      return BmsStatusBadge(
        label: status,
        bg: BmsColors.errorBg,
        fg: BmsColors.errorText,
      );
    }
    return BmsStatusBadge(
      label: status,
      bg: BmsColors.tableHeaderBg,
      fg: BmsColors.secondaryText,
    );
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(4),
      ),
      child: Text(
        label,
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          color: fg,
        ),
      ),
    );
  }
}

class BmsCapacityBar extends StatelessWidget {
  final int used;
  final int max;

  const BmsCapacityBar({super.key, required this.used, this.max = 5});

  @override
  Widget build(BuildContext context) {
    return Row(
      children: List.generate(max, (i) {
        final filled = i < used;
        return Expanded(
          child: Container(
            height: 6,
            margin: EdgeInsets.only(right: i < max - 1 ? 4 : 0),
            decoration: BoxDecoration(
              color: filled ? BmsColors.activeTeal : const Color(0xFFDCE4EC),
              borderRadius: BorderRadius.circular(3),
            ),
          ),
        );
      }),
    );
  }
}

class BmsHonestState extends StatelessWidget {
  final IconData icon;
  final String title;
  final String message;

  const BmsHonestState({
    super.key,
    required this.icon,
    required this.title,
    required this.message,
  });

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 38, color: BmsColors.secondaryText),
            const SizedBox(height: 10),
            Text(
              title,
              style: const TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w600,
                color: BmsColors.primaryText,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              message,
              textAlign: TextAlign.center,
              style: const TextStyle(
                  fontSize: 12.5, color: BmsColors.secondaryText),
            ),
          ],
        ),
      ),
    );
  }
}
