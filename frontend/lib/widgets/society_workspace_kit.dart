import 'package:flutter/material.dart';

/// Visual tokens and building blocks for the Distributor-context Society
/// workspace (approved Stitch references, 2026-12-15).
///
/// Fonts: Libre Franklin / Source Sans 3 / Source Code Pro are requested by
/// family name. They are not bundled in this repository, so Flutter falls back
/// to its default sans/mono fonts until the font files are added to
/// `pubspec.yaml` under these family names.
class SwColors {
  static const sidebar = Color(0xFF0D1C31);
  static const sidebarSelected = Color(0xFF1B2B44);
  static const sidebarText = Color(0xFFC9D3E3);
  static const canvas = Color(0xFFF0F3FF);
  static const primary = Color(0xFF005C55);
  static const accent = Color(0xFF0D9488);
  static const card = Color(0xFFFFFFFF);
  static const border = Color(0xFFCBD5E1);
  static const divider = Color(0xFFE2E8F0);
  static const subtle = Color(0xFFF8FAFC);
  static const text = Color(0xFF142337);
  static const textSecondary = Color(0xFF64748B);
  static const success = Color(0xFF15803D);
  static const successBg = Color(0xFFDCFCE7);
  static const warning = Color(0xFFB45309);
  static const warningBg = Color(0xFFFEF3C7);
  static const error = Color(0xFFBA1A1A);
  static const errorBg = Color(0xFFFCE8E8);
  static const neutral = Color(0xFF475569);
  static const neutralBg = Color(0xFFE2E8F0);
  static const info = Color(0xFF1D4ED8);
  static const infoBg = Color(0xFFDBEAFE);
  static const selectedBg = Color(0xFF99F6E4);
}

class SwText {
  static const heading = 'Libre Franklin';
  static const body = 'Source Sans 3';
  static const mono = 'Source Code Pro';

  static const pageTitle = TextStyle(fontFamily: heading, fontSize: 27, fontWeight: FontWeight.w700, color: SwColors.text, letterSpacing: -0.3, height: 1.15);
  static const panelTitle = TextStyle(fontFamily: heading, fontSize: 18, fontWeight: FontWeight.w700, color: SwColors.text, height: 1.2);
  static const cardTitle = TextStyle(fontFamily: heading, fontSize: 15, fontWeight: FontWeight.w700, color: SwColors.text, height: 1.2);
  static const bodyText = TextStyle(fontFamily: body, fontSize: 13, color: SwColors.text, height: 1.3);
  static const secondary = TextStyle(fontFamily: body, fontSize: 12, color: SwColors.textSecondary, height: 1.3);
  static const label = TextStyle(fontFamily: body, fontSize: 11, fontWeight: FontWeight.w700, color: SwColors.textSecondary, letterSpacing: 0.5);
  static const monoText = TextStyle(fontFamily: mono, fontFamilyFallback: ['monospace'], fontSize: 12, color: SwColors.text, letterSpacing: 0.3);
}

/// Formats an ISO timestamp as `14 Dec 2026`; returns `—` when absent.
String swDate(dynamic value) {
  if (value == null) return '—';
  final d = DateTime.tryParse(value.toString());
  if (d == null) return '—';
  const m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  final l = d.toLocal();
  return '${l.day} ${m[l.month - 1]} ${l.year}';
}

String swInitials(String? name) {
  final parts = (name ?? '').trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
  if (parts.isEmpty) return '—';
  if (parts.length == 1) return parts.first.substring(0, parts.first.length >= 2 ? 2 : 1).toUpperCase();
  return (parts.first[0] + parts[1][0]).toUpperCase();
}

enum SwTone { success, warning, error, neutral, info, selected }

class SwBadge extends StatelessWidget {
  final String label;
  final SwTone tone;
  final bool outlined;
  const SwBadge(this.label, {super.key, this.tone = SwTone.neutral, this.outlined = false});

  /// Maps backend states to a consistent tone.
  factory SwBadge.status(String? status, {Key? key}) {
    final s = (status ?? '').toLowerCase();
    SwTone tone = SwTone.neutral;
    if (['occupied', 'active', 'approved', 'verified', 'connected', 'published', 'resolved', 'completed'].contains(s)) tone = SwTone.success;
    if (s.contains('pending') || s.contains('unknown') || s.contains('assigned') || s.contains('progress') || s == 'submitted' || s.contains('unverified')) tone = SwTone.warning;
    if (s.contains('reject') || s.contains('revoked') || s.contains('expired') || s.contains('escalated')) tone = SwTone.error;
    return SwBadge(status == null || status.isEmpty ? '—' : status, key: key, tone: tone);
  }

