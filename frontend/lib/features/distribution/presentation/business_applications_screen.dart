import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

class BusinessApplicationsScreen extends StatefulWidget {
  const BusinessApplicationsScreen({super.key});
  @override
  State<BusinessApplicationsScreen> createState() => _BusinessApplicationsScreenState();
}

class _BusinessApplicationsScreenState extends State<BusinessApplicationsScreen> {
  List<dynamic> _items = [];
  bool _loading = true;
  String _filter = 'Pending';
  String _search = '';
  String? _error;

  @override
  void initState() { super.initState(); _load(); }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try {
      final data = await context.read<AuthProvider>().api.get('/admin/distributor-applications');
      if (mounted) setState(() { _items = List<dynamic>.from(data); _loading = false; });
    } catch (e) {
      if (mounted) setState(() { _error = 'Unable to load business applications: $e'; _loading = false; });
    }
  }

  Future<void> _review(Map<String, dynamic> item) async {
    final remarks = TextEditingController(text: item['adminRemarks']?.toString() ?? '');
    final status = item['status']?.toString() ?? 'Submitted';
    await showDialog<void>(context: context, builder: (ctx) => AlertDialog(
      title: Text(item['companyName']?.toString() ?? 'Business application'),
      content: SizedBox(width: 460, child: SingleChildScrollView(child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Text('Type: ${item['businessType'] ?? 'organisation'}'),
        Text('Applicant: ${item['contactName'] ?? '-'}'),
        Text('Email: ${item['contactEmail'] ?? '-'}'),
        Text('Mobile: ${item['contactMobile'] ?? '-'}'),
        Text('Reference: ${item['referenceNumber'] ?? '-'}'),
        Text('Status: $status'),
        const SizedBox(height: 14),
        TextField(controller: remarks, maxLines: 3, decoration: const InputDecoration(labelText: 'Rejection reason / remarks', border: OutlineInputBorder())),
      ]))),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
        if (status != 'Approved' && status != 'Rejected') ...[
          OutlinedButton(onPressed: () async { if (remarks.text.trim().isEmpty) { ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Enter a rejection reason'))); return; } await _call('/admin/distributor-applications/${item['id']}/reject', {'remarks': remarks.text.trim()}, ctx); }, child: const Text('Reject')),
          FilledButton(onPressed: () async { final ok = await showDialog<bool>(context: ctx, builder: (c) => AlertDialog(title: const Text('Approve application?'), content: const Text('This creates the scoped business and sends its administrator an activation invitation.'), actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')), FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Approve'))])); if (ok == true && ctx.mounted) await _call('/admin/distributor-applications/${item['id']}/approve', {'remarks': remarks.text.trim()}, ctx); }, child: const Text('Approve')),
        ],
      ],
    ));
    remarks.dispose();
  }

  Future<void> _call(String path, Map<String, dynamic> body, BuildContext dialog) async {
    try { await context.read<AuthProvider>().api.post(path, body); if (dialog.mounted) Navigator.pop(dialog); await _load(); }
    catch (e) { if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString()))); }
  }

  @override
  Widget build(BuildContext context) {
    final visible = _items.where((raw) {
      final item = Map<String, dynamic>.from(raw as Map);
      final matchesStatus = _filter == 'All' || item['status'] == _filter || (_filter == 'Pending' && (item['status'] == 'Submitted' || item['status'] == 'Under Review'));
      final q = _search.toLowerCase();
      return matchesStatus && (q.isEmpty || '${item['companyName']} ${item['contactName']} ${item['referenceNumber']}'.toLowerCase().contains(q));
    }).toList();
    return Column(children: [
      Padding(padding: const EdgeInsets.all(16), child: Row(children: [Expanded(child: Text('Business Applications', style: Theme.of(context).textTheme.titleLarge)), IconButton(onPressed: _load, icon: const Icon(Icons.refresh))])),
      Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: Wrap(spacing: 8, runSpacing: 8, children: [SizedBox(width: 260, child: TextField(onChanged: (v) => setState(() => _search = v), decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search applications', border: OutlineInputBorder()))), for (final f in ['Pending', 'Approved', 'Rejected', 'All']) ChoiceChip(label: Text(f), selected: _filter == f, onSelected: (_) => setState(() => _filter = f))])),
      if (_error != null) Padding(padding: const EdgeInsets.all(16), child: Align(alignment: Alignment.centerLeft, child: Text(_error!, style: const TextStyle(color: Colors.red)))),
      Expanded(child: _loading ? const Center(child: CircularProgressIndicator()) : visible.isEmpty ? Center(child: Text('No $_filter business applications.')) : ListView.builder(padding: const EdgeInsets.all(16), itemCount: visible.length, itemBuilder: (_, i) { final item = Map<String, dynamic>.from(visible[i] as Map); return Card(child: ListTile(title: Text(item['companyName']?.toString() ?? '-'), subtitle: Text('${item['businessType'] ?? 'organisation'} • ${item['contactName'] ?? '-'} • ${item['contactEmail'] ?? '-'}'), trailing: Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [Text(item['status']?.toString() ?? '-'), const SizedBox(width: 8), TextButton(onPressed: () => _review(item), child: const Text('Review'))]))); }))
    ]);
  }
}
