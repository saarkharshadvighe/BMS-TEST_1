import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import '../resident_api.dart';
import '../resident_theme.dart';
import 'resident_water_page.dart';

/// Resident home: their society, tower and flat, a water summary for their tower,
/// their open issues and the society's notices. Each part loads on its own; a part
/// that fails to load is shown as unavailable, never with made-up values.
class ResidentDashboardPage extends StatefulWidget {
  const ResidentDashboardPage({
    super.key,
    required this.membership,
    required this.api,
    required this.onOpenWater,
    required this.onOpenIssues,
  });

  final ResidentMembership? membership;
  final ResidentApi api;
  final VoidCallback onOpenWater;
  final VoidCallback onOpenIssues;

  @override
  State<ResidentDashboardPage> createState() => _ResidentDashboardPageState();
}

class _ResidentDashboardPageState extends State<ResidentDashboardPage> {
  ResidentTanks? _tanks;
  bool _tanksFailed = false;
  List<ResidentIssue>? _issues;
  List<Map<String, dynamic>>? _notices;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final societyId = widget.membership?.societyId;
    await Future.wait([
      widget.api.tanks().then((v) {
        if (mounted) setState(() => _tanks = v);
      }).catchError((_) {
        if (mounted) setState(() => _tanksFailed = true);
      }),
      widget.api.issues().then((v) {
        if (mounted) setState(() => _issues = v);
      }).catchError((_) {
        if (mounted) setState(() => _issues = const []);
      }),
      if (societyId != null)
        widget.api.notices(societyId).then((v) {
          if (mounted) setState(() => _notices = v);
        }).catchError((_) {
          if (mounted) setState(() => _notices = const []);
        }),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final m = widget.membership;
    final user = context.watch<AuthProvider>().user;
    final email = user?['email']?.toString();
    final name = (user?['fullName'] ?? '').toString().trim();
    final open = _issues?.where((i) => residentIssueStatusLabel(i.status) != 'Resolved' && residentIssueStatusLabel(i.status) != 'Rejected').length;

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(RSpace.side),
        children: [
          Text(name.isEmpty ? 'Welcome home' : 'Welcome, ${name.split(RegExp(r'\s+')).first}',
              style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: RColors.ink)),
          const SizedBox(height: 4),
          const Text('Your home at a glance', style: TextStyle(color: RColors.muted)),
          const SizedBox(height: RSpace.gap),
          Wrap(
            spacing: RSpace.gap,
            runSpacing: RSpace.gap,
            children: [
              _InfoTile(icon: Icons.apartment, label: 'Society', value: m?.societyName),
              _InfoTile(icon: Icons.domain, label: 'Tower / Building', value: m?.towerName),
              _InfoTile(icon: Icons.door_front_door_outlined, label: 'Flat', value: m?.flatNumber),
              _InfoTile(icon: Icons.mail_outline, label: 'Email', value: email),
              _InfoTile(icon: Icons.badge_outlined, label: 'Resident type', value: m?.residentType),
            ],
          ),
          const SizedBox(height: 24),
          _SectionHeader(title: 'Water levels', action: 'View all', onAction: widget.onOpenWater),
          const SizedBox(height: 8),
          if (_tanksFailed)
            const _Muted('Water levels are unavailable right now.')
          else if (_tanks == null)
            const LinearProgressIndicator()
          else if (_tanks!.tanks.isEmpty)
            const _Muted('No water tanks are connected for your tower yet.')
          else
            Wrap(
              spacing: RSpace.gap,
              runSpacing: RSpace.gap,
              children: [for (final t in _tanks!.tanks.take(3)) ResidentTankCard(tank: t, width: 280)],
            ),
          const SizedBox(height: 24),
          _SectionHeader(title: 'My issues', action: 'Report an issue', onAction: widget.onOpenIssues),
          const SizedBox(height: 8),
          if (_issues == null)
            const LinearProgressIndicator()
          else
            _Muted(_issues!.isEmpty
                ? 'You have not reported any issues.'
                : '$open open of ${_issues!.length} reported'),
          const SizedBox(height: 24),
          const _SectionHeader(title: 'Society notices'),
          const SizedBox(height: 8),
          if (m?.societyId != null && _notices == null)
            const LinearProgressIndicator()
          else if ((_notices ?? const []).isEmpty)
            const _Muted('No notices from your society.')
          else
            for (final n in _notices!.take(3))
              Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: ListTile(
                  leading: const Icon(Icons.campaign_outlined, color: RColors.teal),
                  title: Text('${n['title'] ?? 'Notice'}'),
                  subtitle: (n['content'] ?? n['message'] ?? n['body']) == null
                      ? null
                      : Text('${n['content'] ?? n['message'] ?? n['body']}', maxLines: 2, overflow: TextOverflow.ellipsis),
                ),
              ),
        ],
      ),
    );
  }
}

class _InfoTile extends StatelessWidget {
  const _InfoTile({required this.icon, required this.label, required this.value});
  final IconData icon;
  final String label;
  final String? value;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 220,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(RSpace.cardRadius),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Row(
        children: [
          Icon(icon, color: RColors.teal),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: const TextStyle(color: RColors.muted, fontSize: 12)),
                Text(value ?? '—',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontWeight: FontWeight.w700, color: RColors.ink)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _SectionHeader extends StatelessWidget {
  const _SectionHeader({required this.title, this.action, this.onAction});
  final String title;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Expanded(child: Text(title, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: RColors.ink))),
        if (action != null) TextButton(onPressed: onAction, child: Text(action!)),
      ],
    );
  }
}

class _Muted extends StatelessWidget {
  const _Muted(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Text(text, style: const TextStyle(color: RColors.muted));
}
