import 'package:flutter/material.dart';

/// Shared visual kit for the redesigned Distributor directory pages
/// (approved reference: "Bajaj Industries BMS dashboard redesign.pdf").
///
/// Every component here is presentation only: screens pass real records from
/// the existing scoped API. Nothing in this file fetches or invents data.
class DpColors {
  static const pageBg = Color(0xFFF3F4F6);
  static const card = Colors.white;
  static const border = Color(0xFFE5E7EB);
  static const rowDivider = Color(0xFFF1F2F4);
  static const tableHeader = Color(0xFFF9FAFB);
  static const text = Color(0xFF111827);
  static const muted = Color(0xFF6B7280);
  static const faint = Color(0xFF9CA3AF);
  static const teal = Color(0xFF0F766E);
  static const tealSoft = Color(0xFFE6F4F1);
  static const green = Color(0xFF16A34A);
  static const indigo = Color(0xFF6366F1);
  static const indigoSoft = Color(0xFFEEF0FF);
  static const sky = Color(0xFF0EA5E9);
  static const amber = Color(0xFFF59E0B);
  static const amberSoft = Color(0xFFFEF3E2);
  static const grey = Color(0xFF9CA3AF);
  static const red = Color(0xFFDC2626);
  static const navy = Color(0xFF0B1220);
  static const tabsBg = Color(0xFFEEF0F3);
}

const _mono = TextStyle(fontFamily: 'monospace', fontFamilyFallback: ['Courier New', 'Roboto Mono'], fontSize: 12.5, color: Color(0xFF374151));

/// Page frame: eyebrow, title, subtitle, header actions, then content.
class DpPage extends StatelessWidget {
  final String eyebrow;
  final String title;
  final String subtitle;
  final List<Widget> actions;
  final List<Widget> children;
  const DpPage({super.key, required this.eyebrow, required this.title, required this.subtitle, this.actions = const [], required this.children});

  @override
  Widget build(BuildContext context) {
    // Material (not a bare ColoredBox) so text fields and ink work even when
    // a page is opened as its own route outside a Scaffold.
    return Material(
      color: DpColors.pageBg,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(28, 26, 28, 32),
        children: [
          Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Container(width: 16, height: 2, color: DpColors.teal),
                  const SizedBox(width: 8),
                  Text(eyebrow.toUpperCase(), style: const TextStyle(fontSize: 11, letterSpacing: 1.1, fontWeight: FontWeight.w700, color: DpColors.teal)),
                ]),
                const SizedBox(height: 8),
                Text(title, style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: DpColors.text, letterSpacing: -0.4)),
                const SizedBox(height: 4),
                Text(subtitle, style: const TextStyle(fontSize: 13.5, color: DpColors.muted)),
              ]),
            ),
            if (actions.isNotEmpty) ...[
              const SizedBox(width: 16),
              Wrap(spacing: 10, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: actions),
            ],
          ]),
          const SizedBox(height: 22),
          ...children,
        ],
      ),
    );
  }
}

/// Square outlined refresh button used in every page header.
class DpRefreshButton extends StatelessWidget {
  final VoidCallback? onPressed;
  const DpRefreshButton({super.key, this.onPressed});
  @override
  Widget build(BuildContext context) => Tooltip(
        message: 'Refresh',
        child: SizedBox(
          width: 40,
          height: 40,
          child: OutlinedButton(
            onPressed: onPressed,
            style: OutlinedButton.styleFrom(
              padding: EdgeInsets.zero,
              backgroundColor: Colors.white,
              side: const BorderSide(color: DpColors.border),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
            ),
            child: const Icon(Icons.refresh, size: 18, color: Color(0xFF374151)),
          ),
        ),
      );
}

