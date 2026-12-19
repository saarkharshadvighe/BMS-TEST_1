import 'package:flutter/material.dart';

import 'resident_theme.dart';
import 'water/water_snapshot.dart';
import 'widgets/resident_nav.dart';
import 'widgets/water_visuals.dart';

String greetingFor(DateTime now) => now.hour < 12
    ? 'Good morning'
    : now.hour < 17
        ? 'Good afternoon'
        : 'Good evening';

/// Resident Home (light): brand + bell, greeting, the live water hero card,
/// Report / Call buttons, the latest open issue and the latest notice.
class ResidentHomeScreen extends StatelessWidget {
  const ResidentHomeScreen({
    super.key,
    required this.brandName,
    required this.accent,
    required this.firstName,
    required this.placeLine,
    required this.snapshot,
    required this.isDemo,
    required this.complaints,
    required this.notices,
    required this.unread,
    required this.onOpenWater,
    required this.onReport,
    required this.onOpenIssues,
    required this.onOpenNotices,
    this.contactNumber,
    this.onCall,
    this.now,
  });

  final bool unread;
  final String brandName;
  final Color accent;
  final String firstName;
  final String placeLine;
  final WaterSnapshot? snapshot;
  final bool isDemo;
  final List<Map<String, dynamic>> complaints;
  final List<Map<String, dynamic>> notices;
  final String? contactNumber;
  final VoidCallback onOpenWater;
  final VoidCallback onReport;
  final VoidCallback onOpenIssues;
  final VoidCallback onOpenNotices;
  final VoidCallback? onCall;
  final DateTime Function()? now;

  @override
  Widget build(BuildContext context) {
    final openIssue = complaints.where(complaintOpen).cast<Map<String, dynamic>?>().firstWhere((_) => true, orElse: () => null);
    final notice = notices.isEmpty ? null : notices.first;
    final hasCall = contactNumber != null && contactNumber!.trim().isNotEmpty && onCall != null;

    return ListView(
      key: const Key('resident-home'),
      padding: EdgeInsets.fromLTRB(RSpace.side, 12, RSpace.side, residentNavClearance(context)),
      children: [
        // Brand chip + bell.
        Row(children: [
          Container(
            width: 36,
            height: 36,
            decoration: BoxDecoration(color: RColors.iotDark, borderRadius: BorderRadius.circular(10)),
            child: const Icon(Icons.water_drop, color: RColors.flow, size: 20),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(brandName,
                key: const Key('resident-brand'),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: RType.style(16, FontWeight.w700, RColors.ink)),
          ),
          _BellButton(unread: unread, onPressed: onOpenNotices),
        ]),
        const SizedBox(height: 20),
        Text('${greetingFor((now ?? DateTime.now)())}, $firstName',
            key: const Key('resident-greeting'), style: RType.style(26, FontWeight.w700, RColors.ink, height: 1.2)),
        if (placeLine.isNotEmpty) ...[
          const SizedBox(height: 4),
          Text(placeLine, style: RType.style(14, FontWeight.w500, RColors.muted)),
        ],
        const SizedBox(height: RSpace.gap),
        if (snapshot != null && snapshot!.toJson().isNotEmpty) ...[
          _HeroCard(snapshot: snapshot!, onTap: onOpenWater),
          if (isDemo)
            Padding(
              padding: const EdgeInsets.only(top: 6, left: 4),
              child: Text('Demo readings', key: const Key('water-demo-label'), style: RType.style(12, FontWeight.w500, RColors.muted)),
            ),
          const SizedBox(height: RSpace.gap),
        ],
        Row(children: [
          Expanded(
            child: _BigButton(
              key: const Key('home-report'),
              label: 'Report an issue',
              icon: Icons.report_problem_outlined,
              filled: true,
              accent: accent,
              onPressed: onReport,
            ),
          ),
          if (hasCall) ...[
            const SizedBox(width: 12),
            Expanded(
              child: _BigButton(
                key: const Key('home-call'),
                label: 'Call society office',
                icon: Icons.call_outlined,
                filled: false,
                accent: accent,
                onPressed: onCall!,
              ),
            ),
          ],
        ]),
        if (openIssue != null) ...[
          const SizedBox(height: RSpace.gap),
          _OpenIssueCard(issue: openIssue, accent: accent, onTap: onOpenIssues),
        ],
        if (notice != null) ...[
          const SizedBox(height: RSpace.gap),
          _NoticeLine(notice: notice, accent: accent, onAll: onOpenNotices),
        ],
      ],
    );
  }
}

class _BellButton extends StatelessWidget {
  const _BellButton({required this.unread, required this.onPressed});

