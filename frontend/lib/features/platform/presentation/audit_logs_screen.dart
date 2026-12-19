import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/directory_page_kit.dart';

/// Activity & Audit Logs (redesign PDF page 11). Read-only: records from
/// GET /audit-logs are listed newest first and can never be edited or
/// deleted here. Details show only non-sensitive recorded fields.
class AuditLogsScreen extends StatefulWidget {
  final String? societyId;
  final String? organisationId;
  const AuditLogsScreen({super.key, this.societyId, this.organisationId});

  @override
  State<AuditLogsScreen> createState() => _AuditLogsScreenState();
}

class _AuditLogsScreenState extends State<AuditLogsScreen> {
  List<Map<String, dynamic>> _logs = [];
  final Map<String, String> _names = {};
  bool _loading = true;
  String? _error;
  String _search = '';
  String? _entity;
  String _tab = 'all';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() { _loading = true; _error = null; });
    final api = context.read<AuthProvider>().api;
    Future<List<dynamic>> optional(String path) async { try { return List<dynamic>.from(await api.get(path)); } catch (_) { return const []; } }
    try {
      final params = <String>[
        if (widget.societyId != null) 'societyId=${Uri.encodeQueryComponent(widget.societyId!)}',
        if (widget.organisationId != null) 'organisationId=${Uri.encodeQueryComponent(widget.organisationId!)}',
      ];
      final data = await api.get('/audit-logs${params.isEmpty ? '' : '?${params.join('&')}'}');
      // Readable record names, only from directories this workspace can already see.
      final lookups = await Future.wait([optional('/societies'), optional('/organisations'), optional('/builders'), optional('/towers')]);
      if (!mounted) return;
      setState(() {
        _logs = List<dynamic>.from(data).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
          ..sort((a, b) => (b['createdAt']?.toString() ?? '').compareTo(a['createdAt']?.toString() ?? ''));
        _names.clear();
        for (final list in lookups) {
          for (final item in list.whereType<Map>()) {
            final n = item['name']?.toString();
            if (n != null && n.isNotEmpty) _names[item['id'].toString()] = n;
          }
        }
        _loading = false;
      });
    } catch (e) {
      if (mounted) setState(() { _error = 'Could not load activity. $e'; _loading = false; });
    }
  }

  String _kind(Map<String, dynamic> l) {
    final a = l['actionType']?.toString().toUpperCase() ?? '';
    if (a.contains('REVOKE')) return 'revoke';
    if (a.contains('APPOINT')) return 'appoint';
    if (a.startsWith('CREATE')) return 'create';
    return 'other';
  }

  (Color, Color) _tile(String kind) => switch (kind) {
        'revoke' => (DpColors.amberSoft, const Color(0xFFD97706)),
        'appoint' => (DpColors.indigoSoft, DpColors.indigo),
        _ => (DpColors.tealSoft, DpColors.teal),
      };

  static final _sensitive = RegExp(r'token|hash|password|secret|otp|verification|code', caseSensitive: false);

  String _safeValues(Object? raw) {
    if (raw == null) return '';
    Object? decoded = raw;
    if (raw is String) {
      try { decoded = jsonDecode(raw); } catch (_) { return ''; }
    }
    if (decoded is! Map) return '';
    return decoded.entries.where((e) => !_sensitive.hasMatch(e.key.toString())).map((e) => '${e.key}: ${e.value is Map || e.value is List ? jsonEncode(e.value) : e.value}').join('\n');
  }

  void _view(Map<String, dynamic> l) {
    final id = l['entityId']?.toString();
    dpShowDetails(context, title: l['actionType']?.toString() ?? 'Event', subtitle: dpTimestamp(l['createdAt']), rows: [
      ('Entity', dpTitleCase(l['entityType']?.toString())),
      ('Record', id == null ? null : (_names[id] != null ? '${_names[id]} ($id)' : id)),
      ('Actor', l['userName']?.toString() ?? 'system'),
      ('Time', dpTimestamp(l['createdAt'])),
      ('Event ID', l['id']?.toString()),
      ('Changes', _safeValues(l['updatedValues'])),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final total = _logs.length;
    int count(String k) => _logs.where((l) => _kind(l) == k).length;
    final entities = _logs.map((l) => l['entityType']?.toString()).whereType<String>().toSet().toList()..sort();
    final q = _search.trim().toLowerCase();
    final visible = _logs.where((l) {
      if (q.isNotEmpty && !'${l['actionType']} ${l['entityType']} ${l['entityId']} ${l['userName']} ${_names[l['entityId']?.toString()] ?? ''}'.toLowerCase().contains(q)) return false;
      if (_entity != null && l['entityType']?.toString() != _entity) return false;
      if (_tab != 'all' && _kind(l) != _tab) return false;
      return true;
    }).toList();
    return DpPage(
      eyebrow: 'Activity & Reports',
      title: 'Activity & Audit Logs',
      subtitle: 'Every change made in this workspace, newest first',
      actions: [DpRefreshButton(onPressed: _loading ? null : _load)],
      children: [
        DpSummaryRow(cards: [
          DpSummaryCard(label: 'Events', value: _error == null ? total : null, color: DpColors.teal, progress: total == 0 ? 0 : 1),
          DpSummaryCard(label: 'Created', value: _error == null ? count('create') : null, color: DpColors.green, progress: total == 0 ? 0 : count('create') / total),
          DpSummaryCard(label: 'Heads appointed', value: _error == null ? count('appoint') : null, color: DpColors.indigo, progress: total == 0 ? 0 : count('appoint') / total),
          DpSummaryCard(label: 'Revoked', value: _error == null ? count('revoke') : null, color: DpColors.amber, progress: total == 0 ? 0 : count('revoke') / total),
        ]),
        const SizedBox(height: 18),
        DpFilterBar(
          search: DpSearchField(hint: 'Search audit history', onChanged: (v) => setState(() => _search = v)),
          filters: [
            DpDropdown<String>(
              label: 'Entity',
              value: _entity,
              maxValueWidth: 130,
              options: [const DpOption(null, 'All entities'), ...entities.map((e) => DpOption(e, dpTitleCase(e)))],
              onChanged: (v) => setState(() => _entity = v),
            ),
            DpFilterTabs(
              tabs: [
                DpTab('all', 'All', total),
                DpTab('create', 'Create', count('create')),
                DpTab('appoint', 'Appoint', count('appoint')),
                DpTab('revoke', 'Revoke', count('revoke')),
                if (count('other') > 0 || _tab == 'other') DpTab('other', 'Other', count('other')),
              ],
              selected: _tab,
              onChanged: (v) => setState(() => _tab = v),
            ),
          ],
        ),
        const SizedBox(height: 18),
        if (_loading)
          const DpLoading()
        else if (_error != null)
          DpError(message: _error!, onRetry: _load)
        else
          DpTableCard(
            title: 'Activity & Audit',
            shown: visible.length,
            total: total,
            minWidth: 820,
            empty: DpEmpty(message: total == 0 ? 'No activity recorded in this workspace yet.' : 'No events match the current filters.', icon: Icons.history),
            onRowTap: [for (final l in visible) () => _view(l)],
            columns: const [
              DpColumn('Event', flex: 4),
              DpColumn('Actor', flex: 2),
              DpColumn('Record', flex: 3),
              DpColumn('Time', flex: 3),
              DpColumn('View', width: 60, align: TextAlign.right),
            ],
            rows: [
              for (final l in visible)
                () {
                  final (bg, fg) = _tile(_kind(l));
                  final id = l['entityId']?.toString();
                  final name = id == null ? null : _names[id];
                  return <Widget>[
                    DpEntityCell(icon: Icons.history, tileBg: bg, tileFg: fg, title: l['actionType']?.toString() ?? '—', subtitle: l['entityType']?.toString()),
                    Text(l['userName']?.toString() ?? 'system', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, color: DpColors.text)),
                    name != null ? Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, color: DpColors.text)) : DpMono(dpShortId(id)),
                    Text(dpTimestamp(l['createdAt']), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, color: DpColors.text)),
                    DpIconAction(icon: Icons.visibility_outlined, tooltip: 'View event', onPressed: () => _view(l)),
                  ];
                }(),
            ],
          ),
      ],
    );
  }
}
