import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/shared/ui/business_dashboard_kit.dart';
import 'package:saark_bms_frontend/shared/ui/business_portfolio_kit.dart';

class DistributorDashboardScreen extends StatefulWidget {
  final void Function(String tabKey) onNavigateTab;
  const DistributorDashboardScreen({super.key, required this.onNavigateTab});
  @override
  State<DistributorDashboardScreen> createState() =>
      _DistributorDashboardScreenState();
}

class _DistributorDashboardScreenState
    extends State<DistributorDashboardScreen> {
  bool loading = true;
  String? error;
  List<dynamic> orgs = [],
      builders = [],
      societies = [],
      projects = [],
      towers = [],
      devices = [],
      logs = [],
      invitations = [];
  final Set<String> _failedPaths = {};
  String? invitationError;
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    if (mounted) {
      setState(() {
        loading = true;
        error = null;
      });
    }
    final api = context.read<AuthProvider>().api;
    int failures = 0;
    var invitationFailed = false;
    final failedPaths = <String>{};
    Future<List<dynamic>> safeGet(String path) async {
      try {
        return _asList(await api.get(path));
      } catch (e) {
        failures++;
        failedPaths.add(path);
        if (path == '/admin/invitations') invitationFailed = true;
        debugPrint('Distributor dashboard endpoint failed ($path): $e');
        return <dynamic>[];
      }
    }

    final r = await Future.wait([
      safeGet('/organisations'),
      safeGet('/builders'),
      safeGet('/societies'),
      safeGet('/projects'),
      safeGet('/towers'),
      safeGet('/devices'),
      safeGet('/audit-logs?limit=5'),
      safeGet('/admin/invitations'),
    ]);
    if (!mounted) return;
    setState(() {
      _failedPaths
        ..clear()
        ..addAll(failedPaths);
      orgs = r[0];
      builders = r[1];
      societies = r[2];
      projects = r[3];
      towers = r[4];
      devices = r[5];
      logs = r[6];
      invitations = r[7];
      invitationError = invitationFailed
          ? 'Administrator invitation data is unavailable.'
          : null;
      loading = false;
      if (failures == 8) error = 'Unable to load network metrics from the backend.';
    });
  }

  List<dynamic> _asList(dynamic response) {
    if (response is List) return response;
    if (response is Map) {
      final data = response['data'] ?? response['items'] ?? response['results'];
      if (data is List) return data;
    }
    return <dynamic>[];
  }

  int assigned() => devices
      .where((d) =>
          d is Map &&
          (d['assigned'] == true ||
              d['flatId'] != null ||
              d['locationLabel'] != null ||
              d['assignedTo'] != null))
      .length;

  String _countText(String path, int value) => _failedPaths.contains(path) ? '—' : '$value';

  Map<String, int> equipmentCategories() {
    final result = <String, int>{};
    for (final raw in devices) {
      final type = '${raw is Map ? raw['deviceType'] ?? raw['type'] ?? '' : ''}'
          .toLowerCase();
      final category = type.contains('booster')
          ? 'Booster Pumps'
          : type.contains('pump')
              ? 'Water Pumps'
              : type.contains('tank')
                  ? 'Water Tanks'
                  : type.contains('controller')
                      ? 'Controllers'
                      : type.contains('sensor')
                          ? 'Sensors'
                          : 'Unclassified';
      result[category] = (result[category] ?? 0) + 1;
    }
    return result;
  }

  int sumField(List<dynamic> values, String field) =>
      values.fold(0, (total, raw) {
        final value = raw is Map ? raw[field] : null;
        return total + (value is num ? value.toInt() : 0);
      });

  String activityText(Map raw) {
    final action = '${raw['actionType'] ?? ''}'.toUpperCase();
    final entity = '${raw['entityType'] ?? 'record'}'.replaceAll('_', ' ');
    final values = raw['updatedValues'];
    final name = values is Map
        ? values['name']?.toString() ?? values['email']?.toString()
        : null;
    final verb = switch (action) {
      'CREATE' => 'created',
      'UPDATE' => 'updated',
      'APPROVE' => 'approved',
      'REJECT' => 'rejected',
      'INVITE' || 'CREATE_INVITATION' => 'invited',
      'LOGIN' => 'signed in',
      'DEMO_ACTIVITY' => 'activity recorded',
      _ when action.isEmpty => 'activity recorded',
      _ => action.toLowerCase().replaceAll('_', ' '),
    };
    final label = entity.isEmpty ? 'Record' : '${entity[0].toUpperCase()}${entity.substring(1)}';
    return '$label${name == null ? '' : ' "$name"'} $verb';
  }

  String time(dynamic v) {
    final d = DateTime.tryParse('$v')?.toLocal();
    if (d == null) return '';
    final h = d.hour % 12 == 0 ? 12 : d.hour % 12;
    return "$h:${d.minute.toString().padLeft(2, '0')} ${d.hour >= 12 ? 'pm' : 'am'}";
  }

  void go(String key) => widget.onNavigateTab(key);

  void unavailable(String feature) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
          content: Text(
              '$feature is not available in the current distributor scope.')),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (loading) return const Center(child: CircularProgressIndicator());
    final brand = context.watch<BrandingProvider>();
    final name =
        brand.companyName.isEmpty ? 'Distributor Network' : brand.companyName;
    final a = assigned(), u = math.max(0, devices.length - a);
    return RefreshIndicator(
        onRefresh: load,
        child: LayoutBuilder(builder: (c, box) {
          final wide = box.maxWidth >= 1050;
          return SingleChildScrollView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.all(28),
              child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (error != null) _notice(error!),
                    row1(name, wide),
                    const SizedBox(height: 24),
                    metrics(a, u),
                    const SizedBox(height: 24),
                    row3(name, wide),
                    const SizedBox(height: 24),
                    row4(a, u, wide),
                    const SizedBox(height: 24),
                    portfolio(wide)
                  ]));
        }));
  }

  Widget row1(String n, bool w) => w
      ? SizedBox(
          height: 320,
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(flex: 8, child: SizedBox(height: 320, child: welcome(n))),
            const SizedBox(width: 20),
            Expanded(flex: 4, child: SizedBox(height: 248, child: quick()))
          ]))
      : Column(children: [welcome(n), const SizedBox(height: 18), quick()]);
  Widget welcome(String n) => _card(
      padding: const EdgeInsets.all(20),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                eyebrow('WHITE-LABELLED BMS NETWORK'),
                const SizedBox(height: 6),
                Row(children: [
                  Expanded(child: Text(n, style: h(22))),
                  IconButton(
                    tooltip: 'Refresh dashboard',
                    onPressed: loading ? null : load,
                    icon: const Icon(Icons.refresh),
                  ),
                ]),
                const Text(
                  'Distributor Control Centre',
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                    color: BmsColors.activeTeal,
                  ),
                ),
                const SizedBox(height: 8),
                const Text(
                  'Monitor your business network, manage partners and oversee equipment distribution from one connected workspace.',
                  maxLines: 3,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 13,
                    height: 1.4,
                    color: BmsColors.secondaryText,
                  ),
                ),
                const SizedBox(height: 12),
                Wrap(spacing: 10, runSpacing: 8, children: [
                  button('Explore Business Network', Icons.account_tree_outlined,
                      () => go('hierarchy')),
                  button('View Installed Equipment', Icons.sensors_outlined,
                      () => go('devices'),
                      outline: true)
                ]),
              ],
            ),
          ),
          const SizedBox(width: 16),
          const BuildingIllustration(
            variant: 0,
            width: 148,
            height: 136,
          ),
        ],
      ));
  Widget quick() => _card(
          padding: const EdgeInsets.all(16),
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Quick Actions', style: h(17)),
        const SizedBox(height: 10),
        GridView.count(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            crossAxisCount: 2,
            mainAxisSpacing: 8,
            crossAxisSpacing: 8,
            mainAxisExtent: 48,
            children: [
              action('Add Organisation', Icons.corporate_fare_outlined,
                  'organisations'),
              action('Add Builder', Icons.engineering_outlined, 'builders'),
              action('View Equipment', Icons.sensors_outlined, 'devices'),
              OutlinedButton.icon(
                onPressed: () => go('devices'),
                icon: const Icon(Icons.report_problem_outlined, size: 17),
                label: const Text('Report Equipment Issue',
                    style: TextStyle(fontSize: 12)),
                style: OutlinedButton.styleFrom(
                  foregroundColor: BmsColors.primaryText,
                  side: const BorderSide(color: BmsColors.border),
                  shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(8)),
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                ),
              ),
              action('Invite Admin', Icons.mail_outline, 'invitations'),
            ])
      ]));
  Widget action(String s, IconData i, String k) => OutlinedButton.icon(
      onPressed: () => go(k),
      icon: Icon(i, size: 17),
      label: Text(s,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(fontSize: 12)),
      style: OutlinedButton.styleFrom(
          foregroundColor: BmsColors.primaryText,
          side: const BorderSide(color: BmsColors.border),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
          padding: const EdgeInsets.symmetric(horizontal: 8)));
  Widget metrics(int a, int u) {
    final x = [
      (
        'Organisations',
        _countText('/organisations', orgs.length),
        _failedPaths.contains('/organisations') ? 'Data unavailable' : '${orgs.where((o) => o is Map && o['parentOrganisationId'] != null).length} sub-organisations',
        Icons.corporate_fare_outlined,
        'organisations'
      ),
      (
        'Builders',
        _countText('/builders', builders.length),
        _failedPaths.contains('/builders') ? 'Data unavailable' : '${builders.where((b) => b is Map && b['parentBuilderId'] != null).length} sub-builders',
        Icons.engineering_outlined,
        'builders'
      ),
      (
        'Societies',
        _countText('/societies', societies.length),
        _failedPaths.contains('/societies') || _failedPaths.contains('/projects') || _failedPaths.contains('/towers') ? 'Data unavailable' : '${projects.length} projects · ${towers.length} towers',
        Icons.apartment_outlined,
        'societies'
      ),
      (
        'Registered Equipment',
        _countText('/devices', devices.length),
        _failedPaths.contains('/devices') ? 'Data unavailable' : '$a assigned · $u unassigned',
        Icons.sensors_outlined,
        'devices'
      )
    ];
    return LayoutBuilder(
        builder: (context, box) => GridView.builder(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            itemCount: 4,
            gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: box.maxWidth >= 800
                    ? 4
                    : box.maxWidth >= 520
                        ? 2
                        : 1,
                crossAxisSpacing: 16,
                mainAxisSpacing: 16,
                mainAxisExtent: 160),
            itemBuilder: (c, i) {
              final z = x[i];
              return InkWell(
                  onTap: () => go(z.$5),
                  borderRadius: BorderRadius.circular(12),
                  child: _card(
                      padding: const EdgeInsets.all(10),
                      child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(children: [
                              iconBox(z.$4),
                              const Spacer(),
                              const Text('View',
                                  style: TextStyle(
                                      fontSize: 12,
                                      color: BmsColors.activeTeal))
                            ]),
                            Text(z.$1,
                                style: const TextStyle(
                                    fontFamily: 'Libre Franklin',
                                    fontSize: 13,
                                    fontWeight: FontWeight.w600)),
                            Text(z.$2, style: h(24)),
                            Text(z.$3,
                                style: const TextStyle(
                                    fontSize: 11,
                                    color: BmsColors.secondaryText))
                          ])));
            }));
  }

  Widget row3(String n, bool w) {
    final l = network(n), r = attention();
    return w
        ? Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(flex: 7, child: l),
            const SizedBox(width: 24),
            Expanded(flex: 5, child: r)
          ])
        : Column(children: [l, const SizedBox(height: 24), r]);
  }

  Widget network(String n) => _card(
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        title('Business Network Overview', 'Explore', () => go('hierarchy')),
        const SizedBox(height: 18),
        SizedBox(
            height: 210,
            child: CustomPaint(
                painter: _Lines(),
                child: Center(
                    child: Column(mainAxisSize: MainAxisSize.min, children: [
                  node(n, Colors.white, BmsColors.sidebarNavy),
                  const SizedBox(height: 26),
                  Row(children: [
                    Expanded(
                        child: node(
                            '${orgs.where((o) => o is Map && o['parentOrganisationId'] == null).length} Direct Organisations\n${orgs.where((o) => o is Map && o['parentOrganisationId'] != null).length} Sub-organisations',
                            const Color(0xFFCCFBF1),
                            BmsColors.activeTeal)),
                    const SizedBox(width: 8),
                    Expanded(
                        child: node(
                            '${builders.where((b) => b is Map && b['parentBuilderId'] == null).length} Direct Builders\n${builders.where((b) => b is Map && b['parentBuilderId'] != null).length} Sub-builders',
                            const Color(0xFFDBEAFE),
                            const Color(0xFF2563EB)))
                  ])
                ]))))
      ]));
  Widget node(String s, Color bg, Color fg) => Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
      decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: fg.withValues(alpha: .35))),
      child: Text(s,
          style:
              TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: fg),
          textAlign: TextAlign.center));
  Widget attention() => _card(
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        title('Attention Required', 'View all', () => go('activity')),
        const SizedBox(height: 12),
        attentionRow(Icons.mail_outline, 'Pending Administrator Invitations',
            'Awaiting response',
            invitationError == null
                ? invitations.where((x) {
                    if (x is! Map) return false;
                    final role = '${x['role']}'.toLowerCase();
                    final status = '${x['status']}'.toLowerCase();
                    return role.contains('admin') && status == 'pending';
                  }).length
                : null,
            const Color(0xFFDBEAFE)),
        attentionRow(
            Icons.sensors_outlined,
            'Unassigned Equipment',
            'Needs assignment',
            _failedPaths.contains('/devices') ? null : devices.length - assigned(),
            const Color(0xFFFEF3C7)),
        attentionRow(
            Icons.warning_amber_outlined,
            'Reported Infrastructure Issues',
            'Awaiting telemetry',
            null,
            BmsColors.errorBg)
      ]));
  Widget attentionRow(IconData i, String t, String sub, int? n, Color bg) =>
      Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Row(children: [
            iconBox(i, bg: bg),
            const SizedBox(width: 12),
            Expanded(
                child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                  Text(t,
                      style: const TextStyle(
                          fontSize: 13, fontWeight: FontWeight.w600)),
                  Text(sub,
                      style: const TextStyle(
                          fontSize: 12, color: BmsColors.secondaryText))
                ])),
            Text(n == null ? '—' : '$n', style: h(20))
          ]));
  Widget row4(int a, int u, bool w) {
    final l = equipment(a, u), r = activity();
    return w
        ? Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(flex: 7, child: l),
            const SizedBox(width: 24),
            Expanded(flex: 5, child: r)
          ])
        : Column(children: [l, const SizedBox(height: 24), r]);
  }

  Widget equipment(int a, int u) => _card(
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        title('Equipment Distribution', 'Inventory', () => go('devices')),
        const SizedBox(height: 16),
        Row(children: [
          SizedBox(
              width: 170,
              height: 170,
              child: CustomPaint(
                  painter: _Donut(a, u),
                  child: Center(
                      child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Text('${devices.length}', style: h(28)),
                    const Text('Total equipment',
                        style: TextStyle(
                            fontSize: 11, color: BmsColors.secondaryText))
                  ])))),
          const SizedBox(width: 24),
          Expanded(
              child: Column(children: [
            legend(BmsColors.activeTeal, 'Assigned (${_percent(a)}%)', a),
            legend(const Color(0xFFCBD5E1), 'Unassigned (${_percent(u)}%)', u),
            const Divider(height: 18),
            ...equipmentCategories().entries.map((entry) =>
                legend(const Color(0xFF94A3B8), entry.key, entry.value)),
            if (devices.isEmpty)
              const Text('No equipment categories are available.',
                  style:
                      TextStyle(fontSize: 12, color: BmsColors.secondaryText)),
            const SizedBox(height: 8),
            const Text('Awaiting hardware telemetry connection.',
                style: TextStyle(fontSize: 12, color: BmsColors.secondaryText))
          ]))
        ])
      ]));
  int _percent(int value) =>
      devices.isEmpty ? 0 : (value * 100 / devices.length).round();
  Widget legend(Color c, String s, int n) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(children: [
        Container(
            width: 10,
            height: 10,
            decoration: BoxDecoration(color: c, shape: BoxShape.circle)),
        const SizedBox(width: 8),
        Expanded(child: Text(s, style: const TextStyle(fontSize: 13))),
        Text('$n', style: const TextStyle(fontWeight: FontWeight.w600))
      ]));
  Widget activity() => _card(
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        title('Recent Activity', 'View all', () => go('activity')),
        const SizedBox(height: 12),
        if (logs.isEmpty)
          const Text('No recent network activity.',
              style: TextStyle(fontSize: 12, color: BmsColors.secondaryText)),
        ...logs.take(5).map((l) {
          final m = l as Map;
          return Padding(
              padding: const EdgeInsets.symmetric(vertical: 7),
              child:
                  Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Icon(Icons.circle, size: 9, color: BmsColors.activeTeal),
                const SizedBox(width: 10),
                Expanded(
                    child: Text(activityText(m),
                        style: const TextStyle(fontSize: 13))),
                Text(time(m['createdAt']),
                    style: const TextStyle(
                        fontSize: 11, color: BmsColors.secondaryText))
              ]));
        })
      ]));
  Widget portfolio(bool w) {
    final a = portfolioCard(
            'Organisations Portfolio',
            Icons.corporate_fare_outlined,
            _countText('/organisations', orgs.length),
            'organisations',
            const Color(0xFFCCFBF1)),
        b = portfolioCard('Builders Portfolio', Icons.engineering_outlined,
            _countText('/builders', builders.length), 'builders', const Color(0xFFDBEAFE));
    return w
        ? Row(children: [
            Expanded(child: a),
            const SizedBox(width: 24),
            Expanded(child: b)
          ])
        : Column(children: [a, const SizedBox(height: 24), b]);
  }

  Widget portfolioCard(String t, IconData i, String n, String k, Color bg) =>
      _card(
          child: Row(children: [
        Container(
            width: 110,
            height: 100,
            decoration: BoxDecoration(
                color: bg, borderRadius: BorderRadius.circular(10)),
            child: Icon(i, size: 54, color: BmsColors.activeTeal)),
        const SizedBox(width: 20),
        Expanded(
            child:
                Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(t, style: h(18)),
          Text(n, style: h(28)),
          Text(
              '${k == 'organisations' ? orgs.where((o) => o is Map && o['parentOrganisationId'] != null).length : builders.where((b) => b is Map && b['parentBuilderId'] != null).length} sub-entities · ${k == 'organisations' ? societies.where((s) => s is Map && s['organisationId'] != null && s['builderId'] == null).length : societies.where((s) => s is Map && s['builderId'] != null).length} properties',
              style: const TextStyle(
                  fontSize: 12, color: BmsColors.secondaryText)),
          Text(
              '${k == 'organisations' ? devices.where((d) => d is Map && d['organisationId'] != null && d['builderId'] == null && (d['assigned'] == true || d['flatId'] != null || d['locationLabel'] != null)).length : devices.where((d) => d is Map && d['builderId'] != null && (d['assigned'] == true || d['flatId'] != null || d['locationLabel'] != null)).length} assigned equipment',
              style: const TextStyle(
                  fontSize: 12, color: BmsColors.secondaryText)),
          TextButton(
              onPressed: () => go(k), child: const Text('View Directory'))
        ]))
      ]));
  Widget title(String s, String a, VoidCallback f) => Row(children: [
        Expanded(child: Text(s, style: h(18))),
        TextButton(
            onPressed: f,
            child: Text(a,
                style:
                    const TextStyle(fontSize: 12, color: BmsColors.activeTeal)))
      ]);
  Widget button(String s, IconData i, VoidCallback f, {bool outline = false}) =>
      FilledButton.icon(
          onPressed: f,
          icon: Icon(i, size: 16),
          label: Text(s, style: const TextStyle(fontSize: 12)),
          style: FilledButton.styleFrom(
              backgroundColor: outline ? Colors.white : BmsColors.activeTeal,
              foregroundColor: outline ? BmsColors.primaryText : Colors.white,
              side: outline ? const BorderSide(color: BmsColors.border) : null,
              shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(8)),
              padding:
                  const EdgeInsets.symmetric(horizontal: 14, vertical: 12)));
  Widget eyebrow(String s) => Text(s,
      style: const TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w700,
          letterSpacing: 1.1,
          color: BmsColors.activeTeal));
  TextStyle h(double s) => TextStyle(
      fontFamily: 'Libre Franklin',
      fontSize: s,
      fontWeight: FontWeight.w700,
      color: BmsColors.primaryText);
  Widget iconBox(IconData i, {Color? bg}) => Container(
      width: 34,
      height: 34,
      decoration: BoxDecoration(
          color: bg ?? const Color(0xFFCCFBF1),
          borderRadius: BorderRadius.circular(8)),
      child: Icon(i, size: 19, color: BmsColors.activeTeal));
  Widget _card(
          {required Widget child,
          EdgeInsets padding = const EdgeInsets.all(24)}) =>
      Container(
          padding: padding,
          decoration: BoxDecoration(
              color: BmsColors.cardBg,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: BmsColors.border),
              boxShadow: [
                BoxShadow(
                    color: BmsColors.sidebarNavy.withValues(alpha: .05),
                    offset: const Offset(0, 1),
                    blurRadius: 3),
                BoxShadow(
                    color: BmsColors.sidebarNavy.withValues(alpha: .03),
                    offset: const Offset(0, 6),
                    blurRadius: 16)
              ]),
          child: child);
  Widget _notice(String s) => Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Text(s,
          style: const TextStyle(color: BmsColors.errorText, fontSize: 13)));
}

