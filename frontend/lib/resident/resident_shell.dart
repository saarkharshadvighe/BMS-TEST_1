import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../providers/auth_provider.dart';
import '../providers/branding_provider.dart';
import 'resident_home_screen.dart';
import 'resident_report_screen.dart';
import 'resident_theme.dart';
import 'resident_water_screen.dart';
import 'water/water_data_source.dart';
import 'water/water_snapshot.dart';
import 'widgets/resident_nav.dart';

/// Resident app brand: the distributor's name inside a distributor network,
/// otherwise "SAARK Living".
String residentBrandName(BrandingProvider branding) {
  final company = branding.companyName.trim();
  return branding.distributorId != null && company.isNotEmpty ? company : 'SAARK Living';
}

/// The resident (SAARK Living) app: Home, Water, Issues, Profile tabs and the
/// Report an issue page. Complaints, membership and notices use the real
/// APIs; water readings come from the provided [WaterDataSource].
class ResidentShell extends StatefulWidget {
  const ResidentShell({super.key, this.launcher, this.now});

  /// Opens tel: links (url_launcher by default; replaced in widget tests).
  final Future<bool> Function(Uri uri)? launcher;
  final DateTime Function()? now;

  @override
  State<ResidentShell> createState() => _ResidentShellState();
}

class _ResidentShellState extends State<ResidentShell> {
  int _tab = 0;
  bool _loading = true;
  Map<String, dynamic>? _membership;
  List<Map<String, dynamic>> _complaints = [];
  List<Map<String, dynamic>> _notices = [];
  final _water = ValueNotifier<WaterSnapshot?>(null);
  WaterSnapshot? get _snapshot => _water.value;
  String? _seenNotice;
  String? get _latestNotice => _notices.isEmpty ? null :
      (_notices.first['id'] ?? _notices.first['publishedAt'] ?? _notices.first['title'])?.toString();
  StreamSubscription<WaterSnapshot>? _waterSub;
  String? _watching;