  @override
  Widget build(BuildContext context) {
    final (fg, bg) = switch (tone) {
      SwTone.success => (SwColors.success, SwColors.successBg),
      SwTone.warning => (SwColors.warning, SwColors.warningBg),
      SwTone.error => (SwColors.error, SwColors.errorBg),
      SwTone.info => (SwColors.info, SwColors.infoBg),
      SwTone.selected => (SwColors.primary, SwColors.selectedBg),
      SwTone.neutral => (SwColors.neutral, SwColors.neutralBg),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
      decoration: BoxDecoration(
        color: outlined ? Colors.white : bg,
        borderRadius: BorderRadius.circular(999),
        border: outlined ? Border.all(color: SwColors.border) : null,
      ),
      child: Text(label, maxLines: 1, softWrap: false, overflow: TextOverflow.fade,
          style: TextStyle(fontFamily: SwText.body, fontSize: 11, fontWeight: FontWeight.w700, color: outlined ? SwColors.neutral : fg, height: 1.2)),
    );
  }
}

class SwPanel extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  final bool highlighted;
  const SwPanel({super.key, required this.child, this.padding = const EdgeInsets.all(22), this.highlighted = false});

  @override
  Widget build(BuildContext context) => Container(
        width: double.infinity,
        padding: padding,
        decoration: BoxDecoration(
          color: SwColors.card,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: highlighted ? SwColors.primary : SwColors.border, width: highlighted ? 1.6 : 1),
        ),
        child: child,
      );
}

class SwPanelHeader extends StatelessWidget {
  final String title;
  final String? subtitle;
  final Widget? trailing;
  const SwPanelHeader({super.key, required this.title, this.subtitle, this.trailing});

  @override
  Widget build(BuildContext context) => Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: SwText.panelTitle),
              if (subtitle != null) ...[const SizedBox(height: 4), Text(subtitle!, style: SwText.secondary)],
            ]),
          ),
          if (trailing != null) ...[const SizedBox(width: 12), Flexible(child: trailing!)],
        ],
      );
}

class SwPrimaryButton extends StatelessWidget {
  final String label;
  final IconData? icon;
  final VoidCallback? onPressed;
  const SwPrimaryButton({super.key, required this.label, this.icon, this.onPressed});

  @override
  Widget build(BuildContext context) => FilledButton.icon(
        onPressed: onPressed,
        icon: icon == null ? const SizedBox.shrink() : Icon(icon, size: 17),
        label: Text(label, style: const TextStyle(fontFamily: SwText.body, fontSize: 13, fontWeight: FontWeight.w700)),
        style: FilledButton.styleFrom(
          backgroundColor: SwColors.primary,
          foregroundColor: Colors.white,
          disabledBackgroundColor: SwColors.neutralBg,
          padding: EdgeInsets.fromLTRB(icon == null ? 16 : 14, 14, 16, 14),
          minimumSize: const Size(0, 40),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
        ),
      );
}

class SwOutlineButton extends StatelessWidget {
  final String label;
  final IconData? icon;
  final VoidCallback? onPressed;
  final Color color;
  const SwOutlineButton({super.key, required this.label, this.icon, this.onPressed, this.color = SwColors.text});

  @override
  Widget build(BuildContext context) {
    final style = OutlinedButton.styleFrom(
      foregroundColor: color,
      backgroundColor: Colors.white,
      side: BorderSide(color: color == SwColors.text ? SwColors.border : color),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
      minimumSize: const Size(0, 40),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
    );
    final text = Text(label, style: const TextStyle(fontFamily: SwText.body, fontSize: 13, fontWeight: FontWeight.w700));
    return icon == null
        ? OutlinedButton(onPressed: onPressed, style: style, child: text)
        : OutlinedButton.icon(onPressed: onPressed, style: style, icon: Icon(icon, size: 16), label: text);
  }
}

/// Compact metric card. `value == null` renders an honest unavailable state.
class SwStatCard extends StatelessWidget {
  final String label;
  final int? value;
  final Color? valueColor;
  final VoidCallback? onTap;
  const SwStatCard({super.key, required this.label, required this.value, this.valueColor, this.onTap});