class _Lines extends CustomPainter {
  @override
  void paint(Canvas c, Size s) {
    final p = Paint()
      ..color = BmsColors.border
      ..strokeWidth = 2;
    final x = s.width / 2;
    c.drawLine(Offset(x, s.height * .25), Offset(x, s.height * .52), p);
    c.drawLine(
        Offset(x, s.height * .52), Offset(s.width * .25, s.height * .75), p);
    c.drawLine(
        Offset(x, s.height * .52), Offset(s.width * .75, s.height * .75), p);
  }

  @override
  bool shouldRepaint(covariant CustomPainter old) => false;
}

class _Donut extends CustomPainter {
  final int a, u;
  _Donut(this.a, this.u);
  @override
  void paint(Canvas c, Size s) {
    final t = (a + u) == 0 ? 1 : a + u;
    final r = s.shortestSide / 2 - 13;
    final q =
        Rect.fromCircle(center: Offset(s.width / 2, s.height / 2), radius: r);
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 18;
    p.color = BmsColors.activeTeal;
    c.drawArc(q, -math.pi / 2, math.pi * 2 * a / t, false, p);
    p.color = const Color(0xFFCBD5E1);
    c.drawArc(
        q, -math.pi / 2 + math.pi * 2 * a / t, math.pi * 2 * u / t, false, p);
  }

  @override
  bool shouldRepaint(covariant _Donut o) => o.a != a || o.u != u;
}