/// Primary teal header action ("Add Society", "Invite Administrator" ...).
class DpPrimaryButton extends StatelessWidget {
  final String label;
  final IconData icon;
  final VoidCallback? onPressed;
  final String? disabledReason;
  const DpPrimaryButton({super.key, required this.label, required this.icon, this.onPressed, this.disabledReason});
  @override
  Widget build(BuildContext context) {
    final button = SizedBox(
      height: 40,
      child: FilledButton.icon(
        onPressed: onPressed,
        icon: Icon(icon, size: 17),
        label: Text(label, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
        style: FilledButton.styleFrom(
          backgroundColor: DpColors.teal,
          disabledBackgroundColor: const Color(0xFFCBD5E1),
          padding: const EdgeInsets.symmetric(horizontal: 18),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
        ),
      ),
    );
    if (onPressed == null && disabledReason != null) return Tooltip(message: disabledReason!, child: button);
    return button;
  }
}

/// Summary card: label, coloured dot, large value, progress bar.
/// [value] null renders "—" (unavailable), never a false zero.
class DpSummaryCard extends StatelessWidget {
  final String label;
  final int? value;
  final Color color;
  final double? progress; // 0..1; null hides the filled part
  final String? valueText;
  const DpSummaryCard({super.key, required this.label, required this.value, required this.color, this.progress, this.valueText});
  @override
  Widget build(BuildContext context) {
    final p = (progress ?? 0).clamp(0.0, 1.0);
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
      decoration: BoxDecoration(color: DpColors.card, borderRadius: BorderRadius.circular(14), border: Border.all(color: DpColors.border)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, color: Color(0xFF4B5563)))),
          Container(width: 7, height: 7, decoration: BoxDecoration(color: color, shape: BoxShape.circle)),
        ]),
        const SizedBox(height: 6),
        Text(valueText ?? (value == null ? '—' : '$value'), style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: DpColors.text, height: 1.1)),
        const SizedBox(height: 12),
        ClipRRect(
          borderRadius: BorderRadius.circular(4),
          child: SizedBox(
            height: 4,
            child: Stack(children: [
              Container(color: const Color(0xFFEEF0F3)),
              FractionallySizedBox(widthFactor: p, child: Container(color: color)),
            ]),
          ),
        ),
      ]),
    );
  }
}

/// Lays summary cards in one row (wrapping to two columns when narrow).
class DpSummaryRow extends StatelessWidget {
  final List<Widget> cards;
  const DpSummaryRow({super.key, required this.cards});
  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, c) {
        if (c.maxWidth >= 640) {
          return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            for (var i = 0; i < cards.length; i++) ...[
              if (i > 0) const SizedBox(width: 12),
              Expanded(child: cards[i]),
            ],
          ]);
        }
        final w = (c.maxWidth - 12) / 2;
        return Wrap(spacing: 12, runSpacing: 12, children: [for (final card in cards) SizedBox(width: w, child: card)]);
      });
}

/// Search box matching the reference (white, 40 px, rounded 10).
class DpSearchField extends StatelessWidget {
  final String hint;
  final ValueChanged<String> onChanged;
  final Key? fieldKey;
  const DpSearchField({super.key, required this.hint, required this.onChanged, this.fieldKey});
  @override
  Widget build(BuildContext context) => SizedBox(
        height: 40,
        child: TextField(
          key: fieldKey,
          onChanged: onChanged,
          style: const TextStyle(fontSize: 13.5),
          decoration: InputDecoration(
            hintText: hint,
            hintStyle: const TextStyle(fontSize: 13.5, color: DpColors.faint),
            prefixIcon: const Icon(Icons.search, size: 18, color: DpColors.muted),
            filled: true,
            fillColor: Colors.white,
            contentPadding: EdgeInsets.zero,
            enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: DpColors.border)),
            focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: DpColors.teal)),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
          ),
        ),
      );
}

class DpOption<T> {
  final T? value;
  final String label;
  const DpOption(this.value, this.label);
}

/// "Label  Value ▾" dropdown box. Uses a popup menu so long names never
/// overflow the filter bar (the old DropdownButtonFormField overflowed).
class DpDropdown<T> extends StatelessWidget {
  final String label;
  final T? value;
  final List<DpOption<T>> options;
  final ValueChanged<T?> onChanged;
  final double maxValueWidth;
  final Key? boxKey;
  const DpDropdown({super.key, required this.label, required this.value, required this.options, required this.onChanged, this.maxValueWidth = 170, this.boxKey});