  @override
  Widget build(BuildContext context) => Material(
        color: Colors.white,
        borderRadius: BorderRadius.circular(10),
        child: InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: onTap,
          child: Container(
            constraints: const BoxConstraints(minHeight: 92),
            padding: const EdgeInsets.fromLTRB(16, 14, 12, 12),
            decoration: BoxDecoration(borderRadius: BorderRadius.circular(10), border: Border.all(color: SwColors.border)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.spaceBetween, mainAxisSize: MainAxisSize.min, children: [
              Text(label.toUpperCase(), maxLines: 2, overflow: TextOverflow.ellipsis, style: SwText.label),
              const SizedBox(height: 10),
              value == null
                  ? const Tooltip(message: 'Source unavailable', child: Text('—', style: TextStyle(fontFamily: SwText.heading, fontSize: 24, fontWeight: FontWeight.w700, color: SwColors.textSecondary)))
                  : Text('$value', style: TextStyle(fontFamily: SwText.heading, fontSize: 24, fontWeight: FontWeight.w700, color: valueColor ?? SwColors.text)),
            ]),
          ),
        ),
      );
}

class SwLoading extends StatelessWidget {
  const SwLoading({super.key});
  @override
  Widget build(BuildContext context) => const Padding(
        padding: EdgeInsets.symmetric(vertical: 28),
        child: Center(child: SizedBox(width: 26, height: 26, child: CircularProgressIndicator(strokeWidth: 2.6, color: SwColors.accent))),
      );
}

class SwMessage extends StatelessWidget {
  final String message;
  final IconData icon;
  final VoidCallback? onRetry;
  final bool error;
  const SwMessage(this.message, {super.key, this.icon = Icons.info_outline, this.onRetry, this.error = false});

  @override
  Widget build(BuildContext context) => Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        decoration: BoxDecoration(
          color: error ? SwColors.errorBg : SwColors.subtle,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: error ? const Color(0xFFF5C2C2) : SwColors.divider),
        ),
        child: Row(children: [
          Icon(error ? Icons.error_outline : icon, size: 18, color: error ? SwColors.error : SwColors.textSecondary),
          const SizedBox(width: 10),
          Expanded(child: Text(message, style: SwText.secondary.copyWith(color: error ? SwColors.error : SwColors.textSecondary))),
          if (onRetry != null) TextButton(onPressed: onRetry, child: const Text('Retry')),
        ]),
      );
}

/// Professional table matching the reference: header band, divider rows.
class SwTable extends StatelessWidget {
  final List<String> columns;
  final List<int> flex;
  final List<List<Widget>> rows;
  final List<TextAlign>? align;
  const SwTable({super.key, required this.columns, required this.flex, required this.rows, this.align});

  Widget _cell(Widget child, int i) => Expanded(
        flex: flex[i],
        child: Align(alignment: (align != null && align![i] == TextAlign.right) ? Alignment.centerRight : Alignment.centerLeft, child: child),
      );

  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (_, constraints) {
    if (constraints.maxWidth >= 650) return _table();
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: SizedBox(width: 720, child: _table()),
    );
  });

  Widget _table() => Container(
        decoration: BoxDecoration(border: Border.all(color: SwColors.divider), borderRadius: BorderRadius.circular(8)),
        child: Column(children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: const BoxDecoration(color: SwColors.subtle, borderRadius: BorderRadius.vertical(top: Radius.circular(8)), border: Border(bottom: BorderSide(color: SwColors.divider))),
            child: Row(children: [
              for (var i = 0; i < columns.length; i++) _cell(Text(columns[i], style: SwText.label.copyWith(fontSize: 11, letterSpacing: 0.3)), i),
            ]),
          ),
          for (var r = 0; r < rows.length; r++)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
              decoration: BoxDecoration(border: r == rows.length - 1 ? null : const Border(bottom: BorderSide(color: SwColors.divider))),
              child: Row(children: [for (var i = 0; i < rows[r].length; i++) _cell(rows[r][i], i)]),
            ),
        ]),
      );
}

/// Two-line name/email cell used by the tables.
class SwPersonCell extends StatelessWidget {
  final String name;
  final String? detail;
  const SwPersonCell(this.name, {super.key, this.detail});
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.bodyText.copyWith(fontWeight: FontWeight.w600)),
        if (detail != null && detail!.isNotEmpty) Text(detail!, maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.secondary),
      ]);
}