  WaterDataSource? get _source => Provider.of<WaterDataSource?>(context, listen: false);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _waterSub?.cancel();
    _water.dispose();
    super.dispose();
  }

  Map<String, dynamic>? get _assignment {
    final auth = context.read<AuthProvider>();
    final id = auth.workspace?['assignmentId'];
    for (final a in auth.assignments.whereType<Map>()) {
      if (a['role'] == 'viewer' && (id == null || a['id'] == id)) return Map<String, dynamic>.from(a);
    }
    return null;
  }

  List<Map<String, dynamic>> _maps(dynamic v) =>
      v is List ? v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList() : <Map<String, dynamic>>[];

  Future<dynamic> _safe(Future<dynamic> f) async {
    try {
      return await f;
    } catch (_) {
      return null; // a missing piece is hidden, never faked
    }
  }

  Future<void> _load() async {
    if (!mounted) return;
    final api = context.read<AuthProvider>().api;
    final membership = await _safe(api.get('/residential/my-membership'));
    if (!mounted) return;
    final m = membership is Map ? Map<String, dynamic>.from(membership) : null;
    final societyId = (m?['societyId'] ?? _assignment?['societyId'])?.toString();
    final towerId = (m?['towerId'] ?? _assignment?['towerId'])?.toString();
    final results = await Future.wait([
      _safe(api.get('/complaints')),
      societyId == null ? Future.value(null) : _safe(api.get('/notices?societyId=${Uri.encodeQueryComponent(societyId)}')),
    ]);
    if (!mounted) return;
    final complaints = _maps(results[0])
      ..sort((a, b) => (b['createdAt']?.toString() ?? '').compareTo(a['createdAt']?.toString() ?? ''));
    setState(() {
      _membership = m;
      _complaints = complaints;
      _notices = _maps(results[1]);
      _loading = false;
    });
    _watchWater(societyId, towerId);
  }

  void _watchWater(String? societyId, String? towerId) {
    final source = _source;
    if (source == null || societyId == null || towerId == null) return;
    final key = '$societyId/$towerId';
    if (_watching == key) return;
    _watching = key;
    _waterSub?.cancel();
    _waterSub = source.watch(societyId, towerId).listen((s) {
      if (mounted) setState(() => _water.value = s);
    });
  }

  String get _firstName {
    final user = context.read<AuthProvider>().user;
    final full = (user?['fullName'] ?? user?['username'] ?? '').toString().trim();
    return full.isEmpty ? 'there' : full.split(RegExp(r'\s+')).first;
  }

  String get _societyName => (_membership?['societyName'] ?? '').toString().replaceAll('-', '').trim().isEmpty
      ? 'your society'
      : _membership!['societyName'].toString();

  String get _placeLine {
    final m = _membership;
    if (m == null) return '';
    String? clean(dynamic v) => v == null || v.toString().trim().isEmpty || v.toString() == '-' ? null : v.toString();
    final flat = clean(m['flatNumber']);
    return [clean(m['societyName']), clean(m['towerName']), if (flat != null) 'Flat $flat'].whereType<String>().join(' · ');
  }

  Future<void> _openReport(Color accent) async {
    final sent = await Navigator.of(context).push<bool>(MaterialPageRoute(
      builder: (_) => ValueListenableBuilder<WaterSnapshot?>(
        valueListenable: _water,
        builder: (_, reading, child) => ResidentReportScreen(
          societyName: _societyName,
          accent: accent,
          snapshot: reading,
          isDemo: _source?.isDemo ?? false,
          latestReading: () => _water.value,
          towerName: _membership?['towerName']?.toString(),
        ),
      ),
    ));
    if (sent == true && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Sent to $_societyName. You can follow it in Issues.')));
      setState(() => _tab = 2);
      await _load();
    }
  }

  Future<void> _call(String number) async {
    final uri = Uri(scheme: 'tel', path: number.replaceAll(RegExp(r'[^0-9+]'), ''));
    final ok = await (widget.launcher ?? launchUrl)(uri);
    if (!ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Could not start a call. The society office number is $number.')));
    }
  }

  void _openNotices() {
    setState(() => _seenNotice = _latestNotice);
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(RSpace.side, 0, RSpace.side, 20),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Notices', style: RType.style(20, FontWeight.w700, RColors.ink)),
            const SizedBox(height: 12),
            if (_notices.isEmpty)
              Text('No notices from your society right now.', style: RType.style(14, FontWeight.w500, RColors.muted))
            else
              Flexible(
                child: ListView.separated(
                  shrinkWrap: true,
                  itemCount: _notices.length,
                  separatorBuilder: (_, __) => const Divider(height: 20),
                  itemBuilder: (_, i) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(_notices[i]['title']?.toString() ?? 'Notice', style: RType.style(15, FontWeight.w700, RColors.ink)),
                    const SizedBox(height: 4),
                    Text(_notices[i]['body']?.toString() ?? '', style: RType.style(14, FontWeight.w500, RColors.muted)),
                  ]),
                ),
              ),
          ]),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final branding = context.watch<BrandingProvider>();
    final accent = residentAccent(branding.primaryColor);
    final dark = _tab == 1;
    final isDemo = _source?.isDemo ?? false;
    final contact = _membership?['societyContactNumber']?.toString();

    Widget body;
    if (_loading) {
      body = const Center(child: CircularProgressIndicator());
    } else {
      body = switch (_tab) {
        1 => ResidentWaterScreen(
            snapshot: _snapshot,
            isDemo: isDemo,
            towerName: _membership?['towerName']?.toString(),
            onBack: () => setState(() => _tab = 0),
          ),
        2 => _IssuesTab(complaints: _complaints, accent: accent, onReport: () => _openReport(accent), onRefresh: _load),
        3 => _ProfileTab(membership: _membership, accent: accent),
        _ => ResidentHomeScreen(
            brandName: residentBrandName(branding),
            accent: accent,
            firstName: _firstName,
            placeLine: _placeLine,
            snapshot: _snapshot,
            isDemo: isDemo,
            complaints: _complaints,
            notices: _notices,
            unread: _latestNotice != _seenNotice,
            contactNumber: contact,
            onCall: contact == null ? null : () => _call(contact),
            onOpenWater: () => setState(() => _tab = 1),
            onReport: () => _openReport(accent),
            onOpenIssues: () => setState(() => _tab = 2),
            onOpenNotices: _openNotices,
            now: widget.now,
          ),
      };
    }

    return Scaffold(
      backgroundColor: dark ? RColors.iotDark : RColors.pageBg,
      extendBody: true,
      body: SafeArea(bottom: false, child: body),
      bottomNavigationBar: ResidentNavBar(index: _tab, accent: accent, dark: dark, onSelect: (i) => setState(() => _tab = i)),
    );
  }
}