  @override
  Widget build(BuildContext context) {
    final current = options.where((o) => o.value == value).map((o) => o.label).firstOrNull ?? (options.isEmpty ? '—' : options.first.label);
    return PopupMenuButton<int>(
      key: boxKey,
      tooltip: label,
      position: PopupMenuPosition.under,
      constraints: const BoxConstraints(minWidth: 200, maxWidth: 340, maxHeight: 380),
      onSelected: (i) => onChanged(options[i].value),
      itemBuilder: (_) => [
        for (var i = 0; i < options.length; i++)
          PopupMenuItem<int>(value: i, height: 38, child: Text(options[i].label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, fontWeight: options[i].value == value ? FontWeight.w700 : FontWeight.w400))),
      ],
      child: Container(
        height: 40,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(10), border: Border.all(color: DpColors.border)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Text(label, style: const TextStyle(fontSize: 13, color: DpColors.muted)),
          const SizedBox(width: 8),
          ConstrainedBox(
            constraints: BoxConstraints(maxWidth: maxValueWidth),
            child: Text(current, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: DpColors.text)),
          ),
          const SizedBox(width: 2),
          const Icon(Icons.keyboard_arrow_down, size: 18, color: DpColors.text),
        ]),
      ),
    );
  }
}

class DpTab {
  final String key;
  final String label;
  final int? count;
  const DpTab(this.key, this.label, [this.count]);
}

/// Segmented filter tabs with counts (All 9 | Active 5 | Inactive 0).
class DpFilterTabs extends StatelessWidget {
  final List<DpTab> tabs;
  final String selected;
  final ValueChanged<String> onChanged;
  const DpFilterTabs({super.key, required this.tabs, required this.selected, required this.onChanged});
  @override
  Widget build(BuildContext context) => Container(
        height: 40,
        padding: const EdgeInsets.all(3),
        decoration: BoxDecoration(color: DpColors.tabsBg, borderRadius: BorderRadius.circular(10)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          for (final t in tabs)
            GestureDetector(
              key: ValueKey('dp-tab-${t.key}'),
              onTap: () => onChanged(t.key),
              child: MouseRegion(
                cursor: SystemMouseCursors.click,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  alignment: Alignment.center,
                  decoration: t.key == selected
                      ? BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(8), boxShadow: const [BoxShadow(color: Color(0x14000000), blurRadius: 3, offset: Offset(0, 1))])
                      : null,
                  child: Row(mainAxisSize: MainAxisSize.min, children: [
                    Text(t.label, style: TextStyle(fontSize: 12.5, fontWeight: t.key == selected ? FontWeight.w700 : FontWeight.w500, color: t.key == selected ? DpColors.text : const Color(0xFF4B5563))),
                    if (t.count != null) ...[
                      const SizedBox(width: 5),
                      Text('${t.count}', style: const TextStyle(fontSize: 11, color: DpColors.muted)),
                    ],
                  ]),
                ),
              ),
            ),
        ]),
      );
}

/// Filter bar: search expands on wide screens, everything wraps when narrow.
class DpFilterBar extends StatelessWidget {
  final Widget search;
  final List<Widget> filters;
  final double searchMinWidth;
  const DpFilterBar({super.key, required this.search, this.filters = const [], this.searchMinWidth = 240});
  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, c) {
        if (c.maxWidth >= 700) {
          // The search box always keeps [searchMinWidth]; the filter group gets
          // the rest and scrolls sideways instead of overflowing when crowded.
          return Row(children: [
            Expanded(child: search),
            if (filters.isNotEmpty)
              ConstrainedBox(
                constraints: BoxConstraints(maxWidth: c.maxWidth - searchMinWidth),
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(mainAxisSize: MainAxisSize.min, children: [for (final f in filters) ...[const SizedBox(width: 12), f]]),
                ),
              ),
          ]);
        }
        return Wrap(spacing: 12, runSpacing: 10, children: [SizedBox(width: c.maxWidth, child: search), ...filters]);
      });
}

class DpColumn {
  final String label;
  final int flex;
  final double? width; // fixed width wins over flex
  final TextAlign align;
  const DpColumn(this.label, {this.flex = 1, this.width, this.align = TextAlign.left});
}

/// Card table: title + "Showing x of y", header row, compact 52 px rows.
/// Scrolls horizontally only when the viewport is narrower than [minWidth].
class DpTableCard extends StatelessWidget {
  final String title;
  final int shown;
  final int total;
  final List<DpColumn> columns;
  final List<List<Widget>> rows;
  final double minWidth;
  final Widget? empty;
  final List<VoidCallback?>? onRowTap;
  const DpTableCard({super.key, required this.title, required this.shown, required this.total, required this.columns, required this.rows, this.minWidth = 760, this.empty, this.onRowTap});

  Alignment _align(TextAlign a) => a == TextAlign.right ? Alignment.centerRight : a == TextAlign.center ? Alignment.center : Alignment.centerLeft;