  final bool unread;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        label: unread ? 'Notices, unread' : 'Notices',
        container: true,
        onTap: onPressed,
        excludeSemantics: true,
        child: Material(
          color: Colors.white,
          shape: const CircleBorder(),
          child: InkWell(
            key: const Key('home-bell'),
            customBorder: const CircleBorder(),
            onTap: onPressed,
            child: SizedBox(
              width: RSpace.touch,
              height: RSpace.touch,
              child: Stack(alignment: Alignment.center, children: [
                const Icon(Icons.notifications_none, color: RColors.ink, size: 22),
                if (unread)
                  Positioned(
                    top: 11,
                    right: 12,
                    child: Container(
                      key: const Key('home-bell-dot'),
                      width: 8,
                      height: 8,
                      decoration: BoxDecoration(color: RColors.alert, shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 1.5)),
                    ),
                  ),
              ]),
            ),
          ),
        ),
      );
}

class _HeroCard extends StatelessWidget {
  const _HeroCard({required this.snapshot, required this.onTap});

  final WaterSnapshot snapshot;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final s = snapshot;
    final running = s.pumps?.any((p) => p.status == PumpStatus.running) ?? false;
    final live = s.isLive == true;
    final title = live ? 'Your water, live' : 'Your water';
    final flowing = live && running;

    final nodes = <Widget>[];
    void addNode(Widget node) {
      if (nodes.isNotEmpty) {
        nodes.add(Expanded(child: Padding(padding: const EdgeInsets.only(bottom: 22), child: FlowLine(active: flowing))));
      }
      nodes.add(node);
    }

    if (s.sumpPercent != null) {
      addNode(_Node(
        label: 'Sump',
        child: TankGauge(
          width: 40,
          height: 50,
          radius: 8,
          percent: s.sumpPercent!,
          water: RColors.waterHome,
          semanticsLabel: 'Sump ${formatPercent(s.sumpPercent!)} percent',
          label: Text('${formatPercent(s.sumpPercent!)}%', style: RType.style(11, FontWeight.w700, Colors.white)),
        ),
      ));
    }
    if (s.pumps?.any((p) => p.status != null) == true) {
      addNode(_Node(
        label: 'Pump',
        child: Semantics(label: running ? 'Pump running' : 'Pump not running', child: Impeller(running: running && live, size: 46)),
      ));
    }
    if (s.towerTankPercent != null) {
      addNode(_Node(
        label: 'Tower tank',
        width: 80,
        child: TankGauge(
          key: const Key('home-tower-tank'),
          width: 80,
          height: 100,
          percent: s.towerTankPercent!,
          water: RColors.waterHome,
          semanticsLabel: 'Tower tank ${formatPercent(s.towerTankPercent!)} percent',
          label: Text('${formatPercent(s.towerTankPercent!)}%', style: RType.style(20, FontWeight.w700, Colors.white)),
        ),
      ));
    }
    if (nodes.isNotEmpty) {
      addNode(_Node(
        label: 'Your flat',
        child: Container(
          width: 46,
          height: 46,
          decoration: const BoxDecoration(color: Color(0xFFE6F4F1), shape: BoxShape.circle),
          child: const Icon(Icons.home_outlined, color: RColors.iotDark, size: 24),
        ),
      ));
    }

    final tiles = <Widget>[
      if (s.pressureBar != null) _MiniStat(key: const Key('stat-pressure'), label: 'Pressure', value: '${s.pressureBar!.toStringAsFixed(1)} bar'),
      if (s.supplyUntil != null) _MiniStat(key: const Key('stat-supply'), label: 'Supply till', value: formatClock(s.supplyUntil!)),
      if (s.flatUsageTodayLitres != null) _MiniStat(key: const Key('stat-today'), label: 'Today', value: '${formatLitres(s.flatUsageTodayLitres!)} L'),
    ];

    return Semantics(
      button: true,
      explicitChildNodes: true,
      label: '$title. Open water details',
      child: Material(
        color: RColors.iotDark,
        borderRadius: BorderRadius.circular(RSpace.heroRadius),
        child: InkWell(
          key: const Key('home-hero'),
          borderRadius: BorderRadius.circular(RSpace.heroRadius),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Expanded(child: Text(title, style: RType.style(16, FontWeight.w700, Colors.white))),
                if (s.isLive != null) Flexible(child: LiveStatus(isLive: live, lastSeen: s.lastSeen)),
              ]),
              if (nodes.isNotEmpty) ...[
                const SizedBox(height: 18),
                Row(crossAxisAlignment: CrossAxisAlignment.end, children: nodes),
              ],
              if (tiles.isNotEmpty) ...[
                const SizedBox(height: 18),
                Row(children: [
                  for (var i = 0; i < tiles.length; i++) ...[
                    if (i > 0) const SizedBox(width: 8),
                    Expanded(child: tiles[i]),
                  ],
                ]),
              ],
            ]),
          ),
        ),
      ),
    );
  }
}

