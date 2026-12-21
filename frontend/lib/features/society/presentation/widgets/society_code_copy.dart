import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// The society joining code with a Copy button. Residents join a flat with
/// this code (any format, e.g. SOC-1A2B3C or DEMO-012; matched without regard
/// to case), so it is shown wherever administrators look at a society.

bool hasSocietyCode(Object? code) {
  final c = code?.toString().trim() ?? '';
  return c.isNotEmpty && c != '-' && c != '—';
}

Future<void> copySocietyCode(BuildContext context, String code) async {
  await Clipboard.setData(ClipboardData(text: code));
  if (!context.mounted) return;
  ScaffoldMessenger.maybeOf(context)?.showSnackBar(SnackBar(content: Text('Copied society code $code')));
}

/// Small copy icon for tight rows (tables, list tiles, cards).
class SocietyCodeCopyButton extends StatelessWidget {
  const SocietyCodeCopyButton({super.key, required this.code, this.size = 15});

  final String code;
  final double size;

  @override
  Widget build(BuildContext context) => IconButton(
        key: const ValueKey('society-code-copy'),
        tooltip: 'Copy society code',
        visualDensity: VisualDensity.compact,
        padding: const EdgeInsets.all(4),
        constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
        icon: Icon(Icons.copy, size: size),
        onPressed: () => copySocietyCode(context, code),
      );
}

const _codeStyle = TextStyle(fontFamily: 'monospace', fontSize: 13, fontWeight: FontWeight.w700, color: Color(0xFF0F172A));

/// "Society code  DEMO-012  [Copy]" for headers, overview pages and dialogs.
/// Hidden when the society has no code.

class SocietyCodeBadge extends StatelessWidget {
  const SocietyCodeBadge({super.key, required this.code, this.label = 'Society code', this.compact = false});

  final Object? code;
  final String label;

  /// Header use: no label text, smaller padding.
  final bool compact;

  @override
  Widget build(BuildContext context) {
    if (!hasSocietyCode(code)) return const SizedBox.shrink();
    final value = code.toString().trim();
    return Container(
      key: const ValueKey('society-code-badge'),
      padding: EdgeInsets.fromLTRB(compact ? 8 : 12, 2, 2, 2),
      decoration: BoxDecoration(
        color: const Color(0xFFE6F4F1),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: const Color(0xFFB7E0D8)),
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        if (!compact) ...[
          Flexible(child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: Color(0xFF475569)))),
          const SizedBox(width: 8),
        ],
        if (compact)
          Text(value, key: const ValueKey('society-code-value'), style: _codeStyle)
        else
          Flexible(child: SelectableText(value, key: const ValueKey('society-code-value'), maxLines: 1, style: _codeStyle)),
        compact
            ? SocietyCodeCopyButton(code: value, size: 14)
            : TextButton.icon(
                key: const ValueKey('society-code-copy'),
                onPressed: () => copySocietyCode(context, value),
                icon: const Icon(Icons.copy, size: 15),
                label: const Text('Copy'),
              ),
      ]),
    );
  }
}