  Widget _cells(List<Widget> cells, {bool header = false}) => Row(children: [
        for (var i = 0; i < columns.length; i++)
          _sized(columns[i], Align(alignment: _align(columns[i].align), child: i < cells.length ? cells[i] : const SizedBox())),
      ]);

  // Fixed-width cells (actions, counts) scale down rather than overflow.
  Widget _sized(DpColumn c, Widget child) => c.width != null
      ? SizedBox(width: c.width, child: Padding(padding: const EdgeInsets.symmetric(horizontal: 8), child: FittedBox(fit: BoxFit.scaleDown, alignment: _align(c.align), child: child)))
      : Expanded(flex: c.flex, child: Padding(padding: const EdgeInsets.symmetric(horizontal: 8), child: child));

  @override
  Widget build(BuildContext context) {
    final table = Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Container(
        height: 38,
        color: DpColors.tableHeader,
        padding: const EdgeInsets.symmetric(horizontal: 10),
        child: _cells([for (final c in columns) Text(c.label, textAlign: c.align, style: const TextStyle(fontSize: 12, color: DpColors.muted, fontWeight: FontWeight.w500))], header: true),
      ),
      if (rows.isEmpty)
        Padding(padding: const EdgeInsets.symmetric(vertical: 36), child: empty ?? const DpEmpty(message: 'No records match the current filters.'))
      else
        for (var r = 0; r < rows.length; r++)
          Material(
            color: Colors.white,
            child: InkWell(
              onTap: onRowTap == null || r >= onRowTap!.length ? null : onRowTap![r],
              child: Container(
                constraints: const BoxConstraints(minHeight: 52),
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                decoration: const BoxDecoration(border: Border(top: BorderSide(color: DpColors.rowDivider))),
                child: _cells(rows[r]),
              ),
            ),
          ),
    ]);
    return Container(
      decoration: BoxDecoration(color: DpColors.card, borderRadius: BorderRadius.circular(14), border: Border.all(color: DpColors.border)),
      clipBehavior: Clip.antiAlias,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(18, 14, 18, 12),
          child: Row(children: [
            Expanded(child: Text(title, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: DpColors.text))),
            Text('Showing $shown of $total', style: const TextStyle(fontSize: 12.5, color: DpColors.muted)),
          ]),
        ),
        LayoutBuilder(builder: (context, c) {
          if (c.maxWidth >= minWidth) return table;
          return _HorizontalTableScroll(width: minWidth, child: table);
        }),
      ]),
    );
  }
}

/// Intentional sideways scrolling for wide tables on narrow viewports, with
/// its own controller so the visible scrollbar never depends on a primary one.
class _HorizontalTableScroll extends StatefulWidget {
  final double width;
  final Widget child;
  const _HorizontalTableScroll({required this.width, required this.child});
  @override
  State<_HorizontalTableScroll> createState() => _HorizontalTableScrollState();
}

class _HorizontalTableScrollState extends State<_HorizontalTableScroll> {
  final _controller = ScrollController();
  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scrollbar(
        controller: _controller,
        thumbVisibility: true,
        child: SingleChildScrollView(
          controller: _controller,
          scrollDirection: Axis.horizontal,
          child: Padding(padding: const EdgeInsets.only(bottom: 10), child: SizedBox(width: widget.width, child: widget.child)),
        ),
      );
}

/// Icon tile + title + subtitle cell (projects, societies, equipment).
class DpEntityCell extends StatelessWidget {
  final IconData icon;
  final String title;
  final String? subtitle;
  final Color tileBg;
  final Color tileFg;
  final VoidCallback? onTitleTap;
  final bool monoSubtitle;
  /// Optional widget after the subtitle (e.g. a Copy button for a code).
  final Widget? subtitleTrailing;
  const DpEntityCell({super.key, required this.icon, required this.title, this.subtitle, this.tileBg = DpColors.tealSoft, this.tileFg = DpColors.teal, this.onTitleTap, this.monoSubtitle = false, this.subtitleTrailing});
  @override
  Widget build(BuildContext context) {
    final titleText = Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: DpColors.text));
    return Row(children: [
      Container(width: 32, height: 32, decoration: BoxDecoration(color: tileBg, borderRadius: BorderRadius.circular(8)), child: Icon(icon, size: 16, color: tileFg)),
      const SizedBox(width: 12),
      Flexible(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
          onTitleTap == null ? titleText : MouseRegion(cursor: SystemMouseCursors.click, child: GestureDetector(onTap: onTitleTap, child: titleText)),
          if (subtitle != null && subtitle!.isNotEmpty)
            Row(mainAxisSize: MainAxisSize.min, children: [
              Flexible(child: Text(subtitle!, maxLines: 1, overflow: TextOverflow.ellipsis, style: monoSubtitle ? _mono.copyWith(fontSize: 11.5, color: DpColors.muted) : const TextStyle(fontSize: 12, color: DpColors.muted))),
              if (subtitleTrailing != null) subtitleTrailing!,
            ]),
        ]),
      ),
    ]);
  }
}

