import 'package:flutter/material.dart';

import '../resident_theme.dart';

/// Floating bottom navigation (Home, Water, Issues, Profile). Light on Home /
/// Issues / Profile, dark on the Water screen.
class ResidentNavBar extends StatelessWidget {
  const ResidentNavBar({super.key, required this.index, required this.onSelect, required this.accent, this.dark = false});

  final int index;
  final ValueChanged<int> onSelect;
  final Color accent;
  final bool dark;

  /// Visible bar (6 + 52 + 6) plus its 12 px bottom margin, without the
  /// device's safe-area inset.
  static const height = 76.0;

  static const items = <(String, IconData)>[
    ('Home', Icons.home_outlined),
    ('Water', Icons.water_drop_outlined),
    ('Issues', Icons.report_problem_outlined),
    ('Profile', Icons.person_outline),
  ];

  @override
  Widget build(BuildContext context) {
    final bg = dark ? RColors.darkCard : Colors.white;
    final idle = dark ? RColors.darkMuted : RColors.muted;
    final active = dark ? RColors.flow : accent;
    return SafeArea(
      top: false,
      minimum: const EdgeInsets.fromLTRB(RSpace.side, 0, RSpace.side, 12),
      child: Container(
        key: const Key('resident-nav'),
        padding: const EdgeInsets.all(6),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(22),
          border: dark ? Border.all(color: RColors.darkBorder) : null,
          boxShadow: dark ? null : const [BoxShadow(color: Color(0x1A0F1F1C), blurRadius: 18, offset: Offset(0, 6))],
        ),
        child: Row(children: [
          for (var i = 0; i < items.length; i++)
            Expanded(
              child: Semantics(
                button: true,
                selected: i == index,
                label: items[i].$1,
                onTap: () => onSelect(i),
                excludeSemantics: true,
                child: InkWell(
                  key: Key('resident-nav-${items[i].$1.toLowerCase()}'),
                  borderRadius: BorderRadius.circular(16),
                  onTap: () => onSelect(i),
                  child: AnimatedContainer(
                    duration: reduceMotion(context) ? Duration.zero : const Duration(milliseconds: 200),
                    constraints: const BoxConstraints(minHeight: 52),
                    decoration: BoxDecoration(
                      color: i == index ? active.withValues(alpha: dark ? 0.16 : 0.12) : Colors.transparent,
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: Column(mainAxisSize: MainAxisSize.min, mainAxisAlignment: MainAxisAlignment.center, children: [
                      Icon(items[i].$2, size: 22, color: i == index ? active : idle),
                      const SizedBox(height: 2),
                      Text(items[i].$1, style: RType.style(11, i == index ? FontWeight.w700 : FontWeight.w500, i == index ? active : idle)),
                    ]),
                  ),
                ),
              ),
            ),
        ]),
      ),
    );
  }
}

/// Bottom padding for a scroll view under the floating nav: nav height + 24 px
/// + the safe-area inset, so the last card can scroll fully above the nav.
/// Inside the resident Scaffold (extendBody) the body's bottom padding already
/// holds the measured nav height including the inset; the larger value wins.
double residentNavClearance(BuildContext context) {
  final measured = MediaQuery.paddingOf(context).bottom;
  final estimated = ResidentNavBar.height + MediaQuery.viewPaddingOf(context).bottom;
  return (measured > estimated ? measured : estimated) + 24;
}

/// Complaint progress stage: 0 Raised, 1 Assigned, 2 In progress, 3 Resolved.
int complaintStage(String? status) => switch (status) {
      'Assigned' || 'Under review' => 1,
      'In progress' || 'In Progress' || 'Escalated' => 2,
      'Resolved' || 'Verified' || 'Closed' => 3,
      _ => 0,
    };

bool complaintOpen(Map c) => !const {'Resolved', 'Verified', 'Closed', 'Rejected'}.contains(c['status']);

const complaintStages = ['Raised', 'Assigned', 'In progress', 'Resolved'];

Color complaintColor(String? status, Color accent) => switch (complaintStage(status)) {
      0 => RColors.alert,
      1 => accent,
      2 => RColors.amber,
      _ => RColors.green,
    };

/// Status chip used on the issue cards.
class ComplaintStatusChip extends StatelessWidget {
  const ComplaintStatusChip({super.key, required this.status, required this.accent});

  final String? status;
  final Color accent;

  @override
  Widget build(BuildContext context) {
    final color = complaintColor(status, accent);
    final label = status == 'Rejected' ? 'Rejected' : complaintStages[complaintStage(status)];
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(color: color.withValues(alpha: 0.06), borderRadius: BorderRadius.circular(999)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Container(width: 7, height: 7, decoration: BoxDecoration(color: color, shape: BoxShape.circle)),
        const SizedBox(width: 6),
        Text(label, style: RType.style(12, FontWeight.w600, color)),
      ]),
    );
  }
}

/// Four-segment progress (Raised, Assigned, In progress, Resolved).
class ComplaintProgress extends StatelessWidget {
  const ComplaintProgress({super.key, required this.status, required this.accent});

  final String? status;
  final Color accent;

  @override
  Widget build(BuildContext context) {
    final stage = complaintStage(status);
    final color = complaintColor(status, accent);
    return Semantics(
      label: 'Progress: ${complaintStages[stage]}',
      excludeSemantics: true,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          for (var i = 0; i < 4; i++) ...[
            if (i > 0) const SizedBox(width: 4),
            Expanded(
              child: Container(
                height: 6,
                decoration: BoxDecoration(
                  color: i <= stage ? color : const Color(0xFFDDE3E1),
                  borderRadius: BorderRadius.circular(3),
                ),
              ),
            ),
          ],
        ]),
        const SizedBox(height: 6),
        Row(children: [
          for (var i = 0; i < 4; i++)
            Expanded(
              child: Text(
                complaintStages[i],
                textAlign: i == 0 ? TextAlign.left : (i == 3 ? TextAlign.right : TextAlign.center),
                style: RType.style(10, i == stage ? FontWeight.w700 : FontWeight.w500, i == stage ? RColors.ink : RColors.muted),
              ),
            ),
        ]),
      ]),
    );
  }
}
