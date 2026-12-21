import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

/// Issue categories residents can choose (same list as the backend).
const residentsIssueCategories = <String>[
  'Water Supply', 'Water Tank', 'Parking', 'Fire Safety', 'Home Automation', 'Maintenance', 'Security', 'Other',
];

/// Status values offered to the Society Head (backend complaint statuses).
const residentsIssueStatuses = <(String, String)>[
  ('Submitted', 'Open'),
  ('In Progress', 'In progress'),
  ('Resolved', 'Resolved'),
  ('Rejected', 'Rejected'),
  ('Closed', 'Closed'),
];

String residentsIssueStatusLabel(String s) {
  for (final (value, label) in residentsIssueStatuses) {
    if (value.toLowerCase() == s.toLowerCase()) return label;
  }
  return s;
}

/// Society Head "Residents Issues": resident-reported issues of this society only.
/// The backend limits the list to societies the signed-in user may manage; the
/// filters and pages are applied on the server.
class ResidentsIssuesScreen extends StatefulWidget {
  const ResidentsIssuesScreen({super.key, required this.societyId, this.pageSize = 20});
  final String societyId;
  final int pageSize;

  @override
  State<ResidentsIssuesScreen> createState() => _ResidentsIssuesScreenState();
}

class _ResidentsIssuesScreenState extends State<ResidentsIssuesScreen> {
  final _search = TextEditingController();
  Timer? _debounce;
  List<Map<String, dynamic>> _towers = [];
  String? _towerId;
  String? _category;
  String? _status;
  int _page = 1;
  int _total = 0;
  List<Map<String, dynamic>> _items = [];
  bool _loading = true;
  String? _error;