/// Initials avatar + name + email cell (residents, users, invitations).
class DpPersonCell extends StatelessWidget {
  final String name;
  final String? subtitle;
  final Color avatarBg;
  final Color avatarFg;
  const DpPersonCell({super.key, required this.name, this.subtitle, this.avatarBg = DpColors.tealSoft, this.avatarFg = DpColors.teal});
  @override
  Widget build(BuildContext context) => Row(children: [
        CircleAvatar(radius: 16, backgroundColor: avatarBg, child: Text(dpInitials(name), style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: avatarFg))),
        const SizedBox(width: 12),
        Flexible(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: DpColors.text)),
            if (subtitle != null && subtitle!.isNotEmpty) Text(subtitle!, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: DpColors.muted)),
          ]),
        ),
      ]);
}

String dpInitials(String name) {
  final parts = name.trim().split(RegExp(r'[\s@._-]+')).where((p) => p.isNotEmpty).toList();
  if (parts.isEmpty) return '?';
  if (parts.length == 1) return parts.first.substring(0, 1).toUpperCase();
  return (parts[0].substring(0, 1) + parts[1].substring(0, 1)).toUpperCase();
}

/// Monospace text (codes, Slave IDs, shortened record IDs).
class DpMono extends StatelessWidget {
  final String text;
  const DpMono(this.text, {super.key});
  @override
  Widget build(BuildContext context) => Text(text, maxLines: 1, overflow: TextOverflow.ellipsis, style: _mono);
}

/// "6da746ee…0379" style shortening used only when no readable name exists.
String dpShortId(Object? id) {
  final s = id?.toString() ?? '';
  if (s.isEmpty) return '—';
  if (s.length <= 13) return s;
  return '${s.substring(0, 8)}…${s.substring(s.length - 4)}';
}

enum DpTone { success, warning, danger, neutral, info, indigo }

/// Rounded status pill with a leading dot ("● Active").
class DpStatusPill extends StatelessWidget {
  final String label;
  final DpTone tone;
  final bool dot;
  const DpStatusPill(this.label, {super.key, this.tone = DpTone.neutral, this.dot = true});

  static (Color, Color) colors(DpTone tone) => switch (tone) {
        DpTone.success => (const Color(0xFFE7F6EC), const Color(0xFF15803D)),
        DpTone.warning => (DpColors.amberSoft, const Color(0xFFB45309)),
        DpTone.danger => (const Color(0xFFFDECEC), const Color(0xFFB91C1C)),
        DpTone.info => (const Color(0xFFE0F2FE), const Color(0xFF0369A1)),
        DpTone.indigo => (DpColors.indigoSoft, const Color(0xFF4338CA)),
        DpTone.neutral => (const Color(0xFFF1F2F4), const Color(0xFF4B5563)),
      };

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = colors(tone);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(999)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        if (dot) ...[Container(width: 5, height: 5, decoration: BoxDecoration(color: fg, shape: BoxShape.circle)), const SizedBox(width: 6)],
        Flexible(child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: fg))),
      ]),
    );
  }
}

/// Plain rounded chip without a dot (roles, Society Head names).
class DpChip extends StatelessWidget {
  final String label;
  final DpTone tone;
  const DpChip(this.label, {super.key, this.tone = DpTone.neutral});
  @override
  Widget build(BuildContext context) => DpStatusPill(label, tone: tone, dot: false);
}

/// Compact muted icon action (view / edit / revoke ...).
class DpIconAction extends StatelessWidget {
  final IconData icon;
  final String tooltip;
  final VoidCallback? onPressed;
  final Color? color;
  const DpIconAction({super.key, required this.icon, required this.tooltip, this.onPressed, this.color});
  @override
  Widget build(BuildContext context) => IconButton(
        tooltip: tooltip,
        onPressed: onPressed,
        icon: Icon(icon, size: 18),
        color: color ?? const Color(0xFF4B5563),
        visualDensity: VisualDensity.compact,
        constraints: const BoxConstraints.tightFor(width: 34, height: 34),
        padding: EdgeInsets.zero,
        splashRadius: 18,
      );
}