class _Node extends StatelessWidget {
  const _Node({required this.label, required this.child, this.width = 54});

  final String label;
  final Widget child;
  final double width;

  @override
  Widget build(BuildContext context) => SizedBox(
        // Fixed width so labels never push the row past 360 px screens.
        width: width,
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          child,
          const SizedBox(height: 8),
          FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(label, maxLines: 1, style: RType.style(10, FontWeight.w600, RColors.darkMuted)),
          ),
        ]),
      );
}

class _MiniStat extends StatelessWidget {
  const _MiniStat({super.key, required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
        decoration: BoxDecoration(
          color: RColors.darkCard,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: RColors.darkBorder),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: RType.style(11, FontWeight.w500, RColors.darkMuted)),
          const SizedBox(height: 4),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(value, style: RType.style(15, FontWeight.w700, Colors.white)),
          ),
        ]),
      );
}

class _BigButton extends StatelessWidget {
  const _BigButton({super.key, required this.label, required this.icon, required this.filled, required this.accent, required this.onPressed});

  final String label;
  final IconData icon;
  final bool filled;
  final Color accent;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final fg = filled ? Colors.white : RColors.ink;
    return Material(
      color: filled ? accent : Colors.white,
      borderRadius: BorderRadius.circular(18),
      child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: onPressed,
        child: Container(
          constraints: const BoxConstraints(minHeight: 64),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: filled ? null : BoxDecoration(borderRadius: BorderRadius.circular(18), border: Border.all(color: const Color(0xFFDDE3E1))),
          child: Row(children: [
            Icon(icon, color: filled ? Colors.white : accent, size: 22),
            const SizedBox(width: 10),
            Expanded(child: Text(label, style: RType.style(15, FontWeight.w700, fg))),
          ]),
        ),
      ),
    );
  }
}

class _OpenIssueCard extends StatelessWidget {
  const _OpenIssueCard({required this.issue, required this.accent, required this.onTap});

  final Map<String, dynamic> issue;
  final Color accent;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final status = issue['status']?.toString();
    final detail = issue['description']?.toString() ?? '';
    return Material(
      color: RColors.card,
      borderRadius: BorderRadius.circular(RSpace.cardRadius),
      child: InkWell(
        key: const Key('home-open-issue'),
        borderRadius: BorderRadius.circular(RSpace.cardRadius),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(18),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Expanded(
                child: Text('Open issue', style: RType.style(13, FontWeight.w600, RColors.muted)),
              ),
              ComplaintStatusChip(status: status, accent: accent),
            ]),
            const SizedBox(height: 6),
            Text(issue['category']?.toString() ?? 'Issue', style: RType.style(17, FontWeight.w700, RColors.ink)),
            const SizedBox(height: 12),
            ComplaintProgress(status: status, accent: accent),
            if (detail.isNotEmpty) ...[
              const SizedBox(height: 10),
              Text(detail, maxLines: 1, overflow: TextOverflow.ellipsis, style: RType.style(13, FontWeight.w500, RColors.muted)),
            ],
          ]),
        ),
      ),
    );
  }
}

class _NoticeLine extends StatelessWidget {
  const _NoticeLine({required this.notice, required this.accent, required this.onAll});

  final Map<String, dynamic> notice;
  final Color accent;
  final VoidCallback onAll;

  @override
  Widget build(BuildContext context) => Container(
        key: const Key('home-notice'),
        padding: const EdgeInsets.fromLTRB(16, 6, 6, 6),
        decoration: BoxDecoration(color: RColors.card, borderRadius: BorderRadius.circular(RSpace.cardRadius)),
        child: Row(children: [
          Icon(Icons.campaign_outlined, color: accent, size: 20),
          const SizedBox(width: 10),
          Expanded(
            child: Text(notice['title']?.toString() ?? 'Notice',
                maxLines: 1, overflow: TextOverflow.ellipsis, style: RType.style(14, FontWeight.w600, RColors.ink)),
          ),
          TextButton(
            style: TextButton.styleFrom(minimumSize: const Size(RSpace.touch, RSpace.touch), foregroundColor: accent),
            onPressed: onAll,
            child: Text('All notices', style: RType.style(13, FontWeight.w700, accent)),
          ),
        ]),
      );
}