  ApiClient get _api => context.read<AuthProvider>().api;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _loadTowers();
      _load();
    });
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  Future<void> _loadTowers() async {
    try {
      final res = await _api.get('/towers?societyId=${Uri.encodeQueryComponent(widget.societyId)}');
      if (!mounted) return;
      setState(() => _towers = (res is List ? res : const []).whereType<Map>().map((m) => Map<String, dynamic>.from(m)).toList());
    } catch (_) {
      // The tower filter is optional; the list still works without it.
    }
  }

  Future<void> _load({int? page}) async {
    final p = page ?? _page;
    setState(() {
      _loading = true;
      _error = null;
    });
    final q = <String, String>{
      'societyId': widget.societyId,
      'page': '$p',
      'limit': '${widget.pageSize}',
      if (_towerId != null) 'towerId': _towerId!,
      if (_category != null) 'category': _category!,
      if (_status != null) 'status': _status!,
      if (_search.text.trim().isNotEmpty) 'search': _search.text.trim(),
    };
    final query = q.entries.map((e) => '${e.key}=${Uri.encodeQueryComponent(e.value)}').join('&');
    try {
      final res = await _api.get('/complaints?$query');
      if (!mounted) return;
      final m = res is Map ? Map<String, dynamic>.from(res) : <String, dynamic>{};
      setState(() {
        _items = (m['items'] as List? ?? const []).whereType<Map>().map((x) => Map<String, dynamic>.from(x)).toList();
        _total = (m['total'] as num?)?.toInt() ?? _items.length;
        _page = (m['page'] as num?)?.toInt() ?? p;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e is ApiException ? e.message : 'Could not load issues.';
        _loading = false;
      });
    }
  }

  void _onSearch(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 400), () => _load(page: 1));
  }

  Future<void> _open(Map<String, dynamic> issue) async {
    final changed = await showDialog<bool>(
      context: context,
      builder: (_) => _IssueDialog(issue: issue, api: _api),
    );
    if (changed == true) _load();
  }

  @override
  Widget build(BuildContext context) {
    final pages = (_total / widget.pageSize).ceil().clamp(1, 1 << 30);
    return Padding(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text('Residents Issues', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
          const SizedBox(height: 4),
          const Text('Issues reported by residents of this society.', style: TextStyle(color: Color(0xFF64748B))),
          const SizedBox(height: 16),
          Wrap(
            spacing: 12,
            runSpacing: 12,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              SizedBox(
                width: 260,
                child: TextField(
                  key: const ValueKey('issues-search'),
                  controller: _search,
                  onChanged: _onSearch,
                  decoration: const InputDecoration(
                    labelText: 'Search resident email',
                    prefixIcon: Icon(Icons.search),
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ),
              _Filter(
                label: 'Tower',
                value: _towerId,
                items: [for (final t in _towers) ('${t['id']}', '${t['name']}')],
                onChanged: (v) {
                  setState(() => _towerId = v);
                  _load(page: 1);
                },
              ),
              _Filter(
                label: 'Category',
                value: _category,
                items: [for (final c in residentsIssueCategories) (c, c)],
                onChanged: (v) {
                  setState(() => _category = v);
                  _load(page: 1);
                },
              ),
              _Filter(
                label: 'Status',
                value: _status,
                items: residentsIssueStatuses,
                onChanged: (v) {
                  setState(() => _status = v);
                  _load(page: 1);
                },
              ),
              IconButton(tooltip: 'Refresh', onPressed: () => _load(), icon: const Icon(Icons.refresh)),
            ],
          ),
          const SizedBox(height: 16),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Center(child: Text(_error!, style: const TextStyle(color: Colors.red)))
                    : _items.isEmpty
                        ? const Center(child: Text('No resident issues match these filters.'))
                        : ListView.separated(
                            itemCount: _items.length,
                            separatorBuilder: (_, __) => const SizedBox(height: 8),
                            itemBuilder: (_, i) => _IssueTile(issue: _items[i], onTap: () => _open(_items[i])),
                          ),
          ),
          const SizedBox(height: 8),
          Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: [
              Text('$_total issue${_total == 1 ? '' : 's'} · page $_page of $pages'),
              IconButton(
                tooltip: 'Previous page',
                onPressed: _page > 1 && !_loading ? () => _load(page: _page - 1) : null,
                icon: const Icon(Icons.chevron_left),
              ),
              IconButton(
                tooltip: 'Next page',
                onPressed: _page < pages && !_loading ? () => _load(page: _page + 1) : null,
                icon: const Icon(Icons.chevron_right),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _Filter extends StatelessWidget {
  const _Filter({required this.label, required this.value, required this.items, required this.onChanged});
  final String label;
  final String? value;
  final List<(String, String)> items;
  final ValueChanged<String?> onChanged;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 190,
      child: DropdownButtonFormField<String?>(
        key: ValueKey('issues-filter-$label-$value-${items.length}'),
        initialValue: value,
        isExpanded: true,
        decoration: InputDecoration(labelText: label, border: const OutlineInputBorder(), isDense: true),
        items: [
          DropdownMenuItem<String?>(value: null, child: Text('All ${label.toLowerCase()}s')),
          for (final (v, l) in items) DropdownMenuItem<String?>(value: v, child: Text(l, overflow: TextOverflow.ellipsis)),
        ],
        onChanged: onChanged,
      ),
    );
  }
}

class _IssueTile extends StatelessWidget {
  const _IssueTile({required this.issue, required this.onTap});
  final Map<String, dynamic> issue;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final created = DateTime.tryParse('${issue['createdAt'] ?? ''}')?.toLocal();
    final title = '${issue['title'] ?? ''}'.trim().isEmpty ? '${issue['category'] ?? 'Issue'}' : '${issue['title']}';
    final where = [
      issue['towerName'],
      if (issue['flatNumber'] != null) 'Flat ${issue['flatNumber']}',
    ].where((v) => v != null && '$v'.isNotEmpty).join(' · ');
    return Card(
      margin: EdgeInsets.zero,
      child: ListTile(
        onTap: onTap,
        title: Text(title, style: const TextStyle(fontWeight: FontWeight.w700)),
        subtitle: Text([
          '${issue['residentEmail'] ?? issue['residentName'] ?? '-'}',
          if (where.isNotEmpty) where,
          '${issue['category'] ?? ''}',
          if (created != null) '${created.day}/${created.month}/${created.year}',
        ].where((s) => s.isNotEmpty).join(' · ')),
        trailing: Chip(label: Text(residentsIssueStatusLabel('${issue['status'] ?? ''}'))),
      ),
    );
  }
}

class _IssueDialog extends StatefulWidget {
  const _IssueDialog({required this.issue, required this.api});
  final Map<String, dynamic> issue;
  final ApiClient api;

  @override
  State<_IssueDialog> createState() => _IssueDialogState();
}

class _IssueDialogState extends State<_IssueDialog> {
  late String _status = residentsIssueStatuses.any((s) => s.$1 == widget.issue['status'])
      ? '${widget.issue['status']}'
      : 'In Progress';
  late final _response = TextEditingController(text: '${widget.issue['resolutionNotes'] ?? ''}');
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _response.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.api.patch('/complaints/${widget.issue['id']}/status', {
        'status': _status,
        'resolutionNotes': _response.text.trim(),
      });
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) setState(() => _error = e is ApiException ? e.message : 'Could not save.');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final i = widget.issue;
    Widget row(String k, Object? v) => Padding(
          padding: const EdgeInsets.only(bottom: 6),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SizedBox(width: 120, child: Text(k, style: const TextStyle(color: Color(0xFF64748B)))),
            Expanded(child: Text(v == null || '$v'.isEmpty ? '-' : '$v')),
          ]),
        );
    return AlertDialog(
      title: Text('${i['title'] ?? i['category'] ?? 'Issue'}'),
      content: SizedBox(
        width: 480,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              row('Resident', i['residentEmail'] ?? i['residentName']),
              if (i['residentFullName'] != null && i['residentFullName'] != i['residentEmail']) row('Name', i['residentFullName']),
              row('Society', i['societyName']),
              row('Tower', i['towerName']),
              row('Flat', i['flatNumber']),
              row('Category', i['category']),
              row('Location', i['location']),
              row('Submitted', DateTime.tryParse('${i['createdAt'] ?? ''}')?.toLocal().toString().substring(0, 16)),
              const SizedBox(height: 6),
              const Text('Description', style: TextStyle(color: Color(0xFF64748B))),
              Text('${i['description'] ?? ''}'),
              const SizedBox(height: 16),
              DropdownButtonFormField<String>(
                key: const ValueKey('issue-status'),
                initialValue: _status,
                decoration: const InputDecoration(labelText: 'Status', border: OutlineInputBorder()),
                items: [for (final (v, l) in residentsIssueStatuses) DropdownMenuItem(value: v, child: Text(l))],
                onChanged: (v) => setState(() => _status = v ?? _status),
              ),
              const SizedBox(height: 12),
              TextField(
                key: const ValueKey('issue-response'),
                controller: _response,
                maxLines: 3,
                maxLength: 2000,
                decoration: const InputDecoration(
                  labelText: 'Response to the resident',
                  border: OutlineInputBorder(),
                  alignLabelWithHint: true,
                ),
              ),
              if (_error != null) Text(_error!, style: const TextStyle(color: Colors.red)),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: _saving ? null : () => Navigator.pop(context, false), child: const Text('Close')),
        FilledButton(onPressed: _saving ? null : _save, child: Text(_saving ? 'Saving…' : 'Save')),
      ],
    );
  }
}