class _IssuesTab extends StatelessWidget {
  const _IssuesTab({required this.complaints, required this.accent, required this.onReport, required this.onRefresh});

  final List<Map<String, dynamic>> complaints;
  final Color accent;
  final VoidCallback onReport;
  final Future<void> Function() onRefresh;

  @override
  Widget build(BuildContext context) => RefreshIndicator(
        onRefresh: onRefresh,
        child: ListView(
          key: const Key('resident-issues'),
          padding: const EdgeInsets.fromLTRB(RSpace.side, 16, RSpace.side, 110),
          children: [
            Row(children: [
              Expanded(child: Text('My issues', style: RType.style(24, FontWeight.w700, RColors.ink))),
              FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: accent, minimumSize: const Size(RSpace.touch, RSpace.touch)),
                onPressed: onReport,
                icon: const Icon(Icons.add, size: 18),
                label: const Text('Report'),
              ),
            ]),
            const SizedBox(height: RSpace.gap),
            if (complaints.isEmpty)
              Text('You have not reported any issues.', style: RType.style(14, FontWeight.w500, RColors.muted))
            else
              for (final c in complaints) ...[
                Container(
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(color: RColors.card, borderRadius: BorderRadius.circular(RSpace.cardRadius)),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      Expanded(child: Text(c['category']?.toString() ?? 'Issue', style: RType.style(16, FontWeight.w700, RColors.ink))),
                      ComplaintStatusChip(status: c['status']?.toString(), accent: accent),
                    ]),
                    if (c['location'] != null) ...[
                      const SizedBox(height: 2),
                      Text(c['location'].toString(), style: RType.style(12, FontWeight.w500, RColors.muted)),
                    ],
                    const SizedBox(height: 12),
                    if (c['status'] != 'Rejected') ComplaintProgress(status: c['status']?.toString(), accent: accent),
                    if ((c['description']?.toString() ?? '').isNotEmpty) ...[
                      const SizedBox(height: 10),
                      Text(c['description'].toString(), style: RType.style(13, FontWeight.w500, RColors.muted)),
                    ],
                  ]),
                ),
                const SizedBox(height: 12),
              ],
          ],
        ),
      );
}

class _ProfileTab extends StatelessWidget {
  const _ProfileTab({required this.membership, required this.accent});

  final Map<String, dynamic>? membership;
  final Color accent;

  Widget _row(String label, String? value) {
    if (value == null || value.trim().isEmpty || value == '-') return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SizedBox(width: 110, child: Text(label, style: RType.style(14, FontWeight.w500, RColors.muted))),
        Expanded(child: Text(value, style: RType.style(14, FontWeight.w600, RColors.ink))),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final m = membership;
    Widget card(String title, List<Widget> rows) => Container(
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(color: RColors.card, borderRadius: BorderRadius.circular(RSpace.cardRadius)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: RType.style(16, FontWeight.w700, RColors.ink)),
            const SizedBox(height: 4),
            ...rows,
          ]),
        );
    return ListView(
      key: const Key('resident-profile'),
      padding: const EdgeInsets.fromLTRB(RSpace.side, 16, RSpace.side, 110),
      children: [
        Text('Profile', style: RType.style(24, FontWeight.w700, RColors.ink)),
        const SizedBox(height: RSpace.gap),
        card('My household', [
          _row('Society', m?['societyName']?.toString()),
          _row('Tower', m?['towerName']?.toString()),
          _row('Flat', m?['flatNumber']?.toString()),
          _row('You are', m?['residentType']?.toString()),
          _row('Membership', m?['status']?.toString()),
        ]),
        const SizedBox(height: RSpace.gap),
        card('Account', [
          _row('Name', (auth.user?['fullName'] ?? auth.user?['username'])?.toString()),
          _row('Email', auth.user?['email']?.toString()),
        ]),
        const SizedBox(height: 24),
        SizedBox(
          height: 52,
          child: OutlinedButton.icon(
            key: const Key('resident-logout'),
            style: OutlinedButton.styleFrom(foregroundColor: RColors.alert, side: const BorderSide(color: RColors.alert)),
            onPressed: auth.logout,
            icon: const Icon(Icons.logout),
            label: const Text('Log out'),
          ),
        ),
      ],
    );
  }
}