/// Outlined compact row button ("Replace head", "Appoint head").
ButtonStyle dpRowButtonStyle() => FilledButton.styleFrom(
      backgroundColor: Colors.white,
      foregroundColor: DpColors.text,
      disabledBackgroundColor: const Color(0xFFF9FAFB),
      disabledForegroundColor: DpColors.muted,
      side: const BorderSide(color: DpColors.border),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 0),
      minimumSize: const Size(0, 34),
      textStyle: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
    );

class DpEmpty extends StatelessWidget {
  final String message;
  final IconData icon;
  const DpEmpty({super.key, required this.message, this.icon = Icons.inbox_outlined});
  @override
  Widget build(BuildContext context) => Center(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Icon(icon, size: 30, color: DpColors.faint),
          const SizedBox(height: 8),
          Text(message, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, color: DpColors.muted)),
        ]),
      );
}

class DpLoading extends StatelessWidget {
  const DpLoading({super.key});
  @override
  Widget build(BuildContext context) => const Padding(padding: EdgeInsets.symmetric(vertical: 60), child: Center(child: CircularProgressIndicator(strokeWidth: 2.5)));
}

/// Error state with a retry action.
class DpError extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;
  const DpError({super.key, required this.message, required this.onRetry});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(24),
        decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14), border: Border.all(color: DpColors.border)),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          const Icon(Icons.cloud_off_outlined, size: 30, color: DpColors.red),
          const SizedBox(height: 8),
          Text(message, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, color: Color(0xFF374151))),
          const SizedBox(height: 10),
          OutlinedButton.icon(onPressed: onRetry, icon: const Icon(Icons.refresh, size: 16), label: const Text('Retry')),
        ]),
      );
}

/// Read-only key/value dialog used by every "View" action.
Future<void> dpShowDetails(BuildContext context, {required String title, String? subtitle, required List<(String, String?)> rows, List<Widget> actions = const []}) {
  return showDialog<void>(
    context: context,
    builder: (ctx) => AlertDialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(title, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
        if (subtitle != null) Text(subtitle, style: const TextStyle(fontSize: 12.5, color: DpColors.muted)),
      ]),
      content: SizedBox(
        width: 460,
        child: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            for (final (k, v) in rows)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 5),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  SizedBox(width: 150, child: Text(k, style: const TextStyle(fontSize: 12.5, color: DpColors.muted))),
                  Expanded(child: SelectableText(v == null || v.trim().isEmpty ? '—' : v, style: const TextStyle(fontSize: 13, color: DpColors.text))),
                ]),
              ),
          ]),
        ),
      ),
      actions: [...actions, TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close'))],
    ),
  );
}

/// Consistent timestamp label: "14 Dec 2026, 12:13:12 UTC".
String dpTimestamp(Object? raw) {
  if (raw == null) return '—';
  final parsed = DateTime.tryParse(raw.toString());
  if (parsed == null) return raw.toString();
  final t = parsed.toUtc();
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  String two(int v) => v.toString().padLeft(2, '0');
  return '${t.day} ${months[t.month - 1]} ${t.year}, ${two(t.hour)}:${two(t.minute)}:${two(t.second)} UTC';
}

String dpTitleCase(String? raw) {
  final s = (raw ?? '').replaceAll('_', ' ').trim();
  if (s.isEmpty) return '';
  return s[0].toUpperCase() + s.substring(1);
}

void dpSnack(BuildContext context, String message, {bool error = false}) {
  ScaffoldMessenger.maybeOf(context)?.showSnackBar(SnackBar(content: Text(message), backgroundColor: error ? const Color(0xFFB91C1C) : null));
}

/// Standard confirmation for consequential actions.
Future<bool> dpConfirm(BuildContext context, {required String title, required String message, String confirmLabel = 'Confirm', bool destructive = false}) async {
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(title),
      content: SizedBox(width: 420, child: Text(message)),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: destructive ? const Color(0xFFB91C1C) : DpColors.teal),
          onPressed: () => Navigator.pop(ctx, true),
          child: Text(confirmLabel),
        ),
      ],
    ),
  );
  return ok == true;
}
